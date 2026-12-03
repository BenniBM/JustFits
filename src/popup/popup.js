/* Popup: session status, optional quick start. */
(function () {
  'use strict';
  const h = JF.h;
  const P = JF.PHASE;
  const app = document.getElementById('app');
  let lastKey = null;
  let current = null;

  document.getElementById('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

  async function send(type, data = {}) {
    try {
      return (await chrome.runtime.sendMessage({ type, ...data })) || { ok: false, error: 'No response.' };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  async function openYouTube() {
    const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    if (tabs.length) {
      await chrome.tabs.update(tabs[0].id, { active: true });
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: 'https://www.youtube.com/' });
    }
    window.close();
  }

  function idleView(st, set) {
    const dailyRem = JF.dailyRemaining(st, set);
    if (dailyRem != null && dailyRem < 60) {
      return [
        h('p', { class: 'eyebrow' }, 'Daily limit'),
        h('h1', {}, 'That’s it for today.'),
        h('p', { class: 'muted' }, 'See you tomorrow.'),
      ];
    }
    if (!set.popupStart) {
      return [
        h('p', { class: 'eyebrow' }, 'No session'),
        h('p', {}, 'Open YouTube to start with a time budget.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: openYouTube }, 'Open YouTube')),
      ];
    }

    let selected = set.defaultBudgetMin;
    const custom = h('input', { type: 'number', class: 'custom', min: 1, max: 720, placeholder: 'min' });
    if (!JF.BUDGET_CHOICES.includes(selected)) custom.value = String(selected);
    const chips = JF.BUDGET_CHOICES.map((m) =>
      h('button', { class: 'chip', onclick: () => { selected = m; custom.value = ''; sync(); } }, `${m}`)
    );
    const sync = () =>
      chips.forEach((c, i) => c.setAttribute('aria-pressed', String(!custom.value && JF.BUDGET_CHOICES[i] === selected)));
    custom.addEventListener('input', () => {
      selected = Number(custom.value) > 0 ? Number(custom.value) : set.defaultBudgetMin;
      sync();
    });
    sync();
    const plan = h('input', { type: 'text', maxlength: 140, placeholder: 'Then: e.g. Touch grass' });
    const err = h('p', { class: 'error' });
    const start = h(
      'button',
      {
        class: 'btn primary',
        onclick: async () => {
          start.disabled = true;
          const r = await send('startSession', { budgetMin: selected, plan: plan.value });
          if (!r.ok) {
            err.textContent = r.error;
            start.disabled = false;
            return;
          }
          openYouTube();
        },
      },
      'Start session'
    );
    return [
      h('p', { class: 'eyebrow' }, 'New session'),
      h('h1', {}, 'How much time are you giving yourself?'),
      h('div', { class: 'section' }, h('span', { class: 'label' }, 'Minutes'), h('div', { class: 'row' }, chips, custom)),
      dailyRem != null && h('p', { class: 'muted small' }, `${JF.formatMin(dailyRem)} left today.`),
      h('div', { class: 'section' }, plan),
      err,
      start,
    ];
  }

  function view(st, set) {
    const s = st.session;
    switch (st.phase) {
      case P.ACTIVE: {
        const rem = JF.remainingSec(s);
        return [
          h('p', { class: 'eyebrow' }, 'Time left'),
          h('p', { class: 'big mono', id: 'remaining' }, JF.formatClock(rem)),
          h('p', { class: 'muted' }, `until ${JF.formatTimeOfDay(s.endsAt)} · budget ${JF.formatMin(s.budgetSec)}`),
          s.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Up next'), h('span', { class: 'v' }, s.plan)),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Go to YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('endSession') }, 'End session')
          ),
        ];
      }
      case P.GRACE:
        return [
          h('p', { class: 'eyebrow' }, 'Time’s up'),
          h('h1', {}, 'Your last video is finishing.'),
          h('p', { class: 'muted' }, 'After that, YouTube takes a break.'),
          s.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Up next'), h('span', { class: 'v' }, s.plan)),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Go to YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('endSession') }, 'End now')
          ),
        ];
      case P.LOCKED: {
        const left = Math.max(0, (st.lock.until - Date.now()) / 1000);
        const plan = st.lock.summary && st.lock.summary.plan;
        return [
          h('p', { class: 'eyebrow' }, 'Done for now'),
          h('p', { class: 'big mono', id: 'lock-left' }, JF.formatClock(left)),
          h('p', { class: 'muted' }, `YouTube is on a break until ${JF.formatTimeOfDay(st.lock.until)}.`),
          plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Up next'), h('span', { class: 'v' }, plan)),
          h('p', { class: 'muted small' }, 'You’ll find the emergency exit on youtube.com.'),
        ];
      }
      default:
        return idleView(st, set);
    }
  }

  function render(st, set) {
    current = { st, set };
    // Don't rebuild the idle form on every storage change (keeps inputs).
    const key = st.phase === P.IDLE ? `idle:${JSON.stringify(set)}:${(JF.dailyRemaining(st, set) ?? Infinity) < 60}` : null;
    if (key && key === lastKey) return;
    lastKey = key;
    app.replaceChildren(...view(st, set).flat().filter(Boolean));
  }

  async function refresh() {
    const r = await send('getState');
    if (r.ok) render(r.state, r.settings);
    else app.replaceChildren(h('p', { class: 'error' }, r.error));
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !current) return;
    const st = changes.state ? changes.state.newValue || JF.initialState() : current.st;
    const set = changes.settings ? JF.withDefaults(changes.settings.newValue) : current.set;
    render(st, set);
  });

  let asked = false;
  setInterval(() => {
    if (!current) return;
    const { st } = current;
    const lockEl = document.getElementById('lock-left');
    if (lockEl && st.lock) lockEl.textContent = JF.formatClock((st.lock.until - Date.now()) / 1000);
    const remEl = document.getElementById('remaining');
    if (remEl && st.session) remEl.textContent = JF.formatClock(JF.remainingSec(st.session));
    // Time or lock expired → let the service worker clean up (the answer arrives via onChanged).
    const due = (st.phase === P.ACTIVE && JF.remainingSec(st.session) <= 0) || (st.phase === P.LOCKED && st.lock && Date.now() >= st.lock.until);
    if (due && !asked) {
      asked = true;
      send('getState').then(() => (asked = false));
    }
  }, 1000);

  refresh();
})();
