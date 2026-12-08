(() => {
  'use strict';

  function mount() {
    const section = document.getElementById('adrc');
    if (!section || section.dataset.mounted) return;
    section.dataset.mounted = 'true';
    const canvas = section.querySelector('.adrc-canvas');
    const fallback = section.querySelector('.adrc-fallback');
    const strategyButtons = [...section.querySelectorAll('[data-adrc-strategy]')];
    const buttons = [...section.querySelectorAll('[data-adrc-disturbance]')];
    const status = section.querySelector('[data-adrc-status]');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let ctx;
    try { ctx = canvas.getContext('2d', {alpha: true}); } catch (_) { ctx = null; }
    if (!ctx) { canvas.hidden = true; fallback.hidden = false; section.dataset.renderer = 'fallback'; }
    else section.dataset.renderer = 'canvas';

    // Dimensionless illustration, not measured product or competitor performance.
    // Both controllers receive the same disturbance, plant, actuator limit and lag.
    // PI is a conventional temperature-feedback baseline, not an ADRC off switch.
    // ADRC uses output and applied control to estimate the aggregate disturbance.
    // Principle: J. Han, From PID to Active Disturbance Rejection Control, 2009.
    const blank = () => ({y: 0, integral: 0, outputEstimate: 0, disturbanceEstimate: 0, control: 0});
    const models = {traditional: blank(), adrc: blank()};
    let strategy = 'adrc', kind = 'heat', age = 0, time = 0, impulse = 1;
    let width = 0, height = 0, dpr = 1, visible = false, raf = 0, last = 0, paintedAt = 0;
    let phase = '', currentLanguage = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
    let drawnDisturbance = 0, drawnDeviation = 0;
    const copy = {
      en: {
        quiet: 'Change the conditions. Compare the response.',
        traditionalHeat: 'Traditional control corrects the temperature error.',
        traditionalAmbient: 'Traditional control follows the temperature error.',
        adrcHeat: 'AEGIS ADRC estimates the extra heat and adjusts cooling.',
        adrcAmbient: 'AEGIS ADRC adjusts cooling as outside conditions change.',
        control: 'Compare control strategies', conditions: 'Choose the same conditions for both strategies',
        strategies: 'Control strategy'
      },
      zh: {
        quiet: '改变运行条件，对比两种控制响应。',
        traditionalHeat: '传统控制根据温度偏差，调整冷却输出。',
        traditionalAmbient: '传统控制随温度偏差，持续调整。',
        adrcHeat: 'AEGIS ADRC 估计新增热负荷，调节冷却。',
        adrcAmbient: 'AEGIS ADRC 随外界条件变化，调整冷却。',
        control: '对比控制方案', conditions: '为两种方案选择相同条件', strategies: '控制方案'
      }
    };
    function describe() {
      const next = !kind ? 'quiet' : strategy + (kind === 'heat' ? 'Heat' : 'Ambient');
      const value = copy[currentLanguage][next];
      if (phase !== next || status.textContent !== value) { phase = next; status.textContent = value; }
    }

    function translate(event) {
      const value = typeof event?.detail === 'string' ? event.detail : event?.detail?.lang || document.documentElement.lang;
      currentLanguage = value.startsWith('zh') ? 'zh' : 'en';
      section.querySelectorAll('[data-en][data-zh]').forEach(node => {
        node.textContent = node.dataset[currentLanguage].replace(/\\n/g, '\n');
      });
      section.querySelector('.adrc-console').setAttribute('aria-label', copy[currentLanguage].control);
      section.querySelector('.adrc-options').setAttribute('aria-label', copy[currentLanguage].conditions);
      section.querySelector('.adrc-strategies').setAttribute('aria-label', copy[currentLanguage].strategies);
      describe();
    }

    function resetExperiment() {
      Object.assign(models.traditional, blank()); Object.assign(models.adrc, blank());
      age = 0; impulse = 1;
    }
    function heatInput(condition, elapsed, transient) {
      if (condition === 'heat') return .73 + transient * .25;
      return .48 + .31 * Math.sin(elapsed * .58) + transient * .14;
    }
    function stepController(name, model, disturbance, dt) {
      const applied = model.control;
      let demand;
      if (name === 'traditional') {
        // Anti-windup PI: removes sustained temperature error as well.
        model.integral = Math.max(-2, Math.min(2, model.integral + dt * model.y));
        demand = 1.15 * model.y + .55 * model.integral;
      } else {
        const error = model.y - model.outputEstimate;
        demand = 1.15 * model.y + model.disturbanceEstimate;
        model.outputEstimate += dt * (model.disturbanceEstimate - applied - .12 * model.outputEstimate + 3.2 * error);
        model.disturbanceEstimate += dt * 2.56 * error;
      }
      model.y += dt * (disturbance - applied - .12 * model.y);
      model.control += dt * (Math.max(-1.7, Math.min(1.7, demand)) - applied) * 2.7;
    }

    // Sample the same equations as the ribbon, with a common input and time axis.
    // The first two model-time units show the undisturbed target.
    function plotComparison() {
      const traces = {traditional: [], adrc: []};
      const states = {traditional: blank(), adrc: blank()};
      const dt = 1 / 120;
      const steps = 18 * 120;
      for (let index = 0; index <= steps; index++) {
        const elapsed = index * dt;
        const sinceOnset = elapsed - 2;
        const disturbance = sinceOnset < 0 ? 0 : heatInput(kind, sinceOnset, Math.exp(-sinceOnset * .44));
        for (const [name, model] of Object.entries(states)) {
          if (index % 6 === 0) {
            const x = 34 + 412 * elapsed / 18;
            const y = 119 - 86 * model.y;
            traces[name].push((index ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2));
          }
          stepController(name, model, disturbance, dt);
        }
      }
      section.querySelector('#piTrace').setAttribute('d', traces.traditional.join(' '));
      section.querySelector('#adrcTrace').setAttribute('d', traces.adrc.join(' '));
      const condition = kind === 'heat' ? 'Heat load' : 'Outside heat';
      section.querySelector('#disturbanceLabel').textContent = condition + ' applied';
      section.querySelector('#responseTitle').textContent = 'Simulated PI and ADRC responses to ' + condition.toLowerCase();
    }
    function update(dt) {
      age += dt; time += dt; impulse *= Math.exp(-dt * .44);
      const disturbance = heatInput(kind, age, impulse);
      for (const [name, model] of Object.entries(models)) {
        stepController(name, model, disturbance, dt);
      }
      const model = models[strategy];
      const visualDeviation = Math.min(1, Math.abs(model.y) * 1.8);
      const visualDisturbance = Math.min(1, Math.abs(disturbance - model.control) * .8 + visualDeviation * .5);
      drawnDeviation += (visualDeviation - drawnDeviation) * Math.min(1, dt * 2.2);
      drawnDisturbance += (visualDisturbance - drawnDisturbance) * Math.min(1, dt * 2.5);
    }

    function render() {
      if (!ctx || !width || !height) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const mobile = section.clientWidth <= 760;
      const artWidth = mobile ? width * 1.08 : width * .81;
      const artHeight = mobile ? height * .92 : height;
      const clock = reduced.matches ? 1.2 : time;
      const unrest = drawnDisturbance;
      const deviation = drawnDeviation;
      const count = mobile ? 112 : 154;
      const segments = mobile ? 118 : 152;
      const drift = Math.sin(clock * .19) * .055;
      const centerY = mobile ? height * .50 : height * .56;
      const gradient = ctx.createLinearGradient(0, 0, artWidth, artHeight * .15);
      gradient.addColorStop(0, '#a8b6ca');
      gradient.addColorStop(.20, '#849ec4');
      gradient.addColorStop(.43, '#2a4b9e');
      gradient.addColorStop(.66, '#5f7db9');
      gradient.addColorStop(.85, '#b1bfd0');
      gradient.addColorStop(1, '#c4cdd6');
      ctx.lineWidth = mobile ? .65 : .72;
      ctx.strokeStyle = gradient;

      // A folded ribbon surface. Each filament is continuous, without chart axes,
      // particles, textures, external assets or pre-rendered animation frames.
      for (let line = 0; line < count; line++) {
        const v = line / (count - 1);
        const theta = v * Math.PI * 1.7 - Math.PI * .85;
        ctx.globalAlpha = .18 + .50 * Math.pow(Math.sin(v * Math.PI), 1.5);
        ctx.beginPath();
        for (let point = 0; point <= segments; point++) {
          const u = point / segments;
          const envelope = Math.pow(Math.sin(u * Math.PI), .75);
          const sweep = u * Math.PI * 2.32 - .93 + drift;
          const turn = theta + u * 5.8 + .12 * Math.sin(clock * .15);
          const radius = artHeight * (.16 + .045 * Math.sin(u * 4.2)) * envelope;
          const fold = Math.sin(turn);
          const localWave = Math.sin(u * 14 - clock * .76 + theta * 1.9);
          const ripple = Math.sin(u * 29 + clock * .9 + theta * .8);
          const excitation = unrest * envelope * (.065 * localWave + .017 * ripple);
          let x = artWidth * (u * 1.13 - .15) + Math.cos(turn) * radius * .61;
          let y = centerY + Math.sin(sweep) * artHeight * .115 + fold * radius;
          y += excitation * artHeight + deviation * Math.sin(u * 6.4 + theta) * envelope * artHeight * .065;
          x += unrest * Math.sin(u * 10 + clock * .4 + theta) * envelope * artWidth * .014;
          // Fine surface breathing continues even after the control response settles.
          y += Math.sin(u * 10.5 + theta * 2 + clock * .24) * artHeight * .005 * envelope;
          if (point === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Sparse luminous strands catch the light along the folded surface.
      ctx.strokeStyle = '#f8fcff';
      ctx.lineWidth = mobile ? .8 : 1;
      for (let line = 0; line < 17; line++) {
        const theta = line / 16 * Math.PI * 1.7 - Math.PI * .85;
        ctx.globalAlpha = .44;
        ctx.beginPath();
        for (let point = 0; point <= segments; point++) {
          const u = point / segments, envelope = Math.pow(Math.sin(u * Math.PI), .75);
          const turn = theta + u * 5.8 + .12 * Math.sin(clock * .15);
          const radius = artHeight * (.16 + .045 * Math.sin(u * 4.2)) * envelope;
          const wave = unrest * envelope * (.065 * Math.sin(u * 14 - clock * .76 + theta * 1.9) + .017 * Math.sin(u * 29 + clock * .9 + theta * .8));
          const x = artWidth * (u * 1.13 - .15) + Math.cos(turn) * radius * .61 + unrest * Math.sin(u * 10 + clock * .4 + theta) * envelope * artWidth * .014;
          const y = centerY + Math.sin(u * Math.PI * 2.32 - .93 + drift) * artHeight * .115 + Math.sin(turn) * radius + wave * artHeight + deviation * Math.sin(u * 6.4 + theta) * envelope * artHeight * .065 + Math.sin(u * 10.5 + theta * 2 + clock * .24) * artHeight * .005 * envelope;
          if (point === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      width = bounds.width; height = bounds.height;
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      if (ctx && width && height) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
      render();
    }

    function tick(stamp) {
      raf = 0;
      if (!visible || document.hidden || reduced.matches) return;
      const elapsed = last ? Math.min((stamp - last) / 1000, .075) : 1 / 60;
      last = stamp;
      let left = elapsed;
      while (left > 0) { const dt = Math.min(left, 1 / 120); update(dt); left -= dt; }
      describe();
      // Thirty frames per second avoids a second full-rate renderer below the 3D scene.
      if (stamp - paintedAt > 31) { render(); paintedAt = stamp; }
      raf = requestAnimationFrame(tick);
    }

    function resume() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0; last = 0;
      if (visible && !document.hidden && !reduced.matches) raf = requestAnimationFrame(tick);
      else render();
    }

    function showReducedState() {
      if (!reduced.matches) return;
      // Respect reduced motion with a settled, static result for each selected mode.
      resetExperiment();
      for (let i = 0; i < 420; i++) update(1 / 120);
      // Show the same representative instant without continuous motion.
      describe(); render();
    }

    buttons.forEach(button => button.addEventListener('click', () => {
      kind = button.dataset.adrcDisturbance;
      plotComparison();
      resetExperiment();
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      describe(); showReducedState(); render(); resume();
    }));
    strategyButtons.forEach(button => button.addEventListener('click', () => {
      strategy = button.dataset.adrcStrategy;
      strategyButtons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      section.dataset.strategy = strategy;
      // Both responses continue together: switching never changes their input.
      describe(); showReducedState(); render(); resume();
    }));
    const observer = new IntersectionObserver(entries => {
      // A direct anchor jump can queue both exit and enter records together.
      // Use the newest record so the earlier offscreen state cannot stop the loop.
      for (const entry of entries) if (entry.target === section) visible = entry.isIntersecting;
      resume();
    }, {threshold: 0});
    observer.observe(section);
    new ResizeObserver(resize).observe(section.querySelector('.adrc-art'));
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('aegis:language', translate);
    reduced.addEventListener('change', () => { showReducedState(); resume(); });
    canvas.addEventListener('contextlost', event => {
      event.preventDefault(); ctx = null; fallback.hidden = false; section.dataset.renderer = 'fallback';
    });
    canvas.addEventListener('contextrestored', () => {
      ctx = canvas.getContext('2d'); fallback.hidden = !!ctx; section.dataset.renderer = ctx ? 'canvas' : 'fallback'; resize();
    });
    plotComparison(); translate(); resize();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
