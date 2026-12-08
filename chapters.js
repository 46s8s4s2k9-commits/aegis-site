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

    // Let the browser consume the entire gesture, including touch momentum.
    // Complete the transition only if the viewport already straddles a chapter boundary.
    let startY = null;
    let previousY = window.scrollY;
    let direction = 0;
    let fingerDown = false;
    let timer = 0;
    let glideFrame = 0;
    let wheelGesture = false;
    const pause = 160;

    function interrupt() {
      clearTimeout(timer);
      startY = null;
      fingerDown = false;
      direction = 0;
      wheelGesture = false;
      cancelAnimationFrame(glideFrame);
      glideFrame = 0;
    }

    function glide(offset) {
      const from = window.scrollY;
      if (reduced.matches) {
        window.scrollBy({top: offset, behavior: 'instant'});
        return;
      }
      const began = performance.now();
      const duration = Math.min(360, 180 + Math.abs(offset) * .25);
      let written = from;
      function frame(now) {
        glideFrame = 0;
        // Native scrolling may reach the compositor before our input listener.
        if (Math.abs(window.scrollY - written) > 1) return;
        const t = clamp((now - began) / duration);
        window.scrollTo({top: from + offset * (1 - (1 - t) ** 3), behavior: 'instant'});
        written = window.scrollY;
        if (t < 1) glideFrame = requestAnimationFrame(frame);
      }
      glideFrame = requestAnimationFrame(frame);
    }

    function finishGesture() {
      const travel = window.scrollY - startY;
      startY = null;
      const height = document.documentElement.clientHeight;
      const threshold = Math.min(96, Math.max(48, height * .12));
      if (Math.abs(travel) < threshold || Math.sign(travel) !== direction) return;
      const down = travel > 0;
      for (const panel of panels) {
        const seam = panel.getBoundingClientRect().top;
        if (seam <= 1 || seam >= height - 1) continue;
        const entered = down ? height - seam : seam;
        if (entered < threshold - 1) continue;
        const offset = down ? seam : seam - height;
        glide(offset);
        break;
      }
    }

    function waitForRest() {
      clearTimeout(timer);
      if (startY !== null && !fingerDown) timer = setTimeout(finishGesture, pause);
    }

    function ignoreGesture(event) {
      return event.defaultPrevented || document.querySelector('dialog[open],.site-header.menu-open') ||
        event.target instanceof Element && event.target.closest('input,select,textarea,[contenteditable=true],[data-native-scroll]');
    }

    window.addEventListener('wheel', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY ||
          Math.abs(event.deltaX) > Math.abs(event.deltaY) || ignoreGesture(event)) {
        interrupt();
        return;
      }
      if (glideFrame) interrupt();
      wheelGesture = true;
      const sign = Math.sign(event.deltaY);
      if (startY === null || sign !== direction) startY = previousY;
      direction = sign;
      waitForRest();
    }, {passive: true});

    window.addEventListener('touchstart', event => {
      interrupt();
      if (event.touches.length === 1 && !ignoreGesture(event)) {
        fingerDown = true;
        previousY = startY = window.scrollY;
      }
    }, {passive: true});
    window.addEventListener('touchend', () => {
      fingerDown = false;
      waitForRest();
    }, {passive: true});
    window.addEventListener('touchcancel', interrupt, {passive: true});
    window.addEventListener('pointerdown', interrupt, {passive: true});
    window.addEventListener('keydown', interrupt);

    function scrolled() {
      const y = window.scrollY;
      if (startY !== null && y !== previousY) {
        if (!wheelGesture) {
          const sign = Math.sign(y - previousY);
          if (direction && sign !== direction) startY = previousY;
          direction = sign;
        }
        waitForRest();
      }
      previousY = y;
      queue();
    }

    window.aegisChapters = {
      goTo(target, options = {}) {
        const panel = typeof target === 'string'
          ? document.getElementById(target.replace(/^#/, ''))
          : target;
        if (!panels.includes(panel)) return false;
        interrupt();
        window.aegisExperience?.stop();
        panel.scrollIntoView({
          behavior: options.immediate || reduced.matches ? 'instant' : 'smooth',
          block: 'start'
        });
        return true;
      },
      stop() {
        interrupt();
        window.scrollTo({top: window.scrollY, behavior: 'instant'});
      }
    };

    window.addEventListener('scroll', scrolled, {passive: true});
    window.addEventListener('resize', () => { interrupt(); queue(); });
    window.addEventListener('pagehide', interrupt);
    window.addEventListener('pageshow', queue);
    const journey = document.getElementById('journey');
    if (journey) new ResizeObserver(queue).observe(journey);
    queue();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
