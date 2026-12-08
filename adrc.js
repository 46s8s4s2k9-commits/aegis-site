(() => {
  'use strict';

  // Both controllers use the same dimensionless plant, heat input and actuator delay.
  function stepController(name, model, disturbance, dt) {
    const applied = model.control;
    let demand;
    if (name === 'pi') {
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

  function simulatedPeak(controller) {
    const model = {y: 0, integral: 0, outputEstimate: 0, disturbanceEstimate: 0, control: 0};
    const dt = 1 / 120;
    let peak = 0;
    for (let step = 0; step <= 18 * 120; step++) {
      const sinceOnset = step * dt - 2;
      const heat = sinceOnset < 0 ? 0 : .73 + .25 * Math.exp(-sinceOnset * .44);
      peak = Math.max(peak, model.y);
      stepController(controller, model, heat, dt);
    }
    return peak;
  }

  function mountTabs(list, onSelect) {
    const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
    function select(selected) {
      tabs.forEach((tab, index) => {
        const active = selected === index;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        panels[index].hidden = !active;
      });
      if (onSelect) onSelect(panels[selected]);
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => select(index));
      tab.addEventListener('keydown', event => {
        const to = {
          ArrowRight: (index + 1) % tabs.length,
          ArrowLeft: (index - 1 + tabs.length) % tabs.length,
          Home: 0,
          End: tabs.length - 1
        }[event.key];
        if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        select(to);
        tabs[to].focus({preventScroll: true});
      });
    });
    select(tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true'));
    list.hidden = false;
  }

  const walkthrough = document.querySelector('#adrc .control-tabs');
  const comparisons = document.querySelector('#results .control-tabs');
  if (!walkthrough || !comparisons) return;
  const signal = document.getElementById('controllerSignal');
  mountTabs(walkthrough, panel => { signal.textContent = panel.dataset.signal; });
  const relativePeak = 100 * simulatedPeak('adrc') / simulatedPeak('pi');
  const modelPanel = document.getElementById('modelPanel');
  modelPanel.querySelector('[data-model-improvement]').textContent = '≈' + Math.round(100 - relativePeak) + '%';
  modelPanel.querySelector('[data-model-relative]').textContent = '≈' + Math.round(relativePeak) + '%';
  modelPanel.querySelector('[data-model-bar]').style.width = relativePeak + '%';
  mountTabs(comparisons);
})();
