// Loaded after window.load. All URLs are relative to this script, including
// from /team/<name>/ and from the GitHub Pages subdirectory.
(() => {
  'use strict';
  if (!window.caches || typeof VideoDecoder !== 'function' || !window.isSecureContext) return;
  const root = new URL('.', document.currentScript.src);
  const version = 'studio-1';
  const prefix = 'aegis-motion:' + root.pathname + ':';
  const name = prefix + version;
  // Match the published byte counts before promoting a download. A partial
  // response, a redirect to an HTML fallback or a failed write is never ready.
  const sizes = {
    wide: [717713,873416,695592,518082,1001103,2099191,2948644,3443539,2052603,2443860,3018530,2400720],
    portrait: [410724,516731,445263,309489,624843,1235529,1720282,1923720,1247505,1466432,1794625,1399144]
  };
  function asset(layout, part) {
    const file = part < 0 ? 'tour-' + layout + '.json' : 'tour-motion/' + layout + '-' + part + '.bin';
    return new URL('assets/' + file + '?v=' + version, root).href;
  }

  const preference = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-data: reduce)');
  const connection = navigator.connection;
  let cache, known = new Set(), fetching, timer, idle, pageAway = false, limited = false;
  let target = 0, direction = 1, quietUntil = performance.now() + 2200;
  let storageFull = false, activeReads = 0, layout = orientation();
  const failures = new Map();
  const orientationChanged = () => orientation() !== layout;
  function orientation() { return innerWidth < innerHeight ? 'portrait' : 'wide'; }
  function allowed() {
    return cache && !limited && !pageAway && !document.hidden && !preference.matches &&
      !connection?.saveData && !['slow-2g', '2g'].includes(connection?.effectiveType) &&
      !(connection?.downlink > 0 && connection.downlink < .8) && navigator.onLine !== false;
  }
  function queue(delay) {
    clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback?.(idle);
    idle = undefined;
    if (!allowed() || storageFull || fetching || activeReads) return;
    timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(step);
      else step();
    }, Math.max(delay, quietUntil - performance.now()));
  }
  function pause() {
    quietUntil = Math.max(quietUntil, performance.now() + 1500);
    if (fetching && (!fetching.claimed || !allowed())) fetching.controller.abort();
    queue(1500);
  }
  function refresh() {
    if (orientationChanged()) {
      layout = orientation();
      target = 0;
      direction = 1;
    }
    pause();
  }

  async function save(url, response, view, part, signal) {
    if (response.status !== 200) throw Error('Invalid tour response');
    const bytes = await response.arrayBuffer();
    if (signal?.aborted) return;
    if (part === -1) {
      const data = JSON.parse(new TextDecoder().decode(bytes));
      if (data.frames?.length !== 288 || data.detail?.group !== 24 || data.detail?.sizes?.length !== 288)
        throw Error('Invalid tour index');
    } else if (bytes.byteLength !== sizes[view][part]) {
      throw Error('Incomplete tour group');
    }
    const headers = {'Content-Type':part < 0 ? 'application/json' : 'application/octet-stream'};
    try {
      await cache.put(url, new Response(bytes, {headers}));
      known.add(url);
    } catch {
      // Quota and private-storage restrictions must not break playback.
      storageFull = true;
    }
    return new Response(bytes, {headers});
  }
  function nextPart() {
    const missing = i => {
      const url = asset(layout, i);
      return !known.has(url) && (failures.get(url) || 0) < 2;
    };
    if (missing(-1)) return -1;
    const count = sizes[layout].length;
    for (let n = 0; n < count; n++) {
      const part = (target + direction * n + count) % count;
      if (missing(part)) return part;
    }
  }
  async function step(deadline) {
    idle = undefined;
    if (!allowed() || fetching || activeReads || storageFull) return;
    if (performance.now() < quietUntil || (deadline && deadline.timeRemaining() < 5)) return queue(180);
    if (orientationChanged()) return refresh();
    // Run only one type of speculative work at a time.
    if (window.aegisExperience?.prepare?.()) return queue(600);
    const part = nextPart();
    if (part === undefined) return;
    const view = layout;
    const url = asset(view, part);
    const controller = new AbortController();
    const task = {url, controller, claimed:false};
    fetching = task;
    task.result = fetch(url, {priority:'low', signal:controller.signal})
      .then(response => save(url, response, view, part, controller.signal));
    let retry = false;
    try {
      await task.result;
    } catch {
      if (!controller.signal.aborted) {
        failures.set(url, (failures.get(url) || 0) + 1);
        retry = true;
      }
    } finally {
      fetching = null;
      queue(retry ? 4000 : 320);
    }
  }
  async function request(view, part, options) {
    const url = asset(view, part);
    const signal = options.signal;
    if (known.has(url)) {
      try {
        const stored = await cache.match(url);
        if (stored) return stored;
      } catch { /* Eviction is a cache miss. */ }
      known.delete(url);
    }
    // A foreground seek may claim a pending download. Preserve progressive
    // decoding for all other misses, writing a copy only after a complete read.
    const task = fetching;
    if (task?.url === url && !task.controller.signal.aborted) {
      task.claimed = true;
      signal?.addEventListener("abort", () => task.controller.abort(), {once:true});
      try {
        const ready = await task.result;
        if (ready) return ready.clone();
      } catch { /* Retry in the foreground below. */ }
    }
    if (task && !task.claimed) task.controller.abort();
    if (!allowed() || storageFull) return fetch(url, options);
    activeReads++;
    function done() { activeReads--; queue(1200); }
    try {
      const response = await fetch(url, options);
      save(url, response.clone(), view, part, signal).catch(() => {}).finally(done);
      return response;
    } catch (error) {
      done();
      throw error;
    }
  }
  function aim(view, frame, sign) {
    if (view !== layout) refresh();
    target = Math.floor(frame / 24);
    direction = sign < 0 ? -1 : 1;
  }
  function useLessData(value) { limited = value; pause(); }
  async function sync() {
    try {
      known = new Set((await cache.keys()).map(key => key.url));
      queue(300);
    } catch { /* The foreground player works independently. */ }
  }
  async function start() {
    try {
      cache = await caches.open(name);
      await sync();
    } catch { return; }
    window.aegisMedia = {
      request, aim, useLessData,
      has:(view, part) => known.has(asset(view, part)),
      quiet:() => Boolean(allowed() && performance.now() >= quietUntil)
    };
    for (const event of ['scroll','wheel','touchstart','touchmove','pointerdown','keydown']) {
      window.addEventListener(event, pause, {passive:true});
    }
    window.addEventListener('resize', refresh, {passive:true});
    window.addEventListener('pagehide', () => { pageAway = true; pause(); });
    window.addEventListener('pageshow', () => { pageAway = false; refresh(); sync(); });
    window.addEventListener('offline', pause);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', () => { refresh(); if (!document.hidden) sync(); });
    preference.addEventListener('change', refresh);
    connection?.addEventListener?.('change', () => {
      if (!allowed()) pause();
      else if (!fetching) queue(1000);
    });
    if (window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
      const observer = new PerformanceObserver(list => {
        if (list.getEntries().some(entry => entry.duration >= 80)) pause();
      });
      observer.observe({type:'longtask'});
    }
    // Only remove obsolete versions belonging to this site's path.
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name)
      .map(key => caches.delete(key)))).catch(() => {});
  }
  start().catch(() => {});
})();
