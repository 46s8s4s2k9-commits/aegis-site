// The compact fallback is contiguous. High-detail groups may arrive in any
// order, so the decoder tracks the received prefix of each group separately.
function createTourFrameReader(stream, fps, paint, onError) {
  const offsets = [stream.offset];
  for (const size of stream.sizes) offsets.push(offsets[offsets.length - 1] + size);
  const bytes = new Uint8Array(offsets[offsets.length - 1]);
  const frames = new Map();
  const group = stream.group || stream.sizes.length;
  const received = new Uint32Array(Math.ceil(stream.sizes.length / group));
  const startOf = part => part === 0 ? 0 : offsets[part * group];
  function buffered(index) {
    const part = Math.floor(index / group);
    return !closed && startOf(part) + received[part] >= offsets[index + 1];
  }
  let desired = -1, shown = -1, busy = false, closed = false;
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
    if (busy || closed || desired < 0 || desired === shown || !buffered(desired)) return;
    busy = true;
    try {
      while (!closed && desired !== shown && buffered(desired)) {
        const target = desired;
        if (!frames.has(target)) {
          const first = target - target % stream.keyInterval;
          releaseFrames();
          keepFrom = Math.max(first, target - (direction < 0 ? 3 : 1));
          keepTo = Math.min(target + (direction < 0 ? 1 : 2), first + stream.keyInterval - 1, stream.sizes.length - 1);
          while (!buffered(keepTo)) keepTo--;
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
  return {
    buffered,
    async read(response, part = 0, signal) {
      const start = startOf(part);
      const end = offsets[Math.min((part + 1) * group, stream.sizes.length)];
      let cursor = start;
      function append(chunk) {
        if (closed || signal?.aborted) return;
        // A resumed fetch can replay a prefix. Never move the decoder backwards.
        const size = Math.min(chunk.byteLength, end - cursor);
        bytes.set(chunk.subarray(0, size), cursor);
        cursor += size;
        received[part] = Math.max(received[part], cursor - start);
        render();
      }
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        try {
          while (!closed && !signal?.aborted) {
            const {value, done} = await reader.read();
            if (done || closed) break;
            append(value);
          }
        } finally { reader.releaseLock(); }
      } else append(new Uint8Array(await response.arrayBuffer()));
      if (!closed && !signal?.aborted && cursor < end) throw new Error('Incomplete tour film');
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

// Use the existing decoder for the entire path. Download the current group of
// AVC samples immediately, and look one group ahead only near its boundary.
function createGroupedReader(stream, fps, orientation, paint, onError, canFetch = () => true) {
  const decoder = createTourFrameReader(stream, fps, paint, onError);
  const pending = new Map();
  const group = stream.group, count = stream.sizes.length;
  let previous = -1, closed = false;
  function load(part, speculative) {
    const last = Math.min(count, (part + 1) * group) - 1;
    if (part < 0 || part * group >= count || pending.has(part) || decoder.buffered(last) || !canFetch(part)) return;
    const controller = new AbortController();
    pending.set(part, controller);
    const url = 'assets/tour-motion/' + orientation + '-' + part + '.bin?v=studio-1';
    const options = {signal:controller.signal, priority:speculative ? 'low' : 'auto'};
    const request = window.aegisMedia?.request(orientation, part, options) ?? fetch(url, options);
    request
      .then(response => {
        if (closed || controller.signal.aborted) return;
        if (!response.ok) throw Error('Motion section unavailable');
        return decoder.read(response, part, controller.signal);
      })
      .catch(() => {
        if (!closed && !controller.signal.aborted && (!speculative || Math.floor(previous / group) === part)) onError();
      })
      .finally(() => {
        if (pending.get(part) === controller) pending.delete(part);
      });
  }
  function cancelExcept(current, next) {
    for (const [part, request] of pending) {
      if (part === current || part === next) continue;
      pending.delete(part);
      request.abort();
    }
  }
  return {
    buffered:decoder.buffered,
    seek(index) {
      if (closed) return;
      decoder.seek(index);
      if (previous === index) return;
      const direction = previous < 0 || index > previous ? 1 : -1;
      previous = index;
      const part = Math.floor(index / group);
      const local = index % group;
      const next = part + direction;
      cancelExcept(part, next);
      load(part, false);
      if ((direction > 0 ? group - local <= 12 : local < 12) && decoder.buffered(index)) {
        load(next, true);
      }
    },
    suspend() { previous = -1; cancelExcept(); },
    dispose() { closed = true; cancelExcept(); decoder.dispose(); }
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
const stillUrl = (name, index) => 'assets/tour-v3/' + name + '-stop-' + index + '.webp?v=studio-1';
const reducedData = () => navigator.connection?.saveData ||
  matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-data: reduce)').matches;
// Pick a light scrub preview from the page transfer itself. Hardware and
// connection hints can be absent or stale. The stopped image remains full size.
function minimumData() {
  const connection = globalThis.navigator?.connection;
  return connection?.saveData || globalThis.matchMedia?.('(prefers-reduced-data: reduce)').matches ||
    ['2g', 'slow-2g'].includes(connection?.effectiveType) ||
    (connection?.downlink > 0 && connection.downlink < .8);
}
function limitedBandwidth() {
  const page = globalThis.performance?.getEntriesByType?.('navigation')?.[0];
  if (minimumData()) return true;
  if (page?.transferSize > 300 && page.encodedBodySize && page.responseStart > 0) {
    return page.encodedBodySize * .008 / Math.max(1, page.responseEnd - page.responseStart) < 4;
  }
  return globalThis.navigator?.connection?.downlink < 4;
}
const lightPreview = limitedBandwidth();
// Eight tiles preserve detail on ordinary mobile links while keeping the
// opening request under 34 KB. Reserve the original sheets for data savers.
const balancedPreview = lightPreview && !minimumData();
// Use smaller groups on large and dense screens, with the same 96 camera poses.
// Six higher resolution tiles cost roughly the same GPU memory as twelve standard tiles.
const sharpPreview = !lightPreview && (window.devicePixelRatio > 1 || window.innerWidth > 1100);
function fastMotionAllowed(speed, constrained) {
  if (constrained) return false;
  // A slow document response is only a starting estimate. Allow a measured
  // recovery, with extra headroom before switching from the compact track.
  if (lightPreview) return speed >= 6;
  return (speed ?? navigator.connection?.downlink ?? 10) >= 4;
}
const previewKind = balancedPreview ? 'light-plus' : lightPreview ? 'light' : sharpPreview ? 'strip-hq' : 'strip';
const stripUrl = (name, index, kind = previewKind) =>
  'assets/tour-v3/' + name + '-' + kind + '-' + index + '.webp?v=studio-1';
let inspectionImage, openingStrip;
window.addEventListener('DOMContentLoaded', () => {
  if (reducedData() || document.hidden || (location.hash && location.hash !== '#journey')) return;
  const stage = document.getElementById('stage');
  if (!stage) return;
  const name = stage.clientWidth < stage.clientHeight ? 'portrait' : 'wide';
  function warmInspection() {
    if (document.hidden || window.scrollY || document.querySelector('.tour-film')) return;
    const image = new Image();
    image.fetchPriority = 'low';
    image.onerror = () => { if (inspectionImage === image) inspectionImage = null; };
    image.src = stillUrl(name, 105);
    inspectionImage = image;
  }
  // The user can start scrolling before window.load. Give the opening preview
  // first use of constrained bandwidth and defer speculative inspection.
  const image = new Image();
  image.fetchPriority = lightPreview ? 'auto' : 'low';
  image.onerror = () => { if (openingStrip === image) openingStrip = null; };
  if (lightPreview) image.onload = () => setTimeout(warmInspection, 350);
  image.src = stripUrl(name, 0);
  openingStrip = image;
  if (!lightPreview) warmInspection();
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
  const lastTile = 95, columns = sharpPreview ? 3 : 4;
  const tilesPerStrip = sharpPreview ? 6 : balancedPreview ? 8 : 12;
  // Both layouts share pose 48 as a sheet boundary. Cache this decision
  // before the first outdoor prefetch so reversing never changes tile geometry.
  let compactOutdoor = null;
  const strips = new Map();
  let orientation, coords, track, reader, download, still, stillTimer, previousStill;
  let detailUnavailable = false;
  let target = 0, tile = -1, detailedFrame = -1, presented = -1, cover = false;
  let active = true, suspended = false, surfaceShown, fit;
  let filmFailed, previewFailed, highDefinition, needsHD, unavailableHD;
  let preferHD = false, moving = false, lastFrame = -1;
  let lastWidth, lastHeight, lastDensity;
  let direction = 1, filmTimer, settled = false, speed, manualQuality = false;
  let recoverHD = false;
  const saveData = navigator.connection?.saveData || matchMedia('(prefers-reduced-data: reduce)').matches;
  const frameCount = () => track?.frames.length ?? 288;
  const targetFrame = () => Math.round(target * (frameCount() - 1));
  const previewTile = () => Math.round(target * lastTile);
  const stripAt = (pose = previewTile()) => compactOutdoor && pose >= 48
    ? 6 + Math.floor((pose - 48) / 12) : Math.floor(pose / tilesPerStrip);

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
    // Avoid a flash of low-resolution pixels for the first scroll step
    // away from a stationary full-resolution frame while its neighbor decodes.
    if (still?.ready && surfaceShown === still.image && Math.abs(still.index - index) === 1 &&
        detailedFrame !== index) return true;
    const distance = Math.abs(detailedFrame - index);
    // Keep the decoded image through brief seek gaps instead of flashing a tile.
    if (detailedFrame >= 0 && (distance <= 1 || (surfaceShown === detail && distance <= 3))) {
      return show(detail, detailedFrame);
    }
    // Preserve the last sharp surface across short local decoder gaps.
    if (cachedMotion(index) && surfaceShown) return true;
    const next = previewTile();
    const strip = strips.get(stripAt());
    if (strip?.ready && previewContext) {
      if (tile !== next) {
        const {image} = strip;
        const w = image.naturalWidth / columns;
        const h = image.naturalHeight / (strip.tiles / columns);
        if (overview.width !== w || overview.height !== h) {
          overview.width = w;
          overview.height = h;
        }
        const local = next % strip.tiles;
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

  // Cached AVC samples are available independently of the current network speed.
  // Keep explicit quality choices and the compact fallback authoritative.
  function cachedMotion(index) {
    return !manualQuality && !saveData && !detailUnavailable && !unavailableHD && !filmFailed &&
      (!track || track.detail) && typeof VideoDecoder === 'function' &&
      window.aegisMedia?.has(orientation, Math.floor(index / (track?.detail?.group ?? 24)));
  }

  function startFilm() {
    if (!active || suspended || !track || reader || filmFailed) return;
    const cached = cachedMotion(targetFrame());
    if (!moving && !cached) return;
    if (!cached && !manualQuality && !strips.get(stripAt())?.ready && !previewFailed) return;
    // When bandwidth is scarce, give the next preview exclusive access during a fling.
    // A cached preview has no transfer timing. Prefer HD for high-density
    // displays unless a measured link or an explicit preference calls for compact.
    const constrained = ['slow-2g', '2g'].includes(globalThis.navigator?.connection?.effectiveType);
    const fast = fastMotionAllowed(speed, saveData || constrained);
    if (!cached && !manualQuality && !previewFailed && !fast && !settled) return;
    highDefinition = cached || (needsHD && !unavailableHD && (manualQuality ? preferHD : fast));
    const grouped = highDefinition && track.detail && !detailUnavailable && typeof VideoDecoder === 'function';
    const stream = grouped ? track.detail : track.streams[highDefinition ? 'hd' : 'compact'];
    const request = new AbortController();
    download = request;

    function failFilm() {
      if (!active || request !== download) return;
      stopFilm();
      if (grouped) {
        detailUnavailable = true;
        startFilm();
      } else if (highDefinition) {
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
      if (grouped) {
        // On a limited connection, partial cache coverage must not trigger a
        // large network request as soon as a neighboring group is reached.
        reader = createGroupedReader(stream, track.fps, orientation, paint, failFilm,
          part => (moving && (manualQuality || fast)) || window.aegisMedia?.has(orientation, part));
        reader.seek(targetFrame());
        updateQuality();
        return;
      }
      try {
        reader = createTourFrameReader(stream, track.fps, paint, failFilm);
      } catch { reader = createTourVideoReader(track.fps, paint, failFilm); }
      const current = reader;
      const url = 'assets/tour-' + orientation + (highDefinition ? '-hd' : '') + '.mp4?v=studio-1';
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
    if (index < 0 || index > stripAt(lastTile) || strips.has(index) || !active || suspended) return;
    // Six 8-pose studio sheets cover the same span as four 12-pose sheets.
    const compact = compactOutdoor && index >= 6;
    const url = compact ? stripUrl(orientation, index - 2, 'light') : stripUrl(orientation, index);
    const image = openingStrip?.getAttribute('src') === url ? openingStrip : new Image();
    if (image === openingStrip) openingStrip = null;
    const entry = {image, ready:false, tiles:compact ? 12 : tilesPerStrip};
    strips.set(index, entry);
    // Use the smaller strips to look one group further ahead on slower links.
    for (const [key, item] of strips) {
      const offset = (key - stripAt()) * direction;
      if (offset >= -1 && offset <= (lightPreview ? 2 : 1)) continue;
      strips.delete(key);
      item.image.removeAttribute('src');
    }
    image.fetchPriority = speculative ? 'low' : 'high';
    if (!image.src) image.src = url;
    image.decode().then(() => {
      if (!active || strips.get(index) !== entry) return;
      const timing = performance.getEntriesByName(image.src, 'resource').at(-1);
      // TTFB on a small uncached image is a poor estimate of movie throughput.
      if (timing?.transferSize > 300 && timing.responseStart > 0 && timing.encodedBodySize) {
        const mbps = timing.encodedBodySize * .008 / Math.max(1, timing.responseEnd - timing.responseStart);
        speed = speed === undefined ? mbps : .6 * speed + .4 * mbps;
        // Only switch an already-running compact movie on a subsequent seek.
        recoverHD = Boolean(reader && !highDefinition && speed >= 6);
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
    detailUnavailable = false;
    compactOutdoor = null;
    speed = undefined;
    recoverHD = false;
    clearTimeout(filmTimer);
    const request = new AbortController();
    coords = request;
    const options = {signal:request.signal};
    const manifest = window.aegisMedia?.request(name, -1, options) ??
      fetch('assets/tour-' + name + '.json?v=studio-1', options);
    manifest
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
    window.aegisMedia?.useLessData(!preferHD);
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
      window.aegisMedia?.aim(orientation, index, direction);
      if (moving && reader && !highDefinition && cachedMotion(index)) stopFilm();
      if (recoverHD && moving && needsHD && !manualQuality && !unavailableHD &&
          fastMotionAllowed(speed, saveData || ['slow-2g', '2g'].includes(navigator.connection?.effectiveType))) {
        recoverHD = false;
        stopFilm();
      }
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
      if (!moving) {
        reader?.suspend?.();
        requestStill(index);
      }
      else if (index !== still?.index && (!saveData || index === inspectionFrame)) {
        stillTimer = setTimeout(() => {
          if (active && !suspended && index === targetFrame()) requestStill(index);
        }, sharpPreview ? 95 : 125);
      }
      lastFrame = index;
    }
    if (moving) {
      if (balancedPreview && compactOutdoor === null && previewTile() >= 32) {
        compactOutdoor = (speed ?? navigator.connection?.downlink ?? 2) < 2.5;
      }
      if (!reader?.buffered(index) && !cachedMotion(index)) {
        const current = stripAt();
        requestStrip(current);
        // Overlap network round trips while scrubbing, then stop prefetching
        // as soon as the film has enough data for random access.
        if (!saveData && !settled && !previewFailed && (current !== 0 || strips.get(current)?.ready)) {
          requestStrip(current + direction, true);
          if (lightPreview && strips.get(current)?.ready) requestStrip(current + direction * 2, true);
        }
      }
      previewFailed = !previewContext || Boolean(strips.get(stripAt())?.failed);
      if (previewFailed && filmFailed && !(still?.ready && index === still.index)) {
        queueMicrotask(() => { if (active && !suspended && previewFailed && filmFailed) onError(); });
      }
      startFilm();
      reader?.seek(index);
    }
    // A chapter link can show a locally decoded frame while the exact
    // higher-resolution still is in flight. Never fetch a film for this.
    if (!moving && track && cachedMotion(index) && !(still?.ready && still.index === index)) {
      if (reader && !highDefinition) stopFilm();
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
    reader?.suspend?.();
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
