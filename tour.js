// The scroll path was sampled from the live model. A paused, short-GOP movie
// lets the browser decode that path without constructing meshes on the UI thread.
window.createAegisTour = function (stage, onFrame, onError) {
  const video = document.createElement('video');
  video.className = 'tour-film';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('aria-hidden', 'true');
  video.hidden = true;
  stage.insertBefore(video, document.getElementById('product'));
  const quality = document.createElement('button');
  quality.type = 'button';
  quality.className = 'inspect-model tour-quality';
  quality.hidden = true;
  stage.append(quality);
  let preferHD = false;
  let orientation = '', track = null, target = 0;
  let failed = false, active = true, loading = 0;
  let frameIndex = -1, presented = -1;
  let cover = false;
  function fail() {
    if (!active || failed) return;
    failed = true;
    onError();
  }
  function seek() {
    if (!active || !track || video.readyState < 1 || video.seeking) return;
    const next = Math.round(target * (track.frames.length - 1));
    if (frameIndex === next) return;
    frameIndex = next;
    const time = next / track.fps;
    if (Math.abs(video.currentTime - time) > .25 / track.fps) video.currentTime = time;
  }
  let highDefinition = false, lastWidth = 0, lastHeight = 0, lastDensity = 0;
  const unavailableHD = new Set();
  function loadFilm(name, hd) {
    highDefinition = hd;
    frameIndex = presented = -1;
    video.hidden = true;
    video.src = 'assets/tour-' + name + (hd ? '-hd' : '') + '.mp4';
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
    fetch(url + '.json').then(response => {
      if (!response.ok) throw new Error('Missing tour coordinates');
      return response.json();
    }).then(data => {
      if (!active || id !== loading) return;
      track = data;
      present();
    }).catch(() => { if (id === loading) fail(); });
  }
  quality.addEventListener('click', () => {
    preferHD = !preferHD;
    lastWidth = 0;
    source();
    onFrame();
  });
  function present() {
    if (!active || !track || video.readyState < 2) return;
    presented = Math.min(track.frames.length - 1, Math.round(video.currentTime * track.fps));
    video.hidden = false;
    seek();
    onFrame();
  }
  video.addEventListener('loadedmetadata', seek);
  video.addEventListener('loadeddata', present);
  video.addEventListener('seeked', present);
  video.addEventListener('error', mediaError);
  function draw(fraction) {
    target = Math.max(0, Math.min(1, fraction));
    source();
    if (track) {
      const relativeAspect = (stage.clientWidth / stage.clientHeight) / (track.w / track.h);
      cover = stage.classList.contains('deployed') || (relativeAspect > .82 && relativeAspect < 1.22);
      video.style.objectFit = cover ? 'cover' : 'contain';
    }
    seek();
    return !video.hidden;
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
      quality.remove();
      video.removeEventListener('error', mediaError);
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  };
};
