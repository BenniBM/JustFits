/*
 * Schlankes Session-Panel (unten rechts, einklappbar), Timer-HUD (unten links) und Toasts.
 * Beide rechnen die Restzeit lokal aus endsAt und ticken jede Sekunde (siehe main.js).
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const h = JF.h;
  const P = JF.PHASE;

  let collapsed = sessionStorage.getItem('jf-panel-collapsed') === '1';
  let panelEl = null;
  let panelKey = null;
  let hudEl = null;
  let refs = {};

  function endSession(btn) {
    btn.disabled = true;
    JF.send('endSession').then((r) => {
      if (!r.ok) {
        btn.disabled = false;
        JF.panel.toast(r.error);
      }
    });
  }

  function buildPanel(ctx) {
    const s = ctx.state.session;
    refs = {
      free: h('span', { class: 'free mono' }),
      remain: h('strong', { class: 'mono' }),
      hidden: h('p', { class: 'hint', hidden: true }),
      nothing: h(
        'div',
        { class: 'nothing', hidden: true },
        h('p', {}, 'Auf dieser Seite passt gerade nichts mehr in deine Restzeit.'),
        h('button', { class: 'btn secondary', onclick: (e) => endSession(e.currentTarget) }, 'Nichts passt mehr – Session beenden')
      ),
    };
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
        refs.free
      ),
      h(
        'div',
        { class: 'panel-body' },
        h(
          'div',
          { class: 'stats' },
          h('p', { class: 'line' }, 'Noch ', refs.remain, ` · bis ${JF.formatTimeOfDay(s.endsAt)} Uhr`),
          s.plan && h('p', { class: 'line muted' }, `Danach: ${s.plan}`)
        ),
        refs.hidden,
        refs.nothing,
        h(
          'div',
          { class: 'panel-foot' },
          h('button', { class: 'btn link', onclick: (e) => endSession(e.currentTarget) }, 'Session beenden')
        )
      )
    );
    return el;
  }

  JF.panel = {
    render(ctx) {
      const layer = JF.ui.layer('panel');
      if (!ctx) {
        layer.replaceChildren();
        panelEl = null;
        panelKey = null;
        return;
      }
      const s = ctx.state.session;
      const key = `${s.id}:${s.endsAt}:${s.plan}`;
      if (!panelEl || !panelEl.isConnected || key !== panelKey) {
        panelEl = buildPanel(ctx);
        panelKey = key;
        layer.replaceChildren(panelEl);
      }
      this.tick(ctx);
    },

    /** Restzeit und Zähler aktualisieren, ohne neu zu bauen. */
    tick(ctx) {
      if (!panelEl || !panelEl.isConnected || !ctx || !ctx.state.session) return;
      const rem = JF.remainingSec(ctx.state.session);
      refs.free.textContent = JF.formatClock(rem);
      refs.remain.textContent = JF.formatClock(rem);
      const n = JF.filter.hiddenCount;
      refs.hidden.textContent = n === 1 ? '1 Video ausgeblendet.' : `${n} Videos ausgeblendet.`;
      refs.hidden.hidden = n === 0;
      // Nichts sichtbar, obwohl Videos da sind – oder es kann rechnerisch gar nichts mehr passen.
      const minNeeded = JF.neededSec(1, ctx.settings);
      const nothing = (JF.filter.visibleCount === 0 && n > 0) || rem < minNeeded;
      refs.nothing.hidden = !nothing;
    },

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
      let main;
      let sub;
      let warn = false;
      if (state.phase === P.GRACE) {
        main = 'Letztes Video';
        sub = 'danach Pause';
        warn = true;
      } else {
        const rem = JF.remainingSec(s);
        main = `Noch ${JF.formatClock(rem)}`;
        sub = `bis ${JF.formatTimeOfDay(s.endsAt)}`;
        warn = settings.warnMin > 0 && rem <= settings.warnMin * 60;
      }
      const mainEl = hudEl.querySelector('.main');
      const subEl = hudEl.querySelector('.sub');
      if (mainEl.textContent !== main) mainEl.textContent = main;
      if (subEl.textContent !== `· ${sub}`) subEl.textContent = `· ${sub}`;
      hudEl.classList.toggle('warn', warn);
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
