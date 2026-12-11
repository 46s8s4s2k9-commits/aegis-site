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
  function source() {
    const name = stage.clientWidth < stage.clientHeight ? 'portrait' : 'wide';
    if (name === orientation) return;
    orientation = name;
    track = null;
    frameIndex = presented = -1;
    video.hidden = true;
    const id = ++loading;
    const url = 'assets/tour-' + name;
    video.src = url + '.mp4';
    fetch(url + '.json').then(response => {
      if (!response.ok) throw new Error('Missing tour coordinates');
      return response.json();
    }).then(data => {
      if (!active || id !== loading) return;
      track = data;
      present();
    }).catch(() => { if (id === loading) fail(); });
  }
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
  video.addEventListener('error', fail);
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
      video.removeEventListener('error', fail);
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  };
};
