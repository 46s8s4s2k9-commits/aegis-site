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
          keepFrom = direction < 0 ? Math.max(first, target - 2) : target;
          keepTo = direction < 0 ? target : Math.min(target + 2, first + stream.keyInterval - 1, stream.sizes.length - 1);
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

window.createAegisTour = function (stage, onFrame, onError) {
  const product = document.getElementById('product');
  function makeSurface() {
    const canvas = document.createElement('canvas');
    canvas.className = 'tour-film';
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    stage.insertBefore(canvas, product);
    return canvas;
  }
  const overview = makeSurface(), detail = makeSurface();
  const previewContext = overview.getContext('2d', {alpha:false});
  const detailContext = detail.getContext('2d', {alpha:false});
  const columns = 12, rows = 8, lastTile = columns * rows - 1;
  const quality = document.createElement('button');
  quality.type = 'button';
  quality.className = 'inspect-model tour-quality';
  quality.hidden = true;
  stage.append(quality);

  let orientation = '', track = null, sheet = null, sheetReady = false;
  let tile = -1, detailedFrame = -1, presented = -1, target = 0;
  let reader = null, download = null, coords = null, cover = false, active = true;
  let preferHD = false, highDefinition = false, overviewFailed = false, filmFailed = false;
  let lastWidth = 0, lastHeight = 0, lastDensity = 0;
  const unavailableHD = new Set();

  function targetFrame() { return Math.round(target * (track.frames.length - 1)); }
  function display() {
    if (track && detailedFrame >= 0 && Math.abs(detailedFrame - targetFrame()) <= 1) {
      presented = detailedFrame;
      detail.hidden = false;
      overview.hidden = true;
    } else if (sheetReady) {
      const next = Math.round(target * lastTile);
      if (next !== tile) {
        const w = overview.width, h = overview.height;
        previewContext.drawImage(sheet, (next % columns) * w, Math.floor(next / columns) * h, w, h, 0, 0, w, h);
        tile = next;
      }
      presented = track ? Math.round(tile * (track.frames.length - 1) / lastTile) : -1;
      overview.hidden = false;
      detail.hidden = true;
    }
    return !overview.hidden || !detail.hidden;
  }
  function stopFilm() {
    download?.abort();
    download = null;
    reader?.dispose();
    reader = null;
    detailedFrame = -1;
    detail.hidden = true;
  }
  function checkFailure() {
    if (overviewFailed && filmFailed && active) onError();
  }
  function startFilm() {
    if (!active || !track || reader || filmFailed || !(sheetReady || overviewFailed)) return;
    const request = new AbortController();
    download = request;
    const stream = track.streams[highDefinition ? 'hd' : 'compact'];
    function failFilm() {
      if (!active || request !== download) return;
      stopFilm();
      if (highDefinition) {
        unavailableHD.add(orientation);
        highDefinition = false;
        quality.hidden = true;
        startFilm();
      } else {
        filmFailed = true;
        checkFailure();
      }
      if (active) onFrame();
    }
    function paint(index, image) {
      if (!active || request !== download || Math.abs(index - targetFrame()) > 1) return;
      detailContext.drawImage(image, 0, 0);
      detailedFrame = index;
      display();
      onFrame();
    }
    try {
      if (!detailContext) throw new Error('Canvas unavailable');
      detail.width = stream.width;
      detail.height = stream.height;
      try {
        reader = createTourFrameReader(stream, track.fps, paint, failFilm);
      } catch { reader = createTourVideoReader(track.fps, paint, failFilm); }
      const current = reader;
      const url = 'assets/tour-' + orientation + (highDefinition ? '-hd' : '') + '.mp4';
      fetch(url, {signal:request.signal}).then(response => {
        if (request !== download) return;
        if (!response.ok) throw new Error('Tour film unavailable');
        return current.read(response);
      }).catch(failFilm);
      current.seek(targetFrame());
    } catch { failFilm(); }
  }
  function loadOrientation(name) {
    stopFilm();
    coords?.abort();
    coords = new AbortController();
    orientation = name;
    track = null;
    if (sheet) sheet.onload = sheet.onerror = null;
    sheet = new Image();
    const image = sheet;
    tile = presented = -1;
    overview.hidden = true;
    sheetReady = overviewFailed = filmFailed = false;
    const base = 'assets/tour-' + name;
    image.onload = () => {
      if (!active || image !== sheet) return;
      sheetReady = Boolean(previewContext);
      overviewFailed = !sheetReady;
      overview.width = image.naturalWidth / columns;
      overview.height = image.naturalHeight / rows;
      display();
      onFrame();
      startFilm();
      checkFailure();
    };
    image.onerror = () => {
      if (!active || image !== sheet) return;
      overviewFailed = true;
      startFilm();
      checkFailure();
    };
    image.fetchPriority = 'high';
    image.src = base + '-overview.webp';
    fetch(base + '.json?v=frame-recovery-1', {signal:coords.signal}).then(response => {
      if (!response.ok) throw new Error('Missing tour coordinates');
      return response.json();
    }).then(data => {
      if (!active || image !== sheet) return;
      track = data;
      startFilm();
      onFrame();
    }).catch(() => {
      if (!active || image !== sheet) return;
      filmFailed = true;
      quality.hidden = true;
      checkFailure();
    });
  }
  function source() {
    const w = stage.clientWidth, h = stage.clientHeight, density = window.devicePixelRatio || 1;
    if (w === lastWidth && h === lastHeight && density === lastDensity) return;
    lastWidth = w;
    lastHeight = h;
    lastDensity = density;
    const name = w < h ? 'portrait' : 'wide';
    const connection = navigator.connection;
    const limited = connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
      || matchMedia('(prefers-reduced-data: reduce)').matches;
    const [width, height] = name === 'portrait' ? [420, 840] : [1100, 700];
    const needsHD = Math.max(w / width, h / height) * density > 1.05;
    const hdAvailable = !unavailableHD.has(name);
    quality.hidden = !(needsHD && limited && hdAvailable);
    quality.textContent = preferHD ? 'Use less data' : 'View in HD';
    const hd = needsHD && (!limited || preferHD) && hdAvailable;
    if (name !== orientation) {
      highDefinition = hd;
      loadOrientation(name);
    } else if (hd !== highDefinition) {
      highDefinition = hd;
      stopFilm();
      startFilm();
    }
  }
  quality.addEventListener('click', () => {
    preferHD = !preferHD;
    lastWidth = 0;
    source();
    onFrame();
  });
  function draw(fraction) {
    target = Math.max(0, Math.min(1, fraction));
    source();
    const aspect = orientation === 'portrait' ? .5 : 11 / 7;
    const relativeAspect = (stage.clientWidth / stage.clientHeight) / aspect;
    cover = stage.classList.contains('deployed') || (relativeAspect > .82 && relativeAspect < 1.22);
    const fit = cover ? 'cover' : 'contain';
    if (overview.style.objectFit !== fit) overview.style.objectFit = detail.style.objectFit = fit;
    if (track) reader?.seek(targetFrame());
    return display();
  }
  // Use the same centered crop as the film when projecting labels and hotspots.
  function map(point) {
    if (!point || !track) return null;
    const w = stage.clientWidth, h = stage.clientHeight;
    const scale = (cover ? Math.max : Math.min)(w / track.w, h / track.h);
    return {x:.5 + (point[0] - .5)*track.w*scale/w, y:.5 + (point[1] - .5)*track.h*scale/h,
      visible: point[2] !== false};
  }
  function state() {
    if (!track || presented < 0) return null;
    return track.frames[presented];
  }
  return {
    draw,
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
      coords?.abort();
      stopFilm();
      if (sheet) sheet.onload = sheet.onerror = null;
      sheet = null;
      overview.remove();
      detail.remove();
      quality.remove();
    }
  };
};
