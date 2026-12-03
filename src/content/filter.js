/*
 * Length filter for all lists (home, subscriptions, search, channel, sidebar):
 * only what fits into the remaining time including buffer stays visible (JF.neededSec ≤ remaining).
 * Shorts, live streams/premieres, videos without a detectable length, mixes and ads always disappear.
 *
 * States on the element (data-jf-state, styles in content.css):
 *   'show' – fits
 *   'soon' – still fits, but drops out in < 60 s (subtly greyed out)
 *   'hide' – doesn't fit
 * A tile under the mouse is only hidden once the mouse leaves it.
 *
 * Hiding happens only via attribute + CSS; YouTube's DOM stays intact.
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

  /** Re-filter as soon as the mouse leaves the tile (then it may disappear). */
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
      // During the grace period time is already up → nothing fits anymore.
      const rest = ctx.state.phase === JF.PHASE.ACTIVE ? JF.remainingSec(s) : 0;
      let hidden = 0;
      let visible = 0;

      if (itemSel) {
        for (const item of document.querySelectorAll(itemSel)) {
          // Nested tiles (e.g. yt-lockup-view-model inside ytd-rich-item-renderer): only handle the outer one.
          const parent = item.parentElement && item.parentElement.closest(itemSel);
          if (parent) continue;
          const info = JF.dom.classify(item);
          let next = info.kind === 'video' ? JF.fitState(info.durationSec, rest, settings) : 'out';
          if (next === 'fit') next = 'show';
          if (next === 'out') {
            const prev = item.getAttribute('data-jf-state');
            // Nothing jumps away under the mouse: only grey it out until the mouse leaves.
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

    /** Re-filter (throttled) after DOM changes. */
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
