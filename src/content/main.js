/*
 * Orchestrierung im YouTube-Tab.
 * Zustand kommt aus chrome.storage.local (geschrieben vom Service Worker).
 * Neu gerendert wird bei Zustandsänderung, SPA-Navigation (yt-navigate-finish, URL-Wechsel)
 * und – nur in der Auswahlphase – bei DOM-Änderungen (MutationObserver, gedrosselt).
 */
(function (g) {
  'use strict';
  if (window.top !== window.self) return;
  const JF = g.JF;
  const P = JF.PHASE;

  const ctx = { state: null, settings: JF.withDefaults(), prevWarned: false };
  JF.ctx = ctx;

  /* ---------- Messaging ---------- */

  JF.send = async (type, data = {}) => {
    try {
      const r = await chrome.runtime.sendMessage({ type, ...data });
      return r || { ok: false, error: 'Keine Antwort von der Erweiterung.' };
    } catch (_) {
      return { ok: false, error: 'Die Erweiterung wurde neu geladen – bitte die Seite neu laden.' };
    }
  };

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'yield') JF.player.yieldPlayback();
  });

  /* ---------- Suche in der Schauphase sperren (Selektoren aus selectors.js) ---------- */

  const style = document.createElement('style');
  style.textContent = `
html:is([data-jf-phase="watching"], [data-jf-phase="grace"]) :is(${JF.SEL.searchBox.join(', ')}) {
  display: none !important;
}`;
  (document.head || document.documentElement).appendChild(style);

  /* ---------- Was soll auf dieser Seite passieren? ---------- */

  function computeView() {
    const st = ctx.state;
    const vid = JF.dom.currentVideoId();
    const s = st.session;
    switch (st.phase) {
      case P.SELECTING:
        return { screen: vid ? 'select' : null, panel: true, filter: true, mode: 'block', videoId: vid };
      case P.WATCHING: {
        const inQueue = !!vid && s.queue.some((q) => q.id === vid);
        return inQueue
          ? { hud: true, mode: 'count', videoId: vid }
          : { screen: 'guard', mode: 'block', videoId: vid };
      }
      case P.GRACE: {
        const ok = !!vid && s.grace && s.grace.videoId === vid;
        return ok ? { hud: true, mode: 'count', videoId: vid } : { screen: 'guard', mode: 'block', videoId: vid };
      }
      case P.LOCKED:
        return { screen: 'lock', mode: 'block', videoId: vid };
      case P.IDLE:
      default:
        return { screen: 'start', mode: 'block', videoId: vid };
    }
  }

  let lastSetCurrent = null;

  function render() {
    if (!ctx.state) return;
    const st = ctx.state;
    const view = computeView();

    document.documentElement.setAttribute('data-jf-phase', st.phase);
    JF.ui.ensure();
    JF.player.setMode(view.mode, view.videoId);
    JF.screens.show(view, ctx);

    if (view.filter) JF.filter.apply(ctx);
    else JF.filter.clear();
    JF.panel.render(view.panel ? ctx : null);
    JF.panel.hud(view.hud ? ctx : null);

    // Warteschlange: aktuelles Video merken, wenn man ein anderes aus der Queue öffnet.
    if (st.phase === P.WATCHING && view.mode === 'count') {
      const cur = st.session.queue[st.session.currentIndex];
      if (cur && cur.id !== view.videoId && lastSetCurrent !== view.videoId) {
        lastSetCurrent = view.videoId;
        JF.send('setCurrent', { videoId: view.videoId });
      }
    }

    // Sanfter Hinweis kurz vor Budgetende (nur im Tab, der gerade läuft).
    const warned = st.phase === P.WATCHING && !!st.session.warned;
    if (warned && !ctx.prevWarned && view.hud) {
      const rem = Math.max(0, st.session.budgetSec - st.session.usedSec);
      JF.panel.toast(`Noch ${JF.formatMin(rem)}. Zeit, langsam zum Ende zu kommen.`, 10000);
    }
    ctx.prevWarned = warned;
  }

  let renderTimer = null;
  JF.scheduleRender = () => {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    }, 30);
  };

  /* ---------- Zustand laden & beobachten ---------- */

  // Kurz verbergen, bis der Zustand da ist (verhindert Aufblitzen der Startseite). Failsafe nach 1,5 s.
  document.documentElement.setAttribute('data-jf-pending', '');
  const unhide = () => document.documentElement.removeAttribute('data-jf-pending');
  setTimeout(unhide, 1500);

  chrome.storage.local.get(['state', 'settings']).then(({ state, settings }) => {
    ctx.state = state && state.phase ? state : JF.initialState();
    ctx.settings = JF.withDefaults(settings);
    ctx.prevWarned = ctx.state.phase === P.WATCHING && !!(ctx.state.session && ctx.state.session.warned);
    render();
    unhide();
    JF.send('getState'); // lässt den Service Worker abgelaufene Sperren etc. aufräumen
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.state) ctx.state = changes.state.newValue || JF.initialState();
    if (changes.settings) ctx.settings = JF.withDefaults(changes.settings.newValue);
    if (changes.state || changes.settings) JF.scheduleRender();
  });

  /* ---------- SPA-Navigation ---------- */

  let lastUrl = location.href;
  const onNavigate = () => {
    lastUrl = location.href;
    JF.scheduleRender();
  };
  document.addEventListener('yt-navigate-finish', onNavigate);
  document.addEventListener('yt-page-data-updated', onNavigate);
  window.addEventListener('popstate', onNavigate);
  // Fallback, falls YouTube die Events umbenennt.
  setInterval(() => {
    if (location.href !== lastUrl) onNavigate();
  }, 400);

  /* ---------- DOM-Änderungen (neue Kacheln, recycelte Kacheln) ---------- */

  const observer = new MutationObserver((records) => {
    if (!ctx.state) return;
    if (records.some((r) => r.attributeName === 'dark')) JF.ui.ensure(); // YouTube-Theme gewechselt
    if (ctx.state.phase === P.SELECTING) JF.filter.schedule(ctx);
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'dark'],
  });

  document.addEventListener('fullscreenchange', () => JF.ui.ensure());

  // Countdowns (Sperre) jede Sekunde aktualisieren.
  setInterval(() => JF.screens.tick(), 1000);
})(globalThis);
