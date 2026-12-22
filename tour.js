// Each film has contiguous H.264 samples. A single fetch can supply a sample
// as soon as its bytes arrive, including on hosts that ignore Range requests.
function createTourFrameReader(stream, fps, paint, onError) {
  const offsets = [stream.offset];
  for (const size of stream.sizes) offsets.push(offsets[offsets.length - 1] + size);
  const bytes = new Uint8Array(offsets[offsets.length - 1]);
  const frames = new Map();
  let buffered = 0, desired = -1, shown = -1, busy = false, closed = false;
  let keepFrom = 0, keepTo = 0, direction = 1;
  const decoder = new VideoDecoder({
    output(frame) {
      const index = Math.round(frame.timestamp * fps / 1e6);
      if (closed || index < keepFrom || index > keepTo) frame.close();
      else frames.set(index, frame);
    },
    error() { if (!closed) onError(); }
  });
  try {
    decoder.configure({codec: stream.codec, codedWidth: stream.width, codedHeight: stream.height,
      description: Uint8Array.from(atob(stream.description), c => c.charCodeAt(0))});
  } catch (error) {
    decoder.close();
    throw error;
  }
  function releaseFrames() {
    for (const frame of frames.values()) frame.close();
    frames.clear();
  }
  async function render() {
    if (busy || closed || desired < 0 || desired === shown || buffered < offsets[desired + 1]) return;
    busy = true;
    try {
      while (!closed && desired !== shown && buffered >= offsets[desired + 1]) {
        const target = desired;
        if (!frames.has(target)) {
          const first = target - target % stream.keyInterval;
          releaseFrames();
          keepFrom = Math.max(first, target - (direction < 0 ? 3 : 1));
          keepTo = Math.min(target + (direction < 0 ? 1 : 3), first + stream.keyInterval - 1, stream.sizes.length - 1);
          while (buffered < offsets[keepTo + 1]) keepTo--;
          for (let i = first; i <= keepTo; i++) {
            decoder.decode(new EncodedVideoChunk({type: i === first ? 'key' : 'delta',
              timestamp: Math.round(i * 1e6 / fps), data: bytes.subarray(offsets[i], offsets[i + 1])}));
          }
          await decoder.flush();
          if (closed) return;
          if (!frames.has(target)) throw new Error('Missing tour frame');
        }
        if (frames.has(desired)) {
          shown = desired;
          paint(shown, frames.get(shown));
        }
      }
    } catch { if (!closed) onError(); }
    finally { busy = false; }
  }
  function append(chunk) {
    const length = Math.min(bytes.length - buffered, chunk.byteLength);
    bytes.set(chunk.subarray(0, length), buffered);
    buffered += length;
    render();
  }
  return {
    buffered(index) { return !closed && buffered >= offsets[index + 1]; },
    async read(response) {
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        try {
          while (!closed) {
            const {value, done} = await reader.read();
            if (done || closed) break;
            append(value);
          }
        } finally { reader.releaseLock(); }
      } else if (!closed) append(new Uint8Array(await response.arrayBuffer()));
      if (!closed && buffered < bytes.length) throw new Error('Incomplete tour film');
    },
    seek(index) {
      if (index !== desired) direction = index > desired ? 1 : -1;
      desired = index;
      render();
    },
    dispose() {
      closed = true;
      if (decoder.state !== 'closed') decoder.close();
      releaseFrames();
    }
  };
}

// Browsers without WebCodecs seek locally in the downloaded film. The cabinet
// overview keeps tracking scroll while the movie loads or a seek is pending.
function createTourVideoReader(fps, paint, onError) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  let url = '', desired = -1, shown = -1, closed = false;
  function seek() {
    if (closed || desired < 0 || video.readyState < 1 || video.seeking) return;
    if (Math.round(video.currentTime * fps) !== desired) video.currentTime = desired / fps;
    else if (video.readyState >= 2 && desired !== shown) {
      shown = desired;
      paint(desired, video);
    }
  }
  video.onloadeddata = video.onseeked = seek;
  video.onerror = onError;
  return {
    buffered() { return !closed && video.readyState >= 2; },
    async read(response) {
      const blob = await response.blob();
      if (closed) return;
      url = URL.createObjectURL(blob);
      video.src = url;
    },
    seek(index) { desired = index; seek(); },
    dispose() {
      closed = true;
      video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      if (url) URL.revokeObjectURL(url);
    }
  };
}

