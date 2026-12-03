/*
 * Längenfilter für alle Listen (Startseite, Abos, Suche, Kanal, Seitenleiste):
 * Sichtbar bleibt nur, was inklusive Puffer in die Restzeit passt (JF.neededSec ≤ Restzeit).
 * Shorts, Live/Premieren, Videos ohne erkennbare Länge, Mixe und Werbung verschwinden immer.
 *
 * Zustände am Element (data-jf-state, Styles in content.css):
 *   'show' – passt
 *   'soon' – passt noch, fällt aber in < 60 s heraus (dezent ausgegraut)
 *   'hide' – passt nicht
 * Eine Kachel unter der Maus wird erst ausgeblendet, wenn die Maus sie verlässt.
 *
 * Ausgeblendet wird nur per Attribut + CSS, YouTubes DOM bleibt intakt.
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const SEL = JF.SEL;

  let itemSel = null;
  let shelfSel = null;
  let timer = null;
  let active = false;
  let lastCtx = null;
  const leaveWatch = new WeakSet();

  function selectors() {
    if (itemSel == null) {
      itemSel = JF.validSelector(SEL.items);
      shelfSel = JF.validSelector(SEL.shelves);
    }
  }

  function setState(el, value) {
    if (el.getAttribute('data-jf-state') !== value) el.setAttribute('data-jf-state', value);
  }

  function isHovered(el) {
    try {
      return el.matches(':hover');
    } catch (_) {
      return false;
    }
  }

  /** Sobald die Maus die Kachel verlässt, neu filtern (dann darf sie verschwinden). */
  function watchLeave(item) {
    if (leaveWatch.has(item)) return;
    leaveWatch.add(item);
    item.addEventListener('mouseleave', () => lastCtx && JF.filter.schedule(lastCtx, 0));
  }

  JF.filter = {
    hiddenCount: 0,
    visibleCount: 0,

    apply(ctx) {
      selectors();
      active = true;
      lastCtx = ctx;
      const s = ctx.state.session;
      const settings = ctx.settings;
      // In der Verlängerung ist die Zeit schon um → nichts passt mehr.
      const rest = ctx.state.phase === JF.PHASE.ACTIVE ? JF.remainingSec(s) : 0;
      let hidden = 0;
      let visible = 0;

      if (itemSel) {
        for (const item of document.querySelectorAll(itemSel)) {
          // Verschachtelte Kacheln (z. B. yt-lockup-view-model in ytd-rich-item-renderer) nur außen behandeln.
          const parent = item.parentElement && item.parentElement.closest(itemSel);
          if (parent) continue;
          const info = JF.dom.classify(item);
          let next = info.kind === 'video' ? JF.fitState(info.durationSec, rest, settings) : 'out';
          if (next === 'fit') next = 'show';
          if (next === 'out') {
            const prev = item.getAttribute('data-jf-state');
            // Kein Wegspringen unter der Maus: bis zum Verlassen nur ausgrauen.
            if (info.kind === 'video' && (prev === 'show' || prev === 'soon') && isHovered(item)) {
              next = 'soon';
              watchLeave(item);
            } else {
              next = 'hide';
            }
          }
          setState(item, next);
          if (next === 'hide') hidden++;
          else visible++;
        }
      }
      if (shelfSel) {
        for (const shelf of document.querySelectorAll(shelfSel)) setState(shelf, 'hide');
      }

      this.hiddenCount = hidden;
      this.visibleCount = visible;
    },

    /** Nach DOM-Änderungen gedrosselt neu filtern. */
    schedule(ctx, delay = 250) {
      lastCtx = ctx;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const st = lastCtx && lastCtx.state;
        if (st && (st.phase === JF.PHASE.ACTIVE || st.phase === JF.PHASE.GRACE) && st.session) {
          this.apply(lastCtx);
          if (JF.panel) JF.panel.tick(lastCtx);
        }
      }, delay);
    },

    clear() {
      if (!active) return;
      active = false;
      document.querySelectorAll('[data-jf-state]').forEach((el) => el.removeAttribute('data-jf-state'));
      this.hiddenCount = 0;
      this.visibleCount = 0;
    },
  };
})(globalThis);
