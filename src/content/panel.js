/*
 * Slim session panel (bottom right, collapsible), timer HUD (bottom left) and toasts.
 * Both compute the remaining time locally from endsAt and tick every second (see main.js).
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
        h('p', {}, 'Nothing on this page fits into your remaining time.'),
        h('button', { class: 'btn secondary', onclick: (e) => endSession(e.currentTarget) }, 'Nothing fits anymore – end session')
      ),
    };
    const el = h(
      'section',
      { class: `panel${collapsed ? ' collapsed' : ''}`, 'aria-label': 'Your session' },
      h(
        'div',
        {
          class: 'panel-head',
          title: 'Expand/collapse',
          onclick: () => {
            collapsed = !collapsed;
            sessionStorage.setItem('jf-panel-collapsed', collapsed ? '1' : '0');
            el.classList.toggle('collapsed', collapsed);
          },
        },
        h('h3', {}, 'Your session'),
        refs.free
      ),
      h(
        'div',
        { class: 'panel-body' },
        h(
          'div',
          { class: 'stats' },
          h('p', { class: 'line' }, refs.remain, ` left · until ${JF.formatTimeOfDay(s.endsAt)}`),
          s.plan && h('p', { class: 'line muted' }, `Up next: ${s.plan}`)
        ),
        refs.hidden,
        refs.nothing,
        h(
          'div',
          { class: 'panel-foot' },
          h('button', { class: 'btn link', onclick: (e) => endSession(e.currentTarget) }, 'End session')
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

    /** Update remaining time and counters without rebuilding. */
    tick(ctx) {
      if (!panelEl || !panelEl.isConnected || !ctx || !ctx.state.session) return;
      const rem = JF.remainingSec(ctx.state.session);
      refs.free.textContent = JF.formatClock(rem);
      refs.remain.textContent = JF.formatClock(rem);
      const n = JF.filter.hiddenCount;
      refs.hidden.textContent = n === 1 ? '1 video hidden.' : `${n} videos hidden.`;
      refs.hidden.hidden = n === 0;
      // Nothing visible although there are videos, or nothing can possibly fit anymore.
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
        main = 'Last video';
        sub = 'then a break';
        warn = true;
      } else {
        const rem = JF.remainingSec(s);
        main = `${JF.formatClock(rem)} left`;
        sub = `until ${JF.formatTimeOfDay(s.endsAt)}`;
        warn = settings.warnMin > 0 && rem <= settings.warnMin * 60;
      }
      const mainEl = hudEl.querySelector('.main');
      const subEl = hudEl.querySelector('.sub');
      if (mainEl.textContent !== main) mainEl.textContent = main;
      if (subEl.textContent !== `· ${sub}`) subEl.textContent = `· ${sub}`;
      hudEl.classList.toggle('warn', warn);
      hudEl.title = s.plan ? `Up next: ${s.plan}` : 'Time left in your session';
    },

    toast(text, ms = 7000) {
      const layer = JF.ui.layer('toast');
      const el = h('div', { class: 'toast', role: 'status' }, text);
      layer.replaceChildren(el);
      setTimeout(() => el.remove(), ms);
    },
  };
})(globalThis);
