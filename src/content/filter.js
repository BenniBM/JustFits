/*
 * Längenfilter für die Auswahlphase:
 * Sichtbar bleiben nur Videos, deren (geplante) Länge in die Restzeit passt,
 * plus Videos, die schon in der Warteschlange sind. Shorts, Live und Videos ohne
 * erkennbare Länge verschwinden. Jede sichtbare Kachel bekommt „+ Zur Session“.
 *
 * Ausgeblendet wird nur per Attribut + CSS (content.css), YouTubes DOM bleibt intakt.
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const SEL = JF.SEL;

  let itemSel = null;
  let shelfSel = null;
  let timer = null;
  let active = false;

  function selectors() {
    if (itemSel == null) {
      itemSel = JF.validSelector(SEL.items);
      shelfSel = JF.validSelector(SEL.shelves);
    }
  }

  async function onButtonClick(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const btn = e.currentTarget;
    const { id, title, dur } = btn.dataset;
    const queued = btn.classList.contains('is-queued');
    btn.disabled = true;
    const r = queued
      ? await JF.send('removeFromQueue', { id })
      : await JF.send('addToQueue', { item: { id, title, durationSec: Number(dur) } });
    btn.disabled = false;
    if (!r.ok) JF.panel.toast(r.error);
  }

  function ensureButton(item, info, queued) {
    let btn = null;
    for (const child of item.children) if (child.classList.contains('jf-add-btn')) btn = child;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jf-add-btn';
      btn.addEventListener('click', onButtonClick, true);
      // Klicks sollen nicht bis zu YouTubes Kachel-Handlern durchsickern.
      for (const t of ['mousedown', 'pointerdown', 'touchstart']) btn.addEventListener(t, (e) => e.stopPropagation());
      item.setAttribute('data-jf-host', '');
      item.prepend(btn);
    }
    if (btn.dataset.id !== info.id) btn.dataset.id = info.id;
    btn.dataset.title = info.title || '';
    btn.dataset.dur = String(info.durationSec);
    const label = queued ? '✓ In der Session' : '+ Zur Session';
    if (btn.textContent !== label) btn.textContent = label;
    btn.classList.toggle('is-queued', queued);
  }

  function removeButton(item) {
    for (const child of [...item.children]) if (child.classList.contains('jf-add-btn')) child.remove();
  }

  function setState(el, value) {
    if (el.getAttribute('data-jf-state') !== value) el.setAttribute('data-jf-state', value);
  }

  JF.filter = {
    hiddenCount: 0,

    apply(ctx) {
      selectors();
      active = true;
      const s = ctx.state.session;
      const rate = ctx.settings.planningRate;
      const rest = s.budgetSec - JF.queueSum(s.queue, rate);
      const queued = new Set(s.queue.map((q) => q.id));
      let hidden = 0;

      if (itemSel) {
        for (const item of document.querySelectorAll(itemSel)) {
          // Verschachtelte Kacheln (z. B. yt-lockup-view-model in ytd-rich-item-renderer) nur außen behandeln.
          const parent = item.parentElement && item.parentElement.closest(itemSel);
          if (parent) continue;
          const info = JF.dom.classify(item);
          const show =
            info.kind === 'video' && (queued.has(info.id) || JF.effective(info.durationSec, rate) <= rest + 0.5);
          setState(item, show ? 'show' : 'hide');
          if (show) ensureButton(item, info, queued.has(info.id));
          else {
            removeButton(item);
            hidden++;
          }
        }
      }
      if (shelfSel) {
        for (const shelf of document.querySelectorAll(shelfSel)) setState(shelf, 'hide');
      }

      this.hiddenCount = hidden;
      JF.panel.setHiddenCount(hidden);
    },

    /** Nach DOM-Änderungen gedrosselt neu filtern. */
    schedule(ctx) {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (ctx.state && ctx.state.phase === JF.PHASE.SELECTING) this.apply(ctx);
      }, 250);
    },

    clear() {
      if (!active) return;
      active = false;
      document.querySelectorAll('[data-jf-state]').forEach((el) => el.removeAttribute('data-jf-state'));
      document.querySelectorAll('[data-jf-host]').forEach((el) => el.removeAttribute('data-jf-host'));
      document.querySelectorAll('.jf-add-btn').forEach((b) => b.remove());
      this.hiddenCount = 0;
    },
  };
})(globalThis);
