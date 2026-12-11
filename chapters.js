(() => {
  const panels = Array.from(document.querySelectorAll('.chapter-panel'));
  if (!panels.length) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  function render() {
    frame = 0;
    const positions = panels.map(panel => panel.getBoundingClientRect());
    panels.forEach((panel, i) => {
      const distance = positions[i].top / Math.max(1, positions[i].height);
      panel.style.setProperty('--chapter-enter', Math.max(0, Math.min(1, distance)).toFixed(3));
      panel.style.setProperty('--chapter-leave', Math.max(0, Math.min(1, -distance)).toFixed(3));
    });
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  window.aegisChapters = {
    goTo(target, options = {}) {
      const panel = typeof target === 'string' ? document.getElementById(target.replace(/^#/, '')) : target;
      if (!panels.includes(panel)) return false;
      panel.scrollIntoView({block:'start', behavior:options.immediate || reduced.matches ? 'auto' : 'smooth'});
      return true;
    },
    stop: queue
  };
  window.addEventListener('scroll', queue, {passive:true});
  window.addEventListener('resize', queue);
  window.addEventListener('pageshow', queue);
  if ('ResizeObserver' in window) new ResizeObserver(queue).observe(document.getElementById('journey'));
  queue();
})();
