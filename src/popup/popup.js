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

  function queueList(s, showProgress) {
    return h(
      'ol',
      {},
      s.queue.map((q, i) => {
        const cls = showProgress ? ((s.done || []).includes(q.id) ? 'done' : i === s.currentIndex ? 'current' : '') : '';
        return h('li', { class: cls }, `${q.title} · ${JF.formatClock(q.durationSec)}`);
      })
    );
  }

  function view(st, set) {
    const s = st.session;
    switch (st.phase) {
      case P.SELECTING: {
        const free = Math.max(0, s.budgetSec - JF.queueSum(s.queue, set.planningRate));
        return [
          h('p', { class: 'eyebrow' }, 'Auswahlphase'),
          h('p', { class: 'big mono' }, `${JF.formatClock(free)}`),
          h('p', { class: 'muted' }, `frei von ${JF.formatMin(s.budgetSec)} · ${s.queue.length} Video(s) gewählt`),
          s.queue.length > 0 && queueList(s, false),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Zu YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('cancelSession') }, 'Abbrechen')
          ),
        ];
      }
      case P.WATCHING:
      case P.GRACE: {
        const rem = Math.max(0, s.budgetSec - s.usedSec);
        return [
          h('p', { class: 'eyebrow' }, st.phase === P.GRACE ? 'Letztes Video läuft zu Ende' : 'Restzeit'),
          h('p', { class: 'big mono' }, st.phase === P.GRACE ? '+' : JF.formatClock(rem)),
          s.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Danach'), h('span', { class: 'v' }, s.plan)),
          queueList(s, true),
          h(
            'div',
            { class: 'actions' },
            h('button', { class: 'btn primary', onclick: openYouTube }, 'Zu YouTube'),
            h('button', { class: 'btn secondary', onclick: () => send('cancelSession') }, 'Session jetzt beenden')
          ),
        ];
      }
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

  setInterval(() => {
    const el = document.getElementById('lock-left');
    if (el && current && current.st.lock) el.textContent = JF.formatClock((current.st.lock.until - Date.now()) / 1000);
  }, 1000);

  refresh();
})();
