/*
 * Warteschlangen-Panel (Auswahlphase), Timer-HUD (Schauphase) und Toasts.
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const h = JF.h;
  const P = JF.PHASE;

  let collapsed = sessionStorage.getItem('jf-panel-collapsed') === '1';
  let hiddenEl = null;
  let hudEl = null;

  function setHiddenCount(n) {
    if (!hiddenEl) return;
    hiddenEl.textContent = n > 0 ? `${n} Videos ausgeblendet – zu lang, Shorts, Live oder ohne Länge.` : '';
    hiddenEl.hidden = n === 0;
  }

  async function letsGo(btn) {
    btn.disabled = true;
    const r = await JF.send('beginWatching');
    if (!r.ok) {
      btn.disabled = false;
      JF.panel.toast(r.error);
      return;
    }
    // Schon auf dem ersten Video? Dann einfach weiterspielen statt neu zu laden.
    if (JF.dom.currentVideoId() !== r.videoId) location.assign(r.url);
  }

  JF.panel = {
    render(ctx) {
      const layer = JF.ui.layer('panel');
      if (!ctx) {
        layer.replaceChildren();
        hiddenEl = null;
        return;
      }
      const s = ctx.state.session;
      const rate = ctx.settings.planningRate;
      const planned = JF.queueSum(s.queue, rate);
      const free = Math.max(0, s.budgetSec - planned);
      const pct = Math.min(100, (planned / s.budgetSec) * 100);

      const items = s.queue.map((q, i) =>
        h(
          'li',
          {},
          h('span', { class: 'n' }, i + 1),
          h('span', { class: 'title', title: q.title }, q.title),
          h('span', { class: 'dur' }, JF.formatClock(JF.effective(q.durationSec, rate))),
          h(
            'span',
            { class: 'tools' },
            h('button', { class: 'icon-btn', title: 'Nach oben', disabled: i === 0, onclick: () => JF.send('moveInQueue', { id: q.id, dir: -1 }) }, '▲'),
            h('button', { class: 'icon-btn', title: 'Nach unten', disabled: i === s.queue.length - 1, onclick: () => JF.send('moveInQueue', { id: q.id, dir: 1 }) }, '▼'),
            h('button', { class: 'icon-btn', title: 'Entfernen', onclick: () => JF.send('removeFromQueue', { id: q.id }) }, '✕')
          )
        )
      );

      const go = h('button', { class: 'btn primary', disabled: !s.queue.length, onclick: (e) => letsGo(e.currentTarget) }, 'Los geht’s');
      hiddenEl = h('div', { class: 'hint', hidden: true });

      const el = h(
        'section',
        { class: `panel${collapsed ? ' collapsed' : ''}`, 'aria-label': 'Deine Session' },
        h(
          'div',
          {
            class: 'panel-head',
            title: 'Ein-/ausklappen',
            onclick: () => {
              collapsed = !collapsed;
              sessionStorage.setItem('jf-panel-collapsed', collapsed ? '1' : '0');
              el.classList.toggle('collapsed', collapsed);
            },
          },
          h('h3', {}, 'Deine Session'),
          h('span', { class: 'free' }, `${JF.formatClock(free)} frei`)
        ),
        h(
          'div',
          { class: 'panel-body' },
          h(
            'div',
            { class: 'stats' },
            h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })),
            h(
              'div',
              { class: 'nums' },
              h('span', {}, `Verplant ${JF.formatClock(planned)}`),
              h('span', {}, `Budget ${JF.formatMin(s.budgetSec)}`)
            )
          ),
          s.queue.length
            ? h('ol', { class: 'queue' }, items)
            : h('p', { class: 'empty' }, 'Noch leer. Füg Videos mit „+ Zur Session“ hinzu.'),
          rate !== 1 && h('div', { class: 'hint' }, `Geplant mit ${JF.rateLabel(rate)} Geschwindigkeit.`),
          free < 60 && s.queue.length > 0 && h('div', { class: 'hint' }, 'Dein Budget ist verplant.'),
          hiddenEl,
          h(
            'div',
            { class: 'panel-foot' },
            h('button', { class: 'btn link', onclick: () => JF.send('cancelSession') }, 'Abbrechen'),
            go
          )
        )
      );
      layer.replaceChildren(el);
      setHiddenCount(JF.filter.hiddenCount);
    },

    setHiddenCount,

    hud(ctx) {
      const layer = JF.ui.layer('hud');
      if (!ctx) {
        layer.replaceChildren();
        hudEl = null;
        return;
      }
      const { state, settings } = ctx;
      const s = state.session;
      if (!hudEl || !hudEl.isConnected) {
        hudEl = h('div', { class: 'hud', role: 'timer' }, h('span', { class: 'main' }), h('span', { class: 'sub' }));
        layer.replaceChildren(hudEl);
      }
      const rem = Math.max(0, s.budgetSec - s.usedSec);
      let main;
      let sub;
      if (state.phase === P.GRACE) {
        main = 'Letztes Video';
        sub = 'danach Pause';
      } else {
        main = `Noch ${JF.formatClock(rem)}`;
        const vid = JF.dom.currentVideoId();
        const idx = s.queue.findIndex((q) => q.id === vid);
        sub = `Video ${idx + 1} von ${s.queue.length}`;
      }
      hudEl.querySelector('.main').textContent = main;
      hudEl.querySelector('.sub').textContent = `· ${sub}`;
      hudEl.classList.toggle('warn', state.phase === P.WATCHING && settings.warnMin > 0 && rem <= settings.warnMin * 60);
      hudEl.title = s.plan ? `Danach: ${s.plan}` : 'Restzeit deiner Session';
    },

    toast(text, ms = 7000) {
      const layer = JF.ui.layer('toast');
      const el = h('div', { class: 'toast', role: 'status' }, text);
      layer.replaceChildren(el);
      setTimeout(() => el.remove(), ms);
    },
  };
})(globalThis);
