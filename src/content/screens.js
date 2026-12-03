/*
 * Full-screen and card screens. Each screen has a key: as long as it stays the same,
 * nothing is rebuilt (inputs are kept), only _update() runs (countdowns).
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const h = JF.h;

  /* ---------- Emergency exit (lock & daily limit) ---------- */

  function emergencyExit(confirmLabel) {
    const input = h('input', {
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'Type the sentence here',
      'aria-label': 'Sentence to unlock',
    });
    const status = h('p', { class: 'note' });
    const btn = h('button', { class: 'btn secondary', disabled: true }, 'Continue');
    const box = h(
      'div',
      { class: 'exit', hidden: true },
      h('p', { class: 'note', style: 'margin-top:0' }, 'Type this sentence:'),
      h('p', { class: 'phrase' }, `“${JF.UNLOCK_PHRASE}”`),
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
      'Emergency exit'
    );

    // Type it, don't paste it.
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
            status.textContent = `Take a breath. ${left} seconds left.`;
            btn.textContent = `Waiting … ${left}`;
          } else {
            clearInterval(timer);
            stage = 'confirm';
            status.textContent = 'If you still want to:';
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

  /* ---------- Start screen ---------- */

  function startScreen(ctx) {
    const { settings, state } = ctx;
    const dailyRem = JF.dailyRemaining(state, settings);
    let selected = settings.defaultBudgetMin;

    const custom = h('input', {
      type: 'number',
      class: 'custom',
      min: 1,
      max: 720,
      placeholder: 'Custom',
      'aria-label': 'Custom minutes',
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
        `${m} min`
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

    const plan = h('input', { type: 'text', maxlength: 140, placeholder: 'e.g. Touch grass' });
    const err = h('p', { class: 'error' });
    const start = async () => {
      startBtn.disabled = true;
      const r = await JF.send('startSession', { budgetMin: selected, plan: plan.value, url: location.href });
      if (!r.ok) {
        err.textContent = r.error;
        startBtn.disabled = false;
      }
    };
    const startBtn = h('button', { class: 'btn primary', onclick: start }, 'Start session');
    for (const inp of [custom, plan]) JF.onEnter(inp, start);

    return h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('p', { class: 'eyebrow' }, 'YouTube on purpose'),
        h('h1', {}, 'How much time are you giving yourself?'),
        h(
          'p',
          { class: 'lead' },
          'The clock starts when you do. You will only see videos that fit into the time you have left. The longer you browse, the fewer there are.'
        ),
        h(
          'div',
          { class: 'section' },
          h('span', { class: 'label' }, 'Time budget'),
          h('div', { class: 'row' }, chips, custom),
          dailyRem != null && h('p', { class: 'note' }, `${JF.formatMin(dailyRem)} left today.`)
        ),
        h(
          'div',
          { class: 'section' },
          h('span', { class: 'label' }, 'What’s next after this? ', h('span', { class: 'opt' }, '(optional)')),
          plan
        ),
        err,
        startBtn,
        h('p', { class: 'note' }, `After the session, YouTube takes a ${JF.formatMin(settings.lockMin * 60)} break.`)
      )
    );
  }

  /* ---------- Daily limit reached ---------- */

  function dailyScreen(ctx) {
    return h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('h1', {}, 'That’s it for today.'),
        h(
          'p',
          { class: 'lead' },
          `You’ve reached your daily limit of ${JF.formatMin(ctx.settings.dailyLimitMin * 60)}. See you tomorrow.`
        ),
        emergencyExit('Unlock for today')
      )
    );
  }

  /* ---------- Wrap-up + lock ---------- */

  const REASON = {
    time: 'Your time is up.',
    manual: 'You ended the session.',
    daily: 'That’s it for today.',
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
        `Finish this video (${JF.formatClock(o.remainingSec)} left)`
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
      : h('p', { class: 'note', style: 'margin:0 0 28px' }, 'No videos watched this time.');

    const el = h(
      'div',
      { class: 'screen' },
      h(
        'div',
        { class: 'wrap' },
        h('h1', {}, 'Done for now.'),
        h('p', { class: 'lead' }, REASON[lock.reason] || ''),
        graceBox,
        sum.plan && h('div', { class: 'next' }, h('span', { class: 'k' }, 'Up next'), h('span', { class: 'v' }, sum.plan)),
        h('p', { class: 'stat' }, `Watched: ${JF.formatMin(sum.usedSec)} of ${JF.formatMin(sum.budgetSec)}`),
        list,
        h('p', { class: 'pause' }, `YouTube is on a break until ${JF.formatTimeOfDay(lock.until)} · `, countdown),
        emergencyExit('Unlock YouTube')
      )
    );

    let asked = false;
    el._update = () => {
      const left = (lock.until - Date.now()) / 1000;
      countdown.textContent = JF.formatClock(left);
      if (graceBox && Date.now() > lock.graceOffer.expires) graceBox.hidden = true;
      if (left <= 0 && !asked) {
        asked = true;
        JF.send('getState'); // the service worker lifts the lock
      }
    };
    return el;
  }

  /* ---------- Watch page: video doesn't fit (anymore) ---------- */

  function backToSelection(ctx) {
    const s = ctx.state.session;
    location.assign((s && s.lastBrowseUrl) || '/');
  }

  function nofitScreen(ctx, info, verdict) {
    const settings = ctx.settings;
    const live = info.live || verdict.reason === 'live';
    const leadEl = h('p', { class: 'lead' });
    const updateLead = () => {
      leadEl.textContent = live
        ? 'Live streams have no end, so they don’t fit into a session.'
        : `Doesn’t fit into your remaining time (${JF.formatMin(JF.remainingSec(ctx.state.session))} left).`;
    };
    const rate = settings.planningRate;
    const meta = info.durationSec
      ? `Length ${JF.formatClock(info.durationSec)}` +
      (rate !== 1 ? ` · ≈ ${JF.formatClock(JF.effective(info.durationSec, rate))} at ${JF.rateLabel(rate)}` : '') +
      ` · with buffer ${JF.formatClock(JF.neededSec(info.durationSec, settings))}`
      : '';

    const el = h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'card' },
        h('p', { class: 'eyebrow' }, 'Your session is running'),
        h('h2', {}, info.title || 'This video'),
        leadEl,
        meta && h('p', { class: 'note', style: 'margin:-8px 0 20px' }, meta),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn primary', onclick: () => backToSelection(ctx) }, 'Back to browsing'),
          h('button', { class: 'btn link', onclick: () => JF.send('endSession') }, 'End session')
        )
      )
    );
    el._update = updateLead;
    return el;
  }

  /* ---------- Grace period running, but the user is elsewhere ---------- */

  function graceScreen(ctx) {
    const g = ctx.state.session.grace;
    return h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'card' },
        h('p', { class: 'eyebrow' }, 'Last video'),
        h('h2', {}, 'Your time is up.'),
        h('p', { class: 'lead' }, 'Only your last video may still play to the end.'),
        h(
          'div',
          { class: 'actions' },
          g && h('button', { class: 'btn primary', onclick: () => location.assign(JF.watchUrl(g.videoId)) }, 'Back to the video'),
          h('button', { class: 'btn link', onclick: () => JF.send('endSession') }, 'End now')
        )
      )
    );
  }

  /* ---------- Mounting ---------- */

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
      case 'nofit': {
        const info = JF.dom.watchInfo() || { id: view.videoId };
        const v = view.verdict || {};
        return {
          key: `nofit:${info.id}:${info.durationSec}:${info.live}:${v.reason}:${info.title}`,
          make: () => nofitScreen(ctx, info, v),
        };
      }
      case 'grace':
        return { key: `grace:${state.session.grace && state.session.grace.videoId}`, make: () => graceScreen(ctx) };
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
