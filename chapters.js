(() => {
  'use strict';

  const panels = Array.from(document.querySelectorAll('.chapter-panel'));
  if (!panels.length) return;
  const root = document.documentElement;
  const journey = document.getElementById('journey');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paint = 0;
  let layout = null;
  const panelEffects = new Map();

  function chapterLayout() {
    if (!layout) {
      const y = window.scrollY;
      layout = {
        panels: panels.map(panel => {
          const {top, height} = panel.getBoundingClientRect();
          return {panel, top: top + y, height};
        })
      };
    }
    return layout;
  }

  function render() {
    paint = 0;
    const y = window.scrollY;
    for (const {panel, top, height} of chapterLayout().panels) {
      const distance = (top - y) / Math.max(1, height);
      const enter = Math.max(0, Math.min(1, distance));
      const leave = Math.max(0, Math.min(1, -distance));
      const previous = panelEffects.get(panel);
      if (previous?.enter !== enter) panel.style.setProperty('--chapter-enter', enter.toFixed(3));
      if (previous?.leave !== leave) panel.style.setProperty('--chapter-leave', leave.toFixed(3));
      if (previous?.enter !== enter || previous?.leave !== leave) panelEffects.set(panel, {enter, leave});
    }
  }

  function queuePaint() {
    if (!paint) paint = requestAnimationFrame(render);
  }

  function invalidateLayout() {
    layout = null;
    queuePaint();
  }

  // Native scrolling owns wheel, keyboard, touch, inertia and interruption.
  // Only explicit links can reposition the page. Skip long flights through the tour.
  window.aegisChapters = {
    goTo(target, {immediate = false} = {}) {
      const panel = typeof target === 'string' ? document.getElementById(target.replace(/^#/, '')) : target;
      if (!panels.includes(panel)) return false;
      const distance = panel.getBoundingClientRect().top;
      const jump = immediate || reduced.matches || Math.abs(distance) > root.clientHeight * 1.5;
      window.scrollTo({top: window.scrollY + distance, behavior: jump ? 'instant' : 'smooth'});
      return true;
    },
    stop() {
      window.scrollTo({top: window.scrollY, behavior: 'instant'});
    }
  };
  window.addEventListener('scroll', queuePaint, {passive: true});
  window.addEventListener('resize', invalidateLayout);
  window.addEventListener('pageshow', invalidateLayout);
  reduced.addEventListener('change', invalidateLayout);
  if ('ResizeObserver' in window) {
    const resize = new ResizeObserver(invalidateLayout);
    for (const panel of panels) resize.observe(panel);
    if (journey) resize.observe(journey);
  }
  queuePaint();
})();