// The inspection button must work even while the full coordinate index is in flight.
// The asset test checks these camera anchors against the master tracks.
const inspectionPose = {"portrait":{"w":420,"h":840,"p":{"air":[0.8314,0.6623,true],"liquid":[0.3879,0.5504,true],"sensors":[0.2843,0.6571,true]}},"wide":{"w":1100,"h":700,"p":{"air":[0.6973,0.724,true],"liquid":[0.4401,0.5184,true],"sensors":[0.3805,0.7103,true]}}};
const stillUrl = (name, index) => 'assets/tour-v3/' + name + '-stop-' + index + '.webp';
const reducedData = () => navigator.connection?.saveData ||
  matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-data: reduce)').matches;
let inspectionImage;
window.addEventListener('DOMContentLoaded', () => {
  if (reducedData() || document.hidden || (location.hash && location.hash !== '#journey')) return;
  const stage = document.getElementById('stage');
  if (!stage) return;
  const image = new Image();
  image.fetchPriority = 'low';
  image.onerror = () => { if (inspectionImage === image) inspectionImage = null; };
  image.src = stillUrl(stage.clientWidth < stage.clientHeight ? 'portrait' : 'wide', 105);
  inspectionImage = image;
}, {once: true});

// After the hero, warm only the opening strip. The film and model remain lazy.
const stripUrl = (name, index) => 'assets/tour-v3/' + name + '-strip-' + index + '.webp';
let openingStrip;
window.addEventListener('load', () => {
  const warm = () => {
    if (window.scrollY || document.hidden || reducedData() || document.querySelector('.tour-film')) return;
    const stage = document.getElementById('stage');
    if (!stage) return;
    const image = new Image();
    image.fetchPriority = 'low';
    image.onerror = () => { if (openingStrip === image) openingStrip = null; };
    image.src = stripUrl(stage.clientWidth < stage.clientHeight ? 'portrait' : 'wide', 0);
    openingStrip = image;
  };
  if (window.requestIdleCallback) window.requestIdleCallback(warm, {timeout: 900});
  else setTimeout(warm, 100);
}, {once: true});

