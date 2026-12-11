(() => {
  'use strict';

  const panels = Array.from(document.querySelectorAll('.chapter-panel'));
  if (!panels.length) return;
  const root = document.documentElement;
  const journey = document.getElementById('journey');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const chapterDuration = 540;
  const tolerance = 2;
  const wheelThreshold = 56;
  const touchThreshold = 48;
  const wheelGestureGap = 220;
  let paint = 0;
  let frame = 0;
  let moving = null;
  let touch = null;
  let settleTimer = 0;
  let heldPosition = null;
  let lastWheel = -Infinity;
  let lastWheelDirection = 0;
  let accumulated = 0;
  let turned = false;

  function render() {
    paint = 0;
    const positions = panels.map(panel => panel.getBoundingClientRect());
    panels.forEach((panel, index) => {
      const {top, height} = positions[index];
      const distance = top / Math.max(1, height);
      panel.style.setProperty('--chapter-enter', Math.max(0, Math.min(1, distance)).toFixed(3));
      panel.style.setProperty('--chapter-leave', Math.max(0, Math.min(1, -distance)).toFixed(3));
    });
  }

  function queuePaint() {
    if (!paint) paint = requestAnimationFrame(render);
  }

  const pageTop = panel => panel.getBoundingClientRect().top + window.scrollY;
  const tourStops = () => window.aegisExperience?.scrollStops() ?? [];

  function nextStop(direction) {
    const y = window.scrollY;
    const stops = tourStops();
    if (stops.length && y <= stops[stops.length - 1] + tolerance) {
      if (direction < 0) stops.reverse();
      const stop = stops.find(top => (top - y) * direction > tolerance);
      if (stop !== undefined) return stop;
    }

    // From the bottom of one chapter, turn to the top of the next. The
    // interior of a chapter taller than the viewport remains freely scrollable.
    const viewport = root.clientHeight;
    for (const panel of panels) {
      const top = pageTop(panel);
      const distance = top - y;
      if (direction > 0 && distance > tolerance && distance <= viewport + tolerance) return top;
      if (direction < 0 && distance >= -tolerance && distance < viewport - tolerance) {
        return Math.max(0, top - viewport);
      }
    }
    return null;
  }

  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(settleTimer);
    moving = null;
  }

  function glide(to, direction, immediate = false) {
    stop();
    window.aegisExperience?.stop();
    const from = window.scrollY;
    const duration = window.aegisExperience?.modelTransitionDuration?.(from, to) ?? chapterDuration;
    const began = performance.now();
    let written = from;
    moving = {direction, from};

    function tick(now) {
      if (Math.abs(window.scrollY - written) > tolerance) {
        stop();
        queueSettle();
        return;
      }
      const t = immediate || reduced.matches ? 1 : Math.max(0, Math.min(1, (now - began) / duration));
      // Quintic smoothstep keeps acceleration continuous through the turn.
      const eased = t ** 3 * (10 + t * (-15 + 6 * t));
      window.scrollTo({top: from + (to - from) * eased, behavior: 'instant'});
      written = window.scrollY;
      if (t < 1) frame = requestAnimationFrame(tick);
      else stop();
    }

    if (immediate || reduced.matches) tick(began);
    else frame = requestAnimationFrame(tick);
  }

  function step(direction) {
    if (moving?.direction === direction) return;
    const to = moving?.direction === -direction ? moving.from : nextStop(direction);
    if (to !== null) glide(to, direction);
  }

  function settle() {
    if (moving || touch || window.aegisExperience?.playing ||
        document.querySelector('dialog[open],.site-header.menu-open')) return;
    const y = window.scrollY;
    if (heldPosition !== null && Math.abs(y - heldPosition) <= tolerance) return;
    heldPosition = null;
    const stops = tourStops();
    if (!stops.length || y > stops[stops.length - 1] + tolerance) {
      const panel = panels.find(panel => {
        const distance = pageTop(panel) - y;
        return distance > tolerance && distance < root.clientHeight - tolerance;
      });
      if (!panel) return;
      const top = pageTop(panel);
      stops.length = 0;
      stops.push(top - root.clientHeight, top);
    }
    const nearest = stops.reduce((a, b) => Math.abs(a - y) <= Math.abs(b - y) ? a : b);
    if (Math.abs(nearest - y) > tolerance) glide(nearest, Math.sign(nearest - y));
  }

  function queueSettle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 180);
  }

  function ignored(event) {
    return event.defaultPrevented || document.querySelector('dialog[open],.site-header.menu-open') ||
      event.target instanceof Element && event.target.closest('input,select,textarea,[contenteditable=true],[data-native-scroll]');
  }

  function nestedScroll(target, direction) {
    for (let node = target; node instanceof Element && node !== document.body; node = node.parentElement) {
      if (node.scrollHeight <= node.clientHeight + tolerance || !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
      if (direction < 0 ? node.scrollTop > 1 : node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
    }
    return false;
  }

  window.addEventListener('wheel', event => {
    if (ignored(event) || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
        !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? root.clientHeight : 1;
    const delta = event.deltaY * unit;
    const direction = Math.sign(delta);
    const now = event.timeStamp;
    const amount = Math.abs(delta);
    const fresh = now - lastWheel > wheelGestureGap || direction !== lastWheelDirection;
    if (nestedScroll(event.target, direction) ||
        (!moving && nextStop(direction) === null && (fresh || !turned))) {
      lastWheel = -Infinity;
      return;
    }
    event.preventDefault();
    if (fresh) {
      accumulated = 0;
      turned = false;
    }
    lastWheelDirection = direction;
    lastWheel = now;
    // A continuous wheel gesture advances once, including its momentum tail.
    if (turned) return;
    accumulated += amount;
    if (accumulated >= wheelThreshold) {
      heldPosition = null;
      turned = true;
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
      if (!dy) return;
      if (Math.abs(clientX - touch.x) > Math.abs(dy) ||
          (!moving && nextStop(Math.sign(dy)) === null) || nestedScroll(event.target, Math.sign(dy))) {
        touch = null;
        return;
      }
    }
    event.preventDefault();
    if (!touch.turned && Math.abs(dy) >= touchThreshold) {
      touch.turned = true;
      heldPosition = null;
      step(Math.sign(dy));
    }
  }, {passive: false});

  function endTouch() {
    touch = null;
    queueSettle();
  }
  window.addEventListener('touchend', endTouch, {passive: true});
  window.addEventListener('touchcancel', endTouch, {passive: true});

  window.addEventListener('keydown', event => {
    if (ignored(event) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (['Home', 'End', 'Escape'].includes(event.key)) {
      if (moving) {
        stop();
        queueSettle();
      }
      return;
    }
    if (event.target instanceof Element && event.target.closest('a,button,summary,[role=tab],[role=radio]')) return;
    let direction;
    if (event.key === ' ') direction = event.shiftKey ? -1 : 1;
    else if (['ArrowDown','PageDown'].includes(event.key)) direction = 1;
    else if (['ArrowUp','PageUp'].includes(event.key)) direction = -1;
    else return;
    if ((!moving && nextStop(direction) === null) || nestedScroll(event.target, direction)) return;
    event.preventDefault();
    heldPosition = null;
    if (!event.repeat || !moving) step(direction);
  });

  function reset() {
    stop();
    touch = null;
    heldPosition = null;
    lastWheel = -Infinity;
    queuePaint();
  }
  window.aegisChapters = {
    goTo(target, options = {}) {
      const panel = typeof target === 'string' ? document.getElementById(target.replace(/^#/, '')) : target;
      if (!panels.includes(panel)) return false;
      reset();
      glide(pageTop(panel), 0, Boolean(options.immediate));
      return true;
    },
    holdPosition() {
      reset();
      heldPosition = window.scrollY;
    },
    stop: reset
  };
  window.addEventListener('scroll', () => {
    queuePaint();
    if (!moving && !window.aegisExperience?.playing) queueSettle();
  }, {passive: true});
  window.addEventListener('resize', () => {
    const interrupted = Boolean(moving);
    reset();
    if (interrupted) queueSettle();
  });
  window.addEventListener('pagehide', reset);
  window.addEventListener('pageshow', queuePaint);
  reduced.addEventListener('change', reset);
  if (journey && 'ResizeObserver' in window) new ResizeObserver(queuePaint).observe(journey);
  queuePaint();
})();
