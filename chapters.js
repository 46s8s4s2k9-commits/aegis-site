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
  let queuedDirection = 0;
  let nativeDriftUntil = 0;
  let touch = null;
  let settleTimer = 0;
  let heldPosition = null;
  let lastWheel = -Infinity;
  let wheelDirection = 0;
  let wheelDistance = 0;
  let lastWheelAmount = 0;
  let wheelTurnAt = -Infinity;
  let steadyWheelSince = null;
  let steadyWheelDistance = 0;
  let layout = null;
  const panelEffects = new Map();
  let scrollContainers = new WeakMap();

  function chapterLayout() {
    if (!layout) {
      const y = window.scrollY;
      layout = {
        viewport: root.clientHeight,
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
    scrollContainers = new WeakMap();
    queuePaint();
  }

  const tourStops = () => window.aegisExperience?.scrollStops() ?? [];

  function nextStop(direction) {
    const y = window.scrollY;
    const stops = tourStops();
    if (stops.length && y <= stops[stops.length - 1] + tolerance) {
      const first = direction > 0 ? 0 : stops.length - 1;
      for (let index = first; index >= 0 && index < stops.length; index += direction) {
        if ((stops[index] - y) * direction > tolerance) return stops[index];
      }
    }

    // From the bottom of one chapter, turn to the top of the next. The
    // interior of a chapter taller than the viewport remains freely scrollable.
    const {viewport, panels} = chapterLayout();
    for (const {top} of panels) {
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
    queuedDirection = 0;
  }

  function glide(to, direction, immediate = false) {
    stop();
    window.aegisExperience?.stop();
    const from = window.scrollY;
    const experience = window.aegisExperience;
    const plan = experience?.modelTransitionPlan?.(from, to) ??
      [{to, duration: experience?.modelTransitionDuration?.(from, to) ?? chapterDuration}];
    const duration = plan.reduce((sum, part) => sum + part.duration, 0);
    const began = performance.now();
    let written = from;
    moving = {direction, from};

    function positionAt(elapsed) {
      let start = from;
      for (const part of plan) {
        if (elapsed < part.duration) {
          const t = elapsed / part.duration;
          // Quintic smoothstep also eases through the fully closed cabinet pose.
          const eased = t ** 3 * (10 + t * (-15 + 6 * t));
          return start + (part.to - start) * eased;
        }
        elapsed -= part.duration;
        start = part.to;
      }
      return to;
    }

    function tick(now) {
      if (now > nativeDriftUntil && Math.abs(window.scrollY - written) > tolerance) {
        stop();
        queueSettle();
        return;
      }
      const elapsed = Math.max(0, now - began);
      const complete = immediate || reduced.matches || elapsed >= duration;
      window.scrollTo({top: complete ? to : positionAt(elapsed), behavior: 'instant'});
      written = window.scrollY;
      if (!complete) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const next = queuedDirection;
      stop();
      if (next) step(next);
    }

    if (immediate || reduced.matches) tick(began);
    else frame = requestAnimationFrame(tick);
  }

  function step(direction) {
    heldPosition = null;
    if (moving?.direction === direction) {
      // Remember at most one deliberate turn while the camera is already moving.
      queuedDirection = direction;
      return;
    }
    const to = moving?.direction === -direction ? moving.from : nextStop(direction);
    if (to !== null) glide(to, direction);
  }

  function takeScrollInput(event) {
    if (event.cancelable) event.preventDefault();
    // Some browsers only let the first wheel event cancel native scrolling.
    else nativeDriftUntil = performance.now() + wheelGestureGap;
  }

  function settle() {
    if (moving || touch || window.aegisExperience?.playing ||
        document.querySelector('dialog[open],.site-header.menu-open')) return;
    const y = window.scrollY;
    if (heldPosition !== null && Math.abs(y - heldPosition) <= tolerance) return;
    heldPosition = null;
    const stops = tourStops();
    if (!stops.length || y > stops[stops.length - 1] + tolerance) {
      const {viewport, panels} = chapterLayout();
      const next = panels.find(({top}) => top - y > tolerance && top - y < viewport - tolerance);
      if (!next) return;
      stops.length = 0;
      stops.push(next.top - viewport, next.top);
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
    if (!(target instanceof Element)) return false;
    let containers = scrollContainers.get(target);
    if (!containers) {
      containers = [];
      for (let node = target; node instanceof Element && node !== document.body; node = node.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(node).overflowY)) containers.push(node);
      }
      scrollContainers.set(target, containers);
    }
    return containers.some(node => direction < 0
      ? node.scrollTop > 1
      : node.scrollTop + node.clientHeight < node.scrollHeight - 1);
  }

  window.addEventListener('wheel', event => {
    if (ignored(event) || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Read deltaMode first so older browsers report matching delta units.
    const mode = event.deltaMode;
    if (!event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const direction = Math.sign(event.deltaY);
    if (nestedScroll(event.target, direction)) return;

    const now = event.timeStamp;
    const unit = mode === 1 ? 20 : mode === 2 ? chapterLayout().viewport : 1;
    const amount = Math.abs(event.deltaY) * unit;
    const fresh = now - lastWheel > wheelGestureGap || direction !== wheelDirection;
    if (fresh) {
      wheelDistance = 0;
      wheelTurnAt = -Infinity;
      steadyWheelSince = null;
      steadyWheelDistance = 0;
    }

    // A fading tail stays with its original turn. A renewed push can queue the
    // next turn, and holding a wheel firmly can keep advancing one stop at a time.
    const turned = Number.isFinite(wheelTurnAt);
    const renewed = turned && now - wheelTurnAt >= 120 &&
      amount >= wheelThreshold / 2 && amount >= 1.75 * lastWheelAmount;
    if (turned && amount >= wheelThreshold / 3 && amount >= .97 * lastWheelAmount) {
      steadyWheelSince ??= now;
      steadyWheelDistance += amount;
    } else {
      steadyWheelSince = null;
      steadyWheelDistance = 0;
    }
    const sustained = !moving && steadyWheelSince !== null &&
      now - steadyWheelSince >= 180 && steadyWheelDistance >= wheelThreshold * 3;
    lastWheel = now;
    wheelDirection = direction;
    lastWheelAmount = amount;

    if (!moving && nextStop(direction) === null && (!turned || renewed || sustained)) {
      lastWheel = -Infinity;
      return;
    }
    takeScrollInput(event);
    if (turned && !renewed && !sustained) return;
    if (renewed || sustained) {
      wheelDistance = 0;
      wheelTurnAt = -Infinity;
    }
    wheelDistance += amount;
    if (wheelDistance < wheelThreshold) return;
    wheelTurnAt = now;
    steadyWheelSince = null;
    steadyWheelDistance = 0;
    step(direction);
  }, {passive: false});

  window.addEventListener('touchstart', event => {
    touch = null;
    if (event.touches.length !== 1 || ignored(event)) return;
    const {clientX, clientY} = event.touches[0];
    touch = {x: clientX, y: clientY, turned: false};
  }, {passive: true});

  window.addEventListener('touchmove', event => {
    if (!touch || event.touches.length !== 1 || ignored(event)) return;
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
    takeScrollInput(event);
    if (!touch.turned && Math.abs(dy) >= touchThreshold) {
      touch.turned = true;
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
    if (!event.repeat || !moving) step(direction);
  });

  function reset() {
    stop();
    touch = null;
    heldPosition = null;
    lastWheel = -Infinity;
    nativeDriftUntil = 0;
    invalidateLayout();
  }
  window.aegisChapters = {
    goTo(target, options = {}) {
      const panel = typeof target === 'string' ? document.getElementById(target.replace(/^#/, '')) : target;
      if (!panels.includes(panel)) return false;
      reset();
      const targetTop = chapterLayout().panels.find(item => item.panel === panel).top;
      glide(targetTop, 0, Boolean(options.immediate));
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
  window.addEventListener('pageshow', invalidateLayout);
  reduced.addEventListener('change', reset);
  if ('ResizeObserver' in window) {
    const resize = new ResizeObserver(invalidateLayout);
    for (const panel of panels) resize.observe(panel);
    if (journey) resize.observe(journey);
  }
  queuePaint();
})();