window.createAegisTour = function (stage, onFrame, onError) {
  const product = document.getElementById('product');
  const quality = document.createElement('button');
  quality.type = 'button';
  quality.className = 'inspect-model tour-quality';
  quality.hidden = true;
  stage.append(quality);

  function surface() {
    const canvas = document.createElement('canvas');
    canvas.className = 'tour-film';
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    stage.insertBefore(canvas, product);
    return canvas;
  }

  const overview = surface(), detail = surface();
  const previewContext = overview.getContext('2d', {alpha:false});
  const detailContext = detail.getContext('2d', {alpha:false});
  const inspectionFrame = 105;
  const lastTile = 95, columns = 4, tilesPerStrip = 12;
  const strips = new Map();
  let orientation, coords, track, reader, download, still, stillTimer, previousStill;
  let target = 0, tile = -1, detailedFrame = -1, presented = -1, cover = false;
  let active = true, suspended = false, surfaceShown, fit;
  let filmFailed, previewFailed, highDefinition, needsHD, unavailableHD;
  let preferHD = false, moving = false, lastFrame = -1;
  let lastWidth, lastHeight, lastDensity;
  let direction = 1, filmTimer, settled = false, speed, manualQuality = false;
  const saveData = navigator.connection?.saveData || matchMedia('(prefers-reduced-data: reduce)').matches;
  const frameCount = () => track?.frames.length ?? 288;
  const targetFrame = () => Math.round(target * (frameCount() - 1));
  const previewTile = () => Math.round(target * lastTile);
  const stripAt = () => Math.floor(previewTile() / tilesPerStrip);

  function show(surface, frame) {
    if (previousStill && surface !== previousStill) {
      previousStill.remove();
      previousStill.removeAttribute('src');
      previousStill = null;
    }
    if (surfaceShown !== surface) {
      if (surfaceShown) surfaceShown.hidden = true;
      surface.hidden = false;
      surfaceShown = surface;
    }
    if (surface.style.objectFit !== fit) surface.style.objectFit = fit;
    presented = frame;
    return true;
  }

  function display() {
    const index = targetFrame();
    if (still?.ready && still.index === index) {
      return show(still.image, still.index);
    }
    const distance = Math.abs(detailedFrame - index);
    // Keep the decoded image through brief seek gaps instead of flashing a tile.
    if (detailedFrame >= 0 && (distance <= 1 || (surfaceShown === detail && distance <= 3))) {
      return show(detail, detailedFrame);
    }
    const next = previewTile();
    const strip = strips.get(stripAt());
    if (strip?.ready && previewContext) {
      if (tile !== next) {
        const {image} = strip;
        const w = image.naturalWidth / columns;
        const h = image.naturalHeight / (tilesPerStrip / columns);
        if (overview.width !== w || overview.height !== h) {
          overview.width = w;
          overview.height = h;
        }
        const local = next % tilesPerStrip;
        previewContext.drawImage(image, (local % columns) * w, Math.floor(local / columns) * h, w, h, 0, 0, w, h);
        tile = next;
      }
      return show(overview, Math.round(tile * (frameCount() - 1) / lastTile));
    }
    // Never clear the stage while the next camera angle is being decoded.
    return Boolean(surfaceShown);
  }

  function stopFilm() {
    download?.abort();
    download = null;
    reader?.dispose();
    reader = null;
    detailedFrame = -1;
  }


  function updateQuality() {
    quality.hidden = suspended || !reader || !needsHD || unavailableHD || (highDefinition && !preferHD);
    quality.textContent = preferHD ? 'Use less data' : 'View in HD';
  }

  function startFilm() {
    if (!active || suspended || !track || reader || filmFailed || !moving) return;
    if (!manualQuality && !strips.get(stripAt())?.ready && !previewFailed) return;
    // When bandwidth is scarce, give the next preview exclusive access during a fling.
    // A cached preview has no transfer timing. Prefer HD for high-density
    // displays unless a measured link or an explicit preference calls for compact.
    const fast = !saveData && (speed ?? navigator.connection?.downlink ?? 10) >= 6;
    if (!manualQuality && !previewFailed && !fast && !settled) return;
    highDefinition = needsHD && !unavailableHD && (manualQuality ? preferHD : fast);
    const stream = track.streams[highDefinition ? 'hd' : 'compact'];
    const request = new AbortController();
    download = request;

    function failFilm() {
      if (!active || request !== download) return;
      stopFilm();
      if (highDefinition) {
        unavailableHD = true;
        preferHD = false;
        startFilm();
      } else {
        filmFailed = true;
      }
      updateQuality();
      if (active) onFrame();
    }

    function paint(index, image) {
      if (!active || request !== download || Math.abs(index - targetFrame()) > 1) return;
      if (detail.width !== stream.width || detail.height !== stream.height) {
        detail.width = stream.width;
        detail.height = stream.height;
      }
      detailContext.drawImage(image, 0, 0);
      detailedFrame = index;
      if (!suspended) onFrame();
    }

    try {
      if (!detailContext) throw new Error('Canvas unavailable');
      try {
        reader = createTourFrameReader(stream, track.fps, paint, failFilm);
      } catch { reader = createTourVideoReader(track.fps, paint, failFilm); }
      const current = reader;
      const url = 'assets/tour-' + orientation + (highDefinition ? '-hd' : '') + '.mp4?v=detail-1';
      fetch(url, {signal:request.signal, priority:'low'}).then(response => {
        if (request !== download) return;
        if (!response.ok) throw new Error('Tour film unavailable');
        return current.read(response);
      }).catch(failFilm);
      current.seek(targetFrame());
      updateQuality();
    } catch { failFilm(); }
  }

  function requestStrip(index, speculative = false) {
    if (index < 0 || index > 7 || strips.has(index) || !active || suspended) return;
    const url = stripUrl(orientation, index);
    const image = openingStrip?.getAttribute('src') === url ? openingStrip : new Image();
    if (image === openingStrip) openingStrip = null;
    const entry = {image, ready:false};
    strips.set(index, entry);
    // Keep one strip for reversals and look two ahead on slow links.
    // Four decoded preview strips occupy at most 58 MiB.
    for (const [key, item] of strips) {
      const offset = (key - stripAt()) * direction;
      if (offset >= -1 && offset <= 2) continue;
      strips.delete(key);
      item.image.removeAttribute('src');
    }
    image.fetchPriority = speculative ? 'low' : 'high';
    if (!image.src) image.src = url;
    image.decode().then(() => {
      if (!active || strips.get(index) !== entry) return;
      const timing = performance.getEntriesByName(image.src, 'resource').at(-1);
      if (timing?.transferSize > 300 && timing.responseEnd > timing.requestStart) {
        const mbps = timing.encodedBodySize * .008 / (timing.responseEnd - timing.requestStart);
        speed = speed === undefined ? mbps : .6 * speed + .4 * mbps;
      }
      entry.ready = true;
      if (!suspended && index === stripAt()) onFrame();
    }).catch(() => {
      if (!active || strips.get(index) !== entry) return;
      entry.failed = true;
      if (!suspended && index === stripAt()) onFrame();
    });
  }

  function cancelStill(keepVisible = false) {
    clearTimeout(stillTimer);
    if (keepVisible && surfaceShown === still?.image && still?.ready) {
      previousStill = still.image;
      still = null;
    }
    if (!keepVisible && previousStill) {
      if (surfaceShown === previousStill) surfaceShown = null;
      previousStill.remove();
      previousStill.removeAttribute('src');
      previousStill = null;
    }
    if (still) {
      if (surfaceShown === still.image) surfaceShown = null;
      still.image.remove();
      still.image.removeAttribute('src');
      still = null;
    }
  }

  function requestStill(index) {
    if (still?.index === index && !still.failed) return;
    cancelStill(true);
    const url = stillUrl(orientation, index);
    const image = inspectionImage?.getAttribute('src') === url ? inspectionImage : new Image();
    if (image === inspectionImage) inspectionImage = null;
    const entry = {index, image, ready:false};
    still = entry;
    image.className = 'tour-film tour-still';
    image.alt = '';
    image.hidden = true;
    image.fetchPriority = 'high';
    if (!image.src) image.src = url;
    image.decode().then(() => {
      if (!active || still !== entry) return;
      entry.ready = true;
      stage.insertBefore(image, product);
      if (!suspended) onFrame();
    }).catch(() => {
      if (!active || still !== entry) return;
      entry.failed = true;
      moving = true;
      if (!suspended) onFrame();
    });
  }

  function loadOrientation(name) {
    stopFilm();
    coords?.abort();
    cancelStill();
    for (const {image} of strips.values()) image.removeAttribute('src');
    strips.clear();
    orientation = name;
    track = null;
    lastFrame = tile = presented = -1;
    moving = filmFailed = previewFailed = unavailableHD = settled = false;
    speed = undefined;
    clearTimeout(filmTimer);
    const request = new AbortController();
    coords = request;
    fetch('assets/tour-' + name + '.json?v=detail-1', {signal:request.signal})
      .then(response => {
        if (!response.ok) throw new Error('Tour index unavailable');
        return response.json();
      }).then(data => {
        if (!active || request !== coords) return;
        if (!data.frames?.length || !data.streams?.compact) throw new Error('Invalid tour index');
        track = data;
        if (!suspended) onFrame();
      }).catch(() => {
        if (!active || request !== coords) return;
        filmFailed = true;
        updateQuality();
        if (!suspended) onFrame();
      });
    updateQuality();
  }

  quality.addEventListener('click', () => {
    manualQuality = true;
    preferHD = !preferHD;
    stopFilm();
    startFilm();
    onFrame();
  });

  function draw(fraction, directSeek = false) {
    suspended = false;
    target = Math.max(0, Math.min(1, fraction));
    const w = stage.clientWidth, h = stage.clientHeight, density = window.devicePixelRatio || 1;
    if (w !== lastWidth || h !== lastHeight || density !== lastDensity) {
      lastWidth = w;
      lastHeight = h;
      lastDensity = density;
      const name = w < h ? 'portrait' : 'wide';
      const [width, height] = name === 'portrait' ? [420, 840] : [1100, 700];
      needsHD = Math.max(w / width, h / height) * density >= 1;
      if (orientation !== name) {
        directSeek ||= Boolean(orientation);
        loadOrientation(name);
      }
    }
    const aspect = orientation === 'portrait' ? .5 : 11 / 7;
    const relativeAspect = w / h / aspect;
    cover = stage.classList.contains('deployed') || (relativeAspect > .82 && relativeAspect < 1.22);
    fit = cover ? 'cover' : 'contain';
    const index = targetFrame();
    const directInspection = index === inspectionFrame &&
      (lastFrame < 0 || Math.abs(lastFrame - index) >= 10);
    if (index !== lastFrame || directSeek) {
      // A chapter link or rotation already has a destination. Avoid queuing
      // multiple strips and a movie ahead of the one requested image.
      moving = !(directSeek || directInspection);
      clearTimeout(stillTimer);
      direction = Math.sign(index - lastFrame);
      if (!reader && !filmFailed) {
        clearTimeout(filmTimer);
        settled = false;
        filmTimer = setTimeout(() => {
          settled = true;
          if (!suspended && active && moving) startFilm();
        }, 240);
      }
      // Keep the film in motion. Fetch only the final position after a pause,
      // and invalidate a stale decode before it can replace the current pose.
      if (still && !still.ready && index !== still.index) cancelStill(true);
      if (!moving) requestStill(index);
      else if (index !== still?.index && (!saveData || index === inspectionFrame)) {
        stillTimer = setTimeout(() => {
          if (active && !suspended && index === targetFrame()) requestStill(index);
        }, 150);
      }
      lastFrame = index;
    }
    if (moving) {
      if (!reader?.buffered(index)) {
        const current = stripAt();
        requestStrip(current);
        // Overlap network round trips while scrubbing, then stop prefetching
        // as soon as the film has enough data for random access.
        if (!saveData && !settled && !previewFailed && (current !== 0 || strips.get(current)?.ready)) {
          requestStrip(current + direction, true);
          if (speed < 6 && strips.get(current)?.ready) requestStrip(current + direction * 2, true);
        }
      }
      previewFailed = !previewContext || Boolean(strips.get(stripAt())?.failed);
      if (previewFailed && filmFailed && !(still?.ready && index === still.index)) {
        queueMicrotask(() => { if (active && !suspended && previewFailed && filmFailed) onError(); });
      }
      startFilm();
      reader?.seek(index);
    }
    if (!moving) quality.hidden = true;
    else if (reader && quality.hidden && needsHD && !unavailableHD && (!highDefinition || preferHD)) updateQuality();
    return display();
  }

  function suspend() {
    if (suspended) return;
    suspended = true;
    lastFrame = -1;
    clearTimeout(stillTimer);
    clearTimeout(filmTimer);
    if (surfaceShown) surfaceShown.hidden = true;
    surfaceShown = null;
    quality.hidden = true;
  }

  // Use the same centered crop as the film when projecting labels and hotspots.
  function map(point) {
    if (!point) return null;
    const camera = track ?? inspectionPose[orientation];
    const w = stage.clientWidth, h = stage.clientHeight;
    const scale = (cover ? Math.max : Math.min)(w / camera.w, h / camera.h);
    return {x:.5 + (point[0] - .5)*camera.w*scale/w, y:.5 + (point[1] - .5)*camera.h*scale/h,
      visible: point[2] !== false};
  }
  function state() {
    if (!track && presented === 105) return inspectionPose[orientation];
    if (!track || presented < 0) return null;
    return track.frames[presented];
  }
  return {
    draw,
    suspend,
    waitingForStill: () => !suspended && !moving && Boolean(still) && !still.failed,
    projectAnchors() {
      const points = state()?.p;
      if (!points) return null;
      const box = stage.getBoundingClientRect(), product = document.getElementById('product').getBoundingClientRect();
      return Object.fromEntries(Object.entries(points).map(([key, value]) => {
        const point = map(value);
        return [key, {x:(box.left + point.x*box.width - product.left)/product.width,
          y:(box.top + point.y*box.height - product.top)/product.height, visible:point.visible}];
      }));
    },
    projectDeployment() {
      const frame = state();
      if (!frame?.variant) return null;
      const points = (frame.systems || []).map(map);
      return {variant:frame.variant, opening:frame.systems ? 1 : 0, phase:frame.systems ? 'open' : 'arrival',
        bounds:{left:map([frame.bounds || 0,0]).x}, detail:{weight:frame.macro},
        anchors:{fans:points[0] ? [points[0]] : [], liquid:points[1], sensors:points[2] ? [points[2]] : []}};
    },
    dispose() {
      active = false;
      clearTimeout(filmTimer);
      coords?.abort();
      stopFilm();
      cancelStill();
      for (const {image} of strips.values()) image.removeAttribute('src');
      strips.clear();
      overview.remove();
      detail.remove();
      quality.remove();
    }
  };
};
