/* =============================================================================
   Archive tabs (Program · Speakers and Panels · Recordings · Sponsors)
   and the day buttons in the program.

   · The tab row is a focusgroup: Tab reaches the selected tab, the arrow keys
     move between tabs, and Enter, Space or a click selects one. Browsers that
     do not support focusgroup yet get a small add-on that provides it.
   · Hidden panels use hidden="until-found", so the browser's find-in-page can
     still search them; when it finds text in a hidden panel, that tab opens.
   · A link to a tab's name, like /past-workshops/2026/#recordings, opens that tab.
   ============================================================================= */

if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup')) {
  import('@microsoft/focusgroup-polyfill').then(({ polyfill }) => polyfill());
}

const FOCUSABLE = 'a[href], button, input, select, textarea, iframe, [tabindex]:not([tabindex="-1"])';

function hidePanel(panel) {
  panel.setAttribute('hidden', 'until-found');
}

function showPanel(panel) {
  panel.removeAttribute('hidden');
}

for (const tabs of document.querySelectorAll('[data-tabs]')) {
  const list = tabs.querySelector('[role="tablist"]');
  const buttons = [...list.querySelectorAll('[role="tab"]')];
  const panels = buttons.map((button) => document.getElementById(button.dataset.panel));

  const select = (index) => {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.toggleAttribute('focusgroupstart', i === index);
    });
    panels.forEach((panel, i) => {
      if (i === index) {
        showPanel(panel);
        // A panel with nothing to tab to is itself focusable, so keyboard users can reach it
        if (panel.querySelector(FOCUSABLE)) panel.removeAttribute('tabindex');
        else panel.setAttribute('tabindex', '0');
      } else {
        hidePanel(panel);
        panel.removeAttribute('tabindex');
      }
    });
    // On phones the tab row scrolls sideways: keep the selected tab in view
    buttons[index].scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
  };

  buttons.forEach((button, index) => button.addEventListener('click', () => select(index)));
  panels.forEach((panel, index) => panel.addEventListener('beforematch', () => select(index)));

  // "#recordings" opens the Recordings tab and brings the tab row into view
  const openFromAddress = () => {
    const index = buttons.findIndex((button) => button.dataset.panel === `panel-${decodeURIComponent(location.hash.slice(1))}`);
    if (index < 0) return;
    select(index);
    list.scrollIntoView({ block: 'start' });
  };
  openFromAddress();
  window.addEventListener('hashchange', openFromAddress);
}

for (const group of document.querySelectorAll('[data-days]')) {
  const buttons = [...group.querySelectorAll('[data-day]')];
  const days = buttons.map((button) => document.getElementById(button.dataset.day));

  const pick = (index) => {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    days.forEach((day, i) => (i === index ? showPanel(day) : hidePanel(day)));
  };

  buttons.forEach((button, index) => button.addEventListener('click', () => pick(index)));
  days.forEach((day, index) => day.addEventListener('beforematch', () => pick(index)));
}
