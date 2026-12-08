/* Page scrolling drives the chapter artwork. Explicit navigation can still jump to a chapter. */
(() => {
  'use strict';

  function mount() {
    const panels = [...document.querySelectorAll('.chapter-panel')];
    if (!panels.length) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = value => Math.max(0, Math.min(1, value));
    let paint = 0;

    function render() {
      paint = 0;
      const positions = panels.map(panel => panel.getBoundingClientRect());
      panels.forEach((panel, index) => {
        const {top, height} = positions[index];
        const distance = top / Math.max(1, height);
        panel.style.setProperty('--chapter-enter', clamp(distance).toFixed(4));
        panel.style.setProperty('--chapter-leave', clamp(-distance).toFixed(4));
        panel.classList.toggle('chapter-current', Math.abs(distance) < .5);
      });
    }

    function queue() {
      if (!paint) paint = requestAnimationFrame(render);
    }

    window.aegisChapters = {
      goTo(target, options = {}) {
        const panel = typeof target === 'string'
          ? document.getElementById(target.replace(/^#/, ''))
          : target;
        if (!panels.includes(panel)) return false;
        window.aegisExperience?.stop();
        panel.scrollIntoView({
          behavior: options.immediate || reduced.matches ? 'instant' : 'smooth',
          block: 'start'
        });
        return true;
      },
      stop() {
        window.scrollTo({top: window.scrollY, behavior: 'instant'});
      }
    };

    window.addEventListener('scroll', queue, {passive: true});
    window.addEventListener('resize', queue);
    window.addEventListener('pageshow', queue);
    const journey = document.getElementById('journey');
    if (journey) new ResizeObserver(queue).observe(journey);
    queue();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
