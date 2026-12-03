/* Popup: Status der Session, optional Schnellstart. */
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
      return (await chrome.runtime.sendMessage({ type, ...data })) || { ok: false, error: 'Keine Antwort.' };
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
        h('p', { class: 'eyebrow' }, 'Tageslimit'),
        h('h1', {}, 'Für heute ist Schluss.'),
        h('p', { class: 'muted' }, 'Morgen geht es wieder.'),
      ];
    }
    if (!set.popupStart) {
      return [
        h('p', { class: 'eyebrow' }, 'Keine Session'),
        h('p', {}, 'Öffne YouTube, um mit einem Zeitbudget zu starten.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: openYouTube }, 'YouTube öffnen')),
      ];
    }

    let selected = set.defaultBudgetMin;
    const custom = h('input', { type: 'number', class: 'custom', min: 1, max: 720, placeholder: 'Min.' });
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
    const plan = h('input', { type: 'text', maxlength: 140, placeholder: 'Danach: z. B. Zur Hochschule fahren' });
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
      'Session starten'
    );
    return [
      h('p', { class: 'eyebrow' }, 'Neue Session'),
      h('h1', {}, 'Wie viel Zeit nimmst du dir?'),
      h('div', { class: 'section' }, h('span', { class: 'label' }, 'Minuten'), h('div', { class: 'row' }, chips, custom)),
      dailyRem != null && h('p', { class: 'muted small' }, `Heute noch ${JF.formatMin(dailyRem)} übrig.`),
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
          h('p', { class: 'eyebrow' }, 'Restzeit'),
          h('p', { class: 'big mono', id: 'remaining' }, JF.formatClock(rem)),
          h('p', { class: 'muted' }, `bis ${JF.formatTimeOfDay(s.endsAt)} Uhr · Budget ${JF.formatMin(s.budgetSec)}`),
          s.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Danach'), h('span', { class: 'v' }, s.plan)),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Zu YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('endSession') }, 'Session beenden')
          ),
        ];
      }
      case P.GRACE:
        return [
          h('p', { class: 'eyebrow' }, 'Zeit ist um'),
          h('h1', {}, 'Dein letztes Video läuft zu Ende.'),
          h('p', { class: 'muted' }, 'Danach macht YouTube Pause.'),
          s.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Danach'), h('span', { class: 'v' }, s.plan)),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Zu YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('endSession') }, 'Jetzt beenden')
          ),
        ];
      case P.LOCKED: {
        const left = Math.max(0, (st.lock.until - Date.now()) / 1000);
        const plan = st.lock.summary && st.lock.summary.plan;
        return [
          h('p', { class: 'eyebrow' }, 'Fertig für jetzt'),
          h('p', { class: 'big mono', id: 'lock-left' }, JF.formatClock(left)),
          h('p', { class: 'muted' }, `YouTube macht Pause bis ${JF.formatTimeOfDay(st.lock.until)} Uhr.`),
          plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Als Nächstes'), h('span', { class: 'v' }, plan)),
          h('p', { class: 'muted small' }, 'Den Notausgang findest du direkt auf youtube.com.'),
        ];
      }
      default:
        return idleView(st, set);
    }
  }

  function render(st, set) {
    current = { st, set };
    // Formular im Leerlauf nicht bei jeder Speicheränderung neu bauen (Eingaben bleiben).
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
    // Zeit oder Sperre abgelaufen → Service Worker aufräumen lassen (Antwort kommt über onChanged).
    const due = (st.phase === P.ACTIVE && JF.remainingSec(st.session) <= 0) || (st.phase === P.LOCKED && st.lock && Date.now() >= st.lock.until);
    if (due && !asked) {
      asked = true;
      send('getState').then(() => (asked = false));
    }
  }, 1000);

  refresh();
})();
