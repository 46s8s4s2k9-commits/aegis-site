(() => {
  'use strict';

  const walkthrough = document.querySelector('#adrc .control-tabs');
  const signal = document.getElementById('controllerSignal');
  if (!walkthrough || !signal) return;

  const tabs = Array.from(walkthrough.querySelectorAll('[role="tab"]'));
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  function select(selected) {
    tabs.forEach((tab, index) => {
      const active = selected === index;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[index].hidden = !active;
    });
    signal.textContent = panels[selected].dataset.signal;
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
  walkthrough.hidden = false;
})();
