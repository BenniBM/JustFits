/*
 * Vollbild- und Karten-Screens. Jeder Screen hat einen Schlüssel – solange er gleich
 * bleibt, wird nicht neu gebaut (Eingaben bleiben erhalten), nur _update() läuft (Countdowns).
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const h = JF.h;
  const P = JF.PHASE;

  /* ---------- Notausgang (Sperre & Tageslimit) ---------- */

  function emergencyExit(confirmLabel) {
    const input = h('input', {
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'Satz hier abtippen',
      'aria-label': 'Satz zum Entsperren',
    });
    const status = h('p', { class: 'note' });
    const btn = h('button', { class: 'btn secondary', disabled: true }, 'Weiter');
    const box = h(
      'div',
      { class: 'exit', hidden: true },
      h('p', { class: 'note', style: 'margin-top:0' }, 'Tippe diesen Satz ab:'),
      h('p', { class: 'phrase' }, `„${JF.UNLOCK_PHRASE}“`),
      input,
      status,
      btn
    );
    const toggle = h(
      'button',
      {
        class: 'btn link',
        onclick: () => {
          box.hidden = !box.hidden;
          if (!box.hidden) input.focus();
        },
      },
      'Notausgang'
    );

    // Abtippen, nicht einfügen.
    for (const type of ['paste', 'drop']) input.addEventListener(type, (e) => e.preventDefault());

    let stage = 'type';
    const matches = () => JF.normalizePhrase(input.value) === JF.normalizePhrase(JF.UNLOCK_PHRASE);
    input.addEventListener('input', () => {
      if (stage === 'type') btn.disabled = !matches();
    });
    JF.onEnter(input, () => {
      if (!btn.disabled) btn.click();
    });

    btn.addEventListener('click', async () => {
      if (stage === 'type') {
        btn.disabled = true;
        const r = await JF.send('unlockRequest', { phrase: input.value });
        if (!r.ok) {
          status.textContent = r.error;
          btn.disabled = false;
          return;
        }
        stage = 'wait';
        input.disabled = true;
        const timer = setInterval(() => {
          if (!btn.isConnected) return clearInterval(timer);
          const left = Math.ceil((r.readyAt - Date.now()) / 1000);
          if (left > 0) {
            status.textContent = `Kurz durchatmen. Noch ${left} Sekunden.`;
            btn.textContent = `Warten … ${left}`;
          } else {
            clearInterval(timer);
            stage = 'confirm';
            status.textContent = 'Wenn du es immer noch willst:';
            btn.textContent = confirmLabel;
            btn.disabled = false;
          }
        }, 250);
      } else if (stage === 'confirm') {
        btn.disabled = true;
        const r = await JF.send('unlockConfirm');
        if (!r.ok) {
          status.textContent = r.error;
          btn.disabled = false;
        }
      }
    });

    return h('div', { class: 'exit-wrap' }, toggle, box);
  }

  /* ---------- Startbildschirm ---------- */

  function startScreen(ctx) {
    const { settings, state } = ctx;
    const dailyRem = JF.dailyRemaining(state, settings);
    let selected = settings.defaultBudgetMin;

    const custom = h('input', {
      type: 'number',
      class: 'custom',
      min: 1,
      max: 720,
      placeholder: 'Eigene',
      'aria-label': 'Eigene Minuten',
    });
    if (!JF.BUDGET_CHOICES.includes(selected)) custom.value = String(selected);

    const chips = JF.BUDGET_CHOICES.map((m) =>
      h(
        'button',
        {
          class: 'chip',
          onclick: () => {
            selected = m;
            custom.value = '';
            sync();
          },
        },
        `${m} Min.`
      )
    );
    const sync = () =>
      chips.forEach((c, i) => c.setAttribute('aria-pressed', String(!custom.value && JF.BUDGET_CHOICES[i] === selected)));
    custom.addEventListener('input', () => {
      const v = Number(custom.value);
      selected = v > 0 ? v : settings.defaultBudgetMin;
      sync();
    });
    sync();

    const plan = h('input', { type: 'text', maxlength: 140, placeholder: 'z. B. Zur Hochschule fahren' });
    const err = h('p', { class: 'error' });
    const start = async () => {
      startBtn.disabled = true;
      const r = await JF.send('startSession', { budgetMin: selected, plan: plan.value });
      if (!r.ok) {
        err.textContent = r.error;
        startBtn.disabled = false;
      }
    };
    const startBtn = h('button', { class: 'btn primary', onclick: start }, 'Session starten');
    for (const inp of [custom, plan]) JF.onEnter(inp, start);

    return h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('p', { class: 'eyebrow' }, 'YouTube mit Absicht'),
        h('h1', {}, 'Wie viel Zeit nimmst du dir?'),
        h('p', { class: 'lead' }, 'Leg dein Budget fest, bevor du stöberst. Danach siehst du nur noch Videos, die hineinpassen.'),
        h(
          'div',
          { class: 'section' },
          h('span', { class: 'label' }, 'Zeitbudget'),
          h('div', { class: 'row' }, chips, custom),
          dailyRem != null && h('p', { class: 'note' }, `Heute noch ${JF.formatMin(dailyRem)} übrig.`)
        ),
        h(
          'div',
          { class: 'section' },
          h('span', { class: 'label' }, 'Was hast du danach vor? ', h('span', { class: 'opt' }, '(optional)')),
          plan
        ),
        err,
        startBtn,
        h('p', { class: 'note' }, `Nach der Session macht YouTube ${JF.formatMin(settings.lockMin * 60)} Pause.`)
      )
    );
  }

  /* ---------- Tageslimit erreicht ---------- */

  function dailyScreen(ctx) {
    return h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('h1', {}, 'Für heute ist Schluss.'),
        h(
          'p',
          { class: 'lead' },
          `Dein Tageslimit von ${JF.formatMin(ctx.settings.dailyLimitMin * 60)} ist erreicht. Morgen geht es wieder.`
        ),
        emergencyExit('Für heute freigeben')
      )
    );
  }

  /* ---------- Abschluss + Sperre ---------- */

  const REASON = {
    queue: 'Deine Warteschlange ist durch.',
    budget: 'Dein Zeitbudget ist aufgebraucht.',
    manual: 'Du hast die Session beendet.',
  };

  function graceAvailable(ctx) {
    const o = ctx.state.lock && ctx.state.lock.graceOffer;
    return !!(o && o.videoId === JF.dom.currentVideoId() && Date.now() < o.expires);
  }

  function lockScreen(ctx, withGrace) {
    const lock = ctx.state.lock;
    const sum = lock.summary || { items: [] };
    const countdown = h('strong', { class: 'mono' });

    let graceBox = null;
    if (withGrace) {
      const o = lock.graceOffer;
      const btn = h(
        'button',
        {
          class: 'btn secondary',
          onclick: async () => {
            btn.disabled = true;
            const r = await JF.send('acceptGrace', { videoId: o.videoId });
            if (!r.ok) {
              btn.textContent = r.error;
            }
          },
        },
        `Dieses Video noch zu Ende schauen (noch ${JF.formatClock(o.remainingSec)})`
      );
      graceBox = h('div', { class: 'grace' }, btn);
    }

    const list = sum.items.length
      ? h(
          'ul',
          { class: 'watched' },
          sum.items.map((i) =>
            h('li', {}, h('span', { class: 't', title: i.title }, i.title), h('span', { class: 'd' }, JF.formatClock(i.watchedSec)))
          )
        )
      : h('p', { class: 'note', style: 'margin:0 0 28px' }, 'Diesmal kein Video geschaut.');

    const el = h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('h1', {}, 'Fertig für jetzt.'),
        h('p', { class: 'lead' }, REASON[lock.reason] || ''),
        graceBox,
        sum.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Als Nächstes'), h('span', { class: 'v' }, sum.plan)),
        h('p', { class: 'stat' }, `Geschaut: ${JF.formatMin(sum.usedSec)} von ${JF.formatMin(sum.budgetSec)}`),
        list,
        h('p', { class: 'pause' }, `YouTube macht Pause bis ${JF.formatTimeOfDay(lock.until)} Uhr · noch `, countdown),
        emergencyExit('YouTube entsperren')
      )
    );

    let asked = false;
    el._update = () => {
      const left = (lock.until - Date.now()) / 1000;
      countdown.textContent = JF.formatClock(left);
      if (graceBox && Date.now() > lock.graceOffer.expires) graceBox.hidden = true;
      if (left <= 0 && !asked) {
        asked = true;
        JF.send('getState'); // Service Worker hebt die Sperre auf
      }
    };
    return el;
  }

  /* ---------- Auswahlphase auf einer Watch-Seite ---------- */

  function selectScreen(ctx, info, inQueue, rest) {
    const rate = ctx.settings.planningRate;
    const eff = info.durationSec ? JF.effective(info.durationSec, rate) : null;
    const fits = eff != null && eff <= rest + 0.5;

    let action;
    if (inQueue) {
      action = [
        h('p', { class: 'stat' }, '✓ Ist in deiner Session.'),
        h('button', { class: 'btn secondary', onclick: () => JF.send('removeFromQueue', { id: info.id }) }, 'Wieder entfernen'),
      ];
    } else if (info.live) {
      action = h('p', { class: 'stat' }, 'Livestreams haben kein Ende und passen deshalb nicht in eine Session.');
    } else if (!info.durationSec) {
      action = h('p', { class: 'stat' }, 'Länge wird ermittelt …');
    } else if (fits) {
      action = h(
        'button',
        {
          class: 'btn primary',
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            const r = await JF.send('addToQueue', { item: { id: info.id, title: info.title, durationSec: info.durationSec } });
            if (!r.ok) JF.panel.toast(r.error);
          },
        },
        '+ Zur Session'
      );
    } else {
      action = h('p', { class: 'stat' }, `Passt nicht mehr in deine Restzeit (frei: ${JF.formatClock(rest)}).`);
    }

    const meta = info.durationSec
      ? `Länge ${JF.formatClock(info.durationSec)}` + (rate !== 1 ? ` · ≈ ${JF.formatClock(eff)} bei ${JF.rateLabel(rate)}` : '')
      : '';

    return h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'card' },
        h('p', { class: 'eyebrow' }, 'Auswahlphase'),
        h('h2', {}, info.title || 'Dieses Video'),
        meta && h('p', { class: 'lead' }, meta),
        h('div', { class: 'actions' }, action),
        h('p', { class: 'note' }, 'Abgespielt wird erst, wenn du die Session mit „Los geht’s“ startest.'),
        h(
          'div',
          { class: 'actions' },
          h(
            'button',
            { class: 'btn link', onclick: () => (history.length > 1 ? history.back() : location.assign('/')) },
            'Zurück zur Auswahl'
          )
        )
      )
    );
  }

  /* ---------- Schauphase, aber falsche Seite ---------- */

  function guardScreen(ctx, current, onWatchPage) {
    return h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'card' },
        h('p', { class: 'eyebrow' }, ctx.state.phase === P.GRACE ? 'Letztes Video' : 'Schauphase'),
        h('h2', {}, 'Deine Session läuft.'),
        h(
          'p',
          { class: 'lead' },
          onWatchPage
            ? 'Dieses Video ist nicht in deiner Warteschlange.'
            : 'Während der Schauphase bleibt es bei deiner Auswahl. Suche und Stöbern sind pausiert.'
        ),
        h(
          'div',
          { class: 'actions' },
          current &&
            h(
              'button',
              { class: 'btn primary block', onclick: () => location.assign(JF.watchUrl(current.id)) },
              `Weiter mit: ${current.title}`
            ),
          h('button', { class: 'btn link', onclick: () => JF.send('cancelSession') }, 'Session jetzt beenden')
        )
      )
    );
  }

  /* ---------- Montage ---------- */

  let mounted = { key: null, el: null };

  function describe(view, ctx) {
    const { state, settings } = ctx;
    switch (view.screen) {
      case 'start': {
        const rem = JF.dailyRemaining(state, settings);
        const blocked = rem != null && rem < 60;
        return {
          key: `start:${blocked}:${settings.defaultBudgetMin}:${settings.lockMin}:${settings.dailyLimitMin}`,
          make: () => (blocked ? dailyScreen(ctx) : startScreen(ctx)),
        };
      }
      case 'lock': {
        const withGrace = graceAvailable(ctx);
        return { key: `lock:${state.lock.endedAt}:${withGrace}`, make: () => lockScreen(ctx, withGrace) };
      }
      case 'select': {
        const s = state.session;
        const info = JF.dom.watchInfo() || { id: view.videoId };
        const inQueue = s.queue.some((q) => q.id === info.id);
        const rest = s.budgetSec - JF.queueSum(s.queue, settings.planningRate);
        return {
          key: `select:${info.id}:${inQueue}:${info.durationSec}:${info.live}:${Math.round(rest)}:${info.title}`,
          make: () => selectScreen(ctx, info, inQueue, rest),
        };
      }
      case 'guard': {
        const s = state.session;
        const current =
          state.phase === P.GRACE ? s.queue.find((q) => q.id === s.grace.videoId) : s.queue[s.currentIndex] || s.queue[0];
        return {
          key: `guard:${view.videoId}:${current && current.id}`,
          make: () => guardScreen(ctx, current, !!view.videoId),
        };
      }
      default:
        return { key: null, make: null };
    }
  }

  JF.screens = {
    show(view, ctx) {
      const { key, make } = describe(view, ctx);
      const layer = JF.ui.layer('overlay');
      if (key === mounted.key && (!mounted.el || mounted.el.isConnected)) {
        if (mounted.el && mounted.el._update) mounted.el._update();
        return;
      }
      layer.replaceChildren();
      mounted = { key, el: null };
      if (make) {
        const el = make();
        layer.append(el);
        mounted.el = el;
        if (el._update) el._update();
      }
    },
    tick() {
      if (mounted.el && mounted.el._update) mounted.el._update();
    },
  };
})(globalThis);
