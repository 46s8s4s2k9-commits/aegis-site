// Read a short run of H.264 samples starting at a keyframe. Safari can then
// paint an exact scroll position without seeking a paused media element.
function createTourFrameReader(url, stream, fps, paint, onError) {
  const offsets = [stream.offset];
  for (const size of stream.sizes) offsets.push(offsets[offsets.length - 1] + size);
  const groups = new Map(), frames = new Map();
  const controller = new AbortController();
  let wholeFile = null, desired = -1, shown = -1, busy = false, closed = false;
  let keepFrom = 0, keepTo = 0, direction = 1;
  const decoder = new VideoDecoder({
    output(frame) {
      const index = Math.round(frame.timestamp * fps / 1e6);
      if (closed || index < keepFrom || index > keepTo) frame.close();
      else frames.set(index, frame);
    },
    error() { if (!closed) onError(); }
  });
  decoder.configure({codec: stream.codec, codedWidth: stream.width, codedHeight: stream.height,
    description: Uint8Array.from(atob(stream.description), c => c.charCodeAt(0))});

  function releaseFrames() {
    for (const frame of frames.values()) frame.close();
    frames.clear();
  }
  const groupSize = stream.keyInterval * 3;
  async function groupBytes(start) {
    if (wholeFile) return {bytes: wholeFile, offset: 0};
    if (groups.has(start)) return groups.get(start);
    const offset = offsets[start], end = offsets[Math.min(start + groupSize, stream.sizes.length)];
    const response = await fetch(url + '?group=' + start, {
      headers: {Range: 'bytes=' + offset + '-' + (end - 1)}, signal: controller.signal
    });
    if (!response.ok) throw new Error('Tour frames unavailable');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (response.status === 200 && bytes.length >= offsets[offsets.length - 1]) {
      wholeFile = bytes;
      groups.clear();
      return {bytes, offset: 0};
    }
    if (response.status !== 206 || bytes.length !== end - offset ||
        !response.headers.get('Content-Range')?.startsWith('bytes ' + offset + '-' + (end - 1) + '/')) {
      throw new Error('Incomplete tour frame range');
    }
    const group = {bytes, offset};
    groups.set(start, group);
    return group;
  }
  function display(index) {
    shown = index;
    paint(index, frames.get(index));
  }
  async function render() {
    busy = true;
    try {
      while (!closed && desired !== shown) {
        if (frames.has(desired)) { display(desired); continue; }
        const group = Math.floor(desired / groupSize) * groupSize;
        const {bytes, offset} = await groupBytes(group);
        if (closed) return;
        if (Math.floor(desired / groupSize) * groupSize !== group) continue;
        const target = desired, first = target - target % stream.keyInterval;
        // Keep at most three decoded frames. Compressed groups can be reused on reverse scroll.
        releaseFrames();
        keepFrom = direction < 0 ? Math.max(first, target - 2) : target;
        keepTo = direction < 0 ? target : Math.min(target + 2, first + stream.keyInterval - 1, stream.sizes.length - 1);
        for (let i = first; i <= keepTo; i++) {
          decoder.decode(new EncodedVideoChunk({type: i === first ? 'key' : 'delta',
            timestamp: Math.round(i * 1e6 / fps), data: bytes.subarray(offsets[i] - offset, offsets[i + 1] - offset)}));
        }
        await decoder.flush();
        if (closed) return;
        if (!frames.has(target)) throw new Error('Missing decoded tour frame');
        display(frames.has(desired) ? desired : target);
      }
    } catch {
      if (!closed) onError();
    } finally { busy = false; }
  }
  return {
    seek(index) {
      if (desired !== index) direction = index > desired ? 1 : -1;
      desired = index;
      if (!closed && !busy && shown !== index) render();
    },
    dispose() {
      closed = true;
      controller.abort();
      if (decoder.state !== 'closed') decoder.close();
      releaseFrames();
      groups.clear();
      wholeFile = null;
    }
  };
}

