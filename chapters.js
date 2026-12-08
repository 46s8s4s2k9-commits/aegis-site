/* Deliberate, reversible chapter transitions after the product experience. */
(() => {
  'use strict';
  function mount() {
    const panels = [...document.querySelectorAll('.chapter-panel')];
    if (!panels.length) return;
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let animation = 0, paint = 0, resizeFrame = 0, destination = null;
    let locked = false, quietTimer = 0, lastWheel = -Infinity, accumulated = 0;
    let touch = null;
    const clamp = n => Math.max(0, Math.min(1, n));
    const top = panel => panel.getBoundingClientRect().top + window.scrollY;
    const height = () => panels[0].clientHeight || innerHeight;
    const positions = () => panels.map(top);
    const nearest = () => {
      const y = scrollY, points = positions();
      return points.reduce((best, p, i) => Math.abs(p - y) < Math.abs(points[best] - y) ? i : best, 0);
    };
    const blocked = () => document.querySelector('dialog[open],.site-header.menu-open');
    const control = target => target instanceof Element && target.closest('input,textarea,select,[contenteditable=true],[data-native-scroll]');
    const targetY = index => index < 0 ? Math.max(0, top(panels[0]) - height()) : top(panels[index]);

    function render() {
      paint = 0;
      const y = scrollY, h = height(), points = positions();
      panels.forEach((panel, i) => {
        const distance = (points[i] - y) / h;
        panel.style.setProperty('--chapter-enter', clamp(distance).toFixed(4));
        panel.style.setProperty('--chapter-leave', clamp(-distance).toFixed(4));
        panel.classList.toggle('chapter-current', Math.abs(distance) < .5);
      });
    }
    function queue() { if (!paint) paint = requestAnimationFrame(render); }
    function cancel(settle = false) {
      cancelAnimationFrame(animation); animation = 0;
      if (settle && destination !== null) window.scrollTo({top: targetY(destination), behavior: 'instant'});
      destination = null; root.classList.remove('chapter-transition'); queue();
    }
    function unlockAfterQuiet() {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => { if (!animation) { locked = false; accumulated = 0; } }, 210);
    }
    function go(index, immediate = false) {
      if (index < -1 || index >= panels.length) return false;
      cancel(); accumulated = 0; locked = true; destination = index;
      window.aegisExperience?.stop();
      const from = scrollY, to = targetY(index);
      if (immediate || reduced.matches || Math.abs(from - to) < 2) {
        window.scrollTo({top: to, behavior: 'instant'}); destination = null;
        unlockAfterQuiet(); queue(); return true;
      }
      root.classList.add('chapter-transition');
      const began = performance.now(), duration = Math.min(1120, 860 + Math.abs(to - from) / height() * 60);
      function tick(now) {
        const p = clamp((now - began) / duration);
        const eased = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        // Read the destination live: the product renderer can change journey height.
        window.scrollTo({top: from + (targetY(index) - from) * eased, behavior: 'instant'});
        queue();
        if (p < 1) animation = requestAnimationFrame(tick);
        else {
          animation = 0; destination = null; root.classList.remove('chapter-transition');
          if (performance.now() - lastWheel > 210) locked = false;
          else unlockAfterQuiet();
        }
      }
      animation = requestAnimationFrame(tick); return true;
    }
    function inRange(direction) {
      const start = top(panels[0]);
      return scrollY >= start - height() - 2 && (direction > 0 || scrollY >= start - 2);
    }
    function step(direction) {
      const start = top(panels[0]);
      if (scrollY < start - 2) return go(0);
      return go(Math.max(-1, Math.min(panels.length - 1, nearest() + direction)));
    }
    function canScrollInside(target, delta) {
      if (!(target instanceof Element)) return false;
      const panel = target.closest('.chapter-panel');
      if (!panel) return false;
      for (let node = target; node && panel.contains(node); node = node.parentElement) {
        if (node.scrollHeight > node.clientHeight + 3 && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
          if (delta < 0 ? node.scrollTop > 1 : node.scrollTop + node.clientHeight < node.scrollHeight - 2) return true;
        }
      }
      return false;
    }
    window.addEventListener('wheel', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || blocked() || control(event.target) || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height() : 1);
      if (!delta) return;
      if (animation) { event.preventDefault(); lastWheel = performance.now(); unlockAfterQuiet(); return; }
      if (!inRange(Math.sign(delta)) || canScrollInside(event.target, delta)) return;
      event.preventDefault();
      const now = performance.now(), quiet = now - lastWheel > 210;
      lastWheel = now; unlockAfterQuiet();
      if (quiet) locked = false;
      if (locked) return;
      if (Math.sign(accumulated) !== Math.sign(delta)) accumulated = 0;
      accumulated += delta;
      if (Math.abs(accumulated) >= 28) step(Math.sign(accumulated));
    }, {passive: false});

    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || blocked() || control(event.target)) return;
      if (event.target instanceof Element && event.target.closest('button,a,[role=tab],[role=radio]')) return;
      const direction = ['ArrowDown','PageDown'].includes(event.key) || event.key === ' ' && !event.shiftKey ? 1 :
        ['ArrowUp','PageUp'].includes(event.key) || event.key === ' ' && event.shiftKey ? -1 : 0;
      if (!direction || !inRange(direction) || canScrollInside(event.target, direction)) return;
      event.preventDefault(); if (!animation && !event.repeat) step(direction);
    });
    window.addEventListener('touchstart', event => {
      touch = null;
      if (event.touches.length !== 1 || blocked() || control(event.target)) return;
      const t = event.touches[0];
      touch = {x:t.clientX, y:t.clientY, target:event.target, captured:false, delta:0};
    }, {passive:true});
    window.addEventListener('touchmove', event => {
      if (!touch || event.touches.length !== 1 || blocked()) return;
      if (animation) { event.preventDefault(); return; }
      const t = event.touches[0], delta = touch.y - t.clientY, dx = touch.x - t.clientX;
      if (Math.abs(dx) > Math.abs(delta) || !inRange(Math.sign(delta)) || canScrollInside(touch.target, delta)) { touch = null; return; }
      if (Math.abs(delta) > 10) { event.preventDefault(); touch.captured = true; touch.delta = delta; }
    }, {passive:false});
    window.addEventListener('touchend', () => {
      const gesture = touch; touch = null;
      if (gesture?.captured && Math.abs(gesture.delta) > 38 && !animation) step(Math.sign(gesture.delta));
    }, {passive:true});
    window.addEventListener('touchcancel', () => { touch = null; }, {passive:true});

    function resize() {
      cancelAnimationFrame(resizeFrame);
      const aligned = scrollY >= top(panels[0]) - 2 ? (destination ?? nearest()) : null;
      cancel();
      root.style.setProperty('--chapter-height', `${innerHeight}px`);
      resizeFrame = requestAnimationFrame(() => {
        if (aligned !== null) window.scrollTo({top:targetY(aligned),behavior:'instant'});
        queue();
      });
    }
    window.aegisChapters = {
      goTo(target, options = {}) {
        const index = typeof target === 'string' ? panels.findIndex(p => p.id === target.replace(/^#/,'')) : panels.indexOf(target);
        return index >= 0 ? go(index, Boolean(options.immediate)) : false;
      },
      stop() { cancel(); locked = false; accumulated = 0; }
    };
    window.addEventListener('scroll', queue, {passive:true});
    window.addEventListener('resize', resize, {passive:true});
    const journey = document.getElementById('journey');
    if (journey) new ResizeObserver(queue).observe(journey);
    document.querySelectorAll('dialog').forEach(dialog => new MutationObserver(() => { if (dialog.open) cancel(true); }).observe(dialog,{attributes:true,attributeFilter:['open']}));
    document.addEventListener('visibilitychange', () => { if (document.hidden) { cancel(true); locked = false; } else queue(); });
    reduced.addEventListener('change', () => { cancel(true); locked = false; queue(); });
    window.addEventListener('pagehide', () => cancel());
    window.addEventListener('pageshow', queue);
    root.style.setProperty('--chapter-height', `${innerHeight}px`); queue();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
})();
