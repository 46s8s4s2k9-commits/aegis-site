/* A vertical gesture turns the page when the next chapter is within reach. */
(() => {
  'use strict';

  function mount() {
    const panels = [...document.querySelectorAll('.chapter-panel')];
    if (!panels.length) return;
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const duration = 420;
    const wheelThreshold = 16;
    const touchThreshold = 20;
    let paint = 0;
    let frame = 0;
    let moving = null;
    let queuedDirection = 0;
    let touch = null;
    let lastWheel = -Infinity;
    let previousDelta = 0;
    let accumulated = 0;
    let steadyDistance = 0;
    let turned = false;
    let lastTurn = -Infinity;

    function render() {
      paint = 0;
      const positions = panels.map(panel => panel.getBoundingClientRect());
      panels.forEach((panel, index) => {
        const {top, height} = positions[index];
        const distance = top / Math.max(1, height);
        panel.style.setProperty('--chapter-enter', Math.max(0, Math.min(1, distance)).toFixed(4));
        panel.style.setProperty('--chapter-leave', Math.max(0, Math.min(1, -distance)).toFixed(4));
        panel.classList.toggle('chapter-current', Math.abs(distance) < .5);
      });
    }

    function queuePaint() {
      if (!paint) paint = requestAnimationFrame(render);
    }

    // The two ends of a transition are the bottom of the outgoing chapter
    // and the top of the incoming one. Taller chapters scroll freely in between.
    function boundary(direction) {
      const viewport = root.clientHeight;
      return panels.find(panel => {
        const top = panel.getBoundingClientRect().top;
        return direction > 0 ? top > 2 && top <= viewport + 2 : top >= -2 && top < viewport - 2;
      });
    }

    function stop() {
      cancelAnimationFrame(frame);
      moving = null;
      queuedDirection = 0;
      root.classList.remove('chapter-transition');
    }

    function glide(panel, direction, immediate = false) {
      stop();
      window.aegisExperience?.stop();
      const from = window.scrollY;
      const began = performance.now();
      let written = from;
      moving = {panel, direction};
      root.classList.add('chapter-transition');
      function tick(now) {
        if (Math.abs(window.scrollY - written) > 2) { stop(); return; }
        const offset = direction < 0 ? root.clientHeight : 0;
        const to = panel.getBoundingClientRect().top + window.scrollY - offset;
        const t = immediate || reduced.matches ? 1 : Math.max(0, Math.min(1, (now - began) / duration));
        // The original ease-in/out curve keeps every section turn at the same pace.
        const eased = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        window.scrollTo({top: from + (to - from) * eased, behavior: 'instant'});
        written = window.scrollY;
        if (t < 1) { frame = requestAnimationFrame(tick); return; }
        const next = queuedDirection;
        stop();
        if (next) step(next);
      }
      if (immediate || reduced.matches) tick(began);
      else frame = requestAnimationFrame(tick);
    }

    function step(direction) {
      if (moving?.direction === direction) {
        queuedDirection = direction;
        return;
      }
      const panel = moving?.direction ? moving.panel : boundary(direction);
      if (panel) glide(panel, direction);
    }

    function ignored(event) {
      return event.defaultPrevented || document.querySelector('dialog[open],.site-header.menu-open') ||
        event.target instanceof Element && event.target.closest('input,select,textarea,[contenteditable=true],[data-native-scroll]');
    }

    function nestedScroll(target, direction) {
      for (let node = target; node instanceof Element && node !== document.body; node = node.parentElement) {
        if (node.scrollHeight <= node.clientHeight + 2 || !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
        if (direction < 0 ? node.scrollTop > 1 : node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
      }
      return false;
    }

    window.addEventListener('wheel', event => {
      if (ignored(event) || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
          !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1;
      const delta = event.deltaY * unit;
      const direction = Math.sign(delta);
      if ((!moving && !boundary(direction)) || nestedScroll(event.target, direction)) {
        lastWheel = -Infinity;
        return;
      }
      event.preventDefault();
      const now = event.timeStamp;
      const amount = Math.abs(delta);
      const prior = Math.abs(previousDelta);
      // Keep light ticks at a boundary until they add up to a turn.
      const fresh = lastWheel === -Infinity || direction !== Math.sign(previousDelta) ||
        (turned && now - lastWheel > 150);
      // A fresh push can rise out of an old trackpad momentum tail. A held
      // mouse wheel can also advance again, while a fading tail cannot.
      const push = now - lastTurn > 180 && prior <= 8 && amount >= Math.max(9, prior * 2);
      if (fresh || amount < prior * .96) steadyDistance = 0;
      steadyDistance += amount;
      const sustained = now - lastTurn >= duration && steadyDistance >= 48 && amount >= prior;
      if (fresh || (turned && (push || sustained))) { accumulated = 0; turned = false; }
      previousDelta = delta;
      lastWheel = now;
      if (turned) return;
      accumulated += amount;
      if (accumulated >= wheelThreshold) {
        turned = true;
        lastTurn = now;
        steadyDistance = 0;
        step(direction);
      }
    }, {passive: false});

    window.addEventListener('touchstart', event => {
      touch = null;
      if (event.touches.length !== 1 || ignored(event)) return;
      const {clientX, clientY} = event.touches[0];
      touch = {x: clientX, y: clientY, turned: false};
    }, {passive: true});
    window.addEventListener('touchmove', event => {
      if (!touch || event.touches.length !== 1 || !event.cancelable || ignored(event)) return;
      const {clientX, clientY} = event.touches[0];
      const dy = touch.y - clientY;
      if (!touch.turned) {
        if (!dy || Math.abs(clientX - touch.x) > Math.abs(dy) ||
            (!moving && !boundary(Math.sign(dy))) || nestedScroll(event.target, Math.sign(dy))) {
          touch = null;
          return;
        }
      }
      event.preventDefault();
      if (!touch.turned && Math.abs(dy) >= touchThreshold) {
        touch.turned = true;
        step(Math.sign(dy));
      }
    }, {passive: false});
    window.addEventListener('touchend', () => { touch = null; }, {passive: true});
    window.addEventListener('touchcancel', () => { touch = null; }, {passive: true});

    window.addEventListener('keydown', event => {
      if (ignored(event) || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Home' || event.key === 'End' || event.key === 'Escape') { stop(); return; }
      if (event.target instanceof Element && event.target.closest('a,button,summary,[role=tab],[role=radio]')) return;
      let direction;
      if (event.key === ' ') direction = event.shiftKey ? -1 : 1;
      else if (['ArrowDown','PageDown'].includes(event.key)) direction = 1;
      else if (['ArrowUp','PageUp'].includes(event.key)) direction = -1;
      else return;
      if ((!moving && !boundary(direction)) || nestedScroll(event.target, direction)) return;
      event.preventDefault();
      if (!event.repeat || !moving) step(direction);
    });

    function reset() {
      stop();
      touch = null;
      lastWheel = -Infinity;
      queuePaint();
    }
    window.aegisChapters = {
      goTo(target, options = {}) {
        const panel = typeof target === 'string' ? document.getElementById(target.replace(/^#/, '')) : target;
        if (!panels.includes(panel)) return false;
        reset();
        glide(panel, 0, Boolean(options.immediate));
        return true;
      },
      stop: reset
    };
    window.addEventListener('scroll', queuePaint, {passive: true});
    window.addEventListener('resize', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', queuePaint);
    reduced.addEventListener('change', reset);
    const journey = document.getElementById('journey');
    if (journey) new ResizeObserver(queuePaint).observe(journey);
    queuePaint();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