// The scroll path was sampled from the live model. A paused, short-GOP movie
// lets the browser decode that path without constructing meshes on the UI thread.
window.createAegisTour = function (stage, onFrame, onError) {
  const video = document.createElement('video');
  video.className = 'tour-film';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('aria-hidden', 'true');
  const product = document.getElementById('product');
  const useFrameReader = navigator.vendor === 'Apple Computer, Inc.' &&
    typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
  const surface = useFrameReader ? document.createElement('canvas') : null;
  const context = surface?.getContext('2d', {alpha: false});
  const screen = context ? surface : video;
  screen.className = 'tour-film';
  screen.setAttribute('aria-hidden', 'true');
  if (context) screen.hidden = true;
  stage.insertBefore(screen, product);
  let reader = null;
  const quality = document.createElement('button');
  quality.type = 'button';
  quality.className = 'inspect-model tour-quality';
  quality.hidden = true;
  stage.append(quality);
  let preferHD = false;
  let orientation = '', track = null, target = 0;
  let failed = false, active = true, loading = 0;
  let presented = -1, decodedTime = null, frameCallback = null, stallTimer = 0;
  let cover = false;
  function fail() {
    if (!active || failed) return;
    failed = true;
    onError();
  }
  function targetFrame() {
    return Math.round(target * (track.frames.length - 1));
  }
  function stopTimer() {
    clearTimeout(stallTimer);
    stallTimer = 0;
  }
  function needsFrame() {
    return presented < 0 || !track || Math.abs(targetFrame() - presented) > 1;
  }
  function monitor() {
    if (!active || failed || document.hidden || !needsFrame()) {
      stopTimer();
      return;
    }
    if (!stallTimer) stallTimer = setTimeout(() => {
      stallTimer = 0;
      const box = stage.getBoundingClientRect();
      if (!document.hidden && box.top < innerHeight && box.bottom > 0 && needsFrame()) fail();
    }, presented < 0 ? 6000 : 2400);
  }
  function seek() {
    if (!active || !track) return;
    if (context) {
      reader?.seek(targetFrame());
      return;
    }
    if (video.readyState < 1 || video.seeking) return;
    const time = targetFrame() / track.fps;
    if (Math.abs(video.currentTime - time) > .25 / track.fps) video.currentTime = time;
  }
  function showFrame(time) {
    if (!active || !track || video.readyState < 2) return;
    const frame = Math.min(track.frames.length - 1, Math.round(time * track.fps));
    if (frame === presented) return;
    recordFrame(frame);
  }
  function recordFrame(frame) {
    presented = frame;
    stopTimer();
    monitor();
    onFrame();
  }
  function watchFrames() {
    if (!video.requestVideoFrameCallback) return;
    frameCallback = video.requestVideoFrameCallback((_, metadata) => {
      if (!active) return;
      decodedTime = metadata.mediaTime;
      showFrame(decodedTime);
      if (active) watchFrames();
    });
  }
  function cancelFrame() {
    if (frameCallback !== null) video.cancelVideoFrameCallback(frameCallback);
    frameCallback = null;
  }
  let highDefinition = false, lastWidth = 0, lastHeight = 0, lastDensity = 0;
  const unavailableHD = new Set();
  function loadFilm(name, hd) {
    highDefinition = hd;
    cancelFrame();
    stopTimer();
    presented = -1;
    decodedTime = null;
    const url = 'assets/tour-' + name + (hd ? '-hd' : '') + '.mp4';
    if (context) {
      reader?.dispose();
      reader = null;
      surface.hidden = true;
      if (track) {
        const stream = track.streams[hd ? 'hd' : 'compact'];
        try {
          surface.width = stream.width;
          surface.height = stream.height;
          reader = createTourFrameReader(url, stream, track.fps, (frame, image) => {
            context.drawImage(image, 0, 0);
            surface.hidden = false;
            recordFrame(frame);
          }, mediaError);
        } catch { mediaError(); return; }
      }
    } else {
      video.src = url;
      watchFrames();
    }
    monitor();
  }
  function mediaError() {
    if (!active) return;
    if (highDefinition) {
      unavailableHD.add(orientation);
      quality.hidden = true;
      loadFilm(orientation, false);
    } else fail();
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
    if (name === orientation) {
      if (hd !== highDefinition) loadFilm(name, hd);
      return;
    }
    orientation = name;
    track = null;
    const id = ++loading;
    const url = 'assets/tour-' + name;
    loadFilm(name, hd);
    fetch(url + '.json?v=frame-recovery-1').then(response => {
      if (!response.ok) throw new Error('Missing tour coordinates');
      return response.json();
    }).then(data => {
      if (!active || id !== loading) return;
      track = data;
      if (context) loadFilm(name, highDefinition);
      mediaReady();
    }).catch(() => { if (id === loading) fail(); });
  }
  quality.addEventListener('click', () => {
    preferHD = !preferHD;
    lastWidth = 0;
    source();
    onFrame();
  });
  function mediaReady() {
    // Metadata and the coordinate track can finish in either order.
    if (!video.seeking) {
      if (decodedTime !== null) showFrame(decodedTime);
      else if (!video.requestVideoFrameCallback) showFrame(video.currentTime);
    }
    seek();
  }
  video.addEventListener('loadedmetadata', seek);
  video.addEventListener('loadeddata', mediaReady);
  video.addEventListener('canplay', mediaReady);
  video.addEventListener('seeked', mediaReady);
  video.addEventListener('error', mediaError);
  function draw(fraction) {
    target = Math.max(0, Math.min(1, fraction));
    source();
    if (track) {
      const relativeAspect = (stage.clientWidth / stage.clientHeight) / (track.w / track.h);
      cover = stage.classList.contains('deployed') || (relativeAspect > .82 && relativeAspect < 1.22);
      const fit = cover ? 'cover' : 'contain';
      screen.style.objectFit = fit;
    }
    seek();
    monitor();
    return presented >= 0;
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
      stopTimer();
      cancelFrame();
      reader?.dispose();
      surface?.remove();
      quality.remove();
      video.removeEventListener('error', mediaError);
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  };
};
