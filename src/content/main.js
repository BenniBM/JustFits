/*
 * Orchestrierung im YouTube-Tab.
 * Zustand kommt aus chrome.storage.local (geschrieben vom Service Worker).
 * Neu gerendert wird bei Zustandsänderung, SPA-Navigation (yt-navigate-finish, URL-Wechsel)
 * und bei DOM-Änderungen (MutationObserver, gedrosselt, nur für den Filter).
 * Restzeit, HUD und Countdown rechnet der Tab lokal aus endsAt (1-s-Takt), der Filter läuft
 * zusätzlich alle 30 s – es gibt keinen Nachrichtenverkehr pro Sekunde.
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

  /* ---------- Freigabe des Videos auf der Watch-Seite ---------- */

  // Ergebnis der Prüfung beim Öffnen, nur für das aktuelle Video dieses Tabs.
  // { videoId, status: 'checking' | 'allowed' | 'denied' | 'ended', reason? }
  let verdict = null;
  // Service Worker bei Zeitende / Vorwarnung nur einmal pro Phase anstoßen.
  let timeUpAsked = false;
  let warnAsked = false;

  function verdictFor(vid) {
    return verdict && verdict.videoId === vid ? verdict : null;
  }

  async function checkVideo(vid, info) {
    verdict = { videoId: vid, status: 'checking' };
    const r = await JF.send('openVideo', { id: vid, title: info.title, durationSec: info.durationSec });
    if (!verdict || verdict.videoId !== vid) return; // inzwischen weiternavigiert
    verdict = r.ok
      ? { videoId: vid, status: r.allowed ? 'allowed' : 'denied', reason: r.reason }
      : { videoId: vid, status: 'denied', reason: 'error' };
    JF.scheduleRender();
  }

  /**
   * Nach dem Videoende gilt die Freigabe nicht mehr. Bis die Navigation zur Auswahlseite greift,
   * nicht erneut prüfen (sonst würde das Video sofort wieder freigegeben).
   */
  JF.onVideoEnded = (vid) => {
    verdict = { videoId: vid, status: 'ended' };
    JF.scheduleRender();
  };

  /** Watch-Seite in einer laufenden Session: freigegeben, abgelehnt oder noch in Prüfung? */
  function watchView(st, vid) {
    const s = st.session;
    if (s.currentVideo && s.currentVideo.id === vid) return { hud: true, mode: 'watch', videoId: vid };
    const v = verdictFor(vid);
    if (v && v.status === 'allowed') return { hud: true, mode: 'watch', videoId: vid };
    if (v && v.status === 'ended') return { hud: true, mode: 'block', videoId: vid };
    if (v && v.status === 'denied') return { screen: 'nofit', verdict: v, hud: true, mode: 'block', videoId: vid };
    if (!v) {
      const info = JF.dom.watchInfo();
      if (info && info.live) {
        verdict = { videoId: vid, status: 'denied', reason: 'live' };
        return { screen: 'nofit', verdict, hud: true, mode: 'block', videoId: vid };
      }
      // Länge noch unbekannt → warten (durationchange/loadedmetadata lösen erneut render() aus).
      if (info && info.durationSec) checkVideo(vid, info);
    }
    return { hud: true, mode: 'block', videoId: vid };
  }

  /* ---------- Was soll auf dieser Seite passieren? ---------- */

  function computeView() {
    const st = ctx.state;
    const vid = JF.dom.currentVideoId();
    if (verdict && verdict.videoId !== vid) verdict = null;
    switch (st.phase) {
      case P.ACTIVE:
        if (vid) return { ...watchView(st, vid), filter: true };
        return { panel: true, hud: true, filter: true, mode: 'block', videoId: null };
      case P.GRACE: {
        const ok = !!vid && st.session.grace && st.session.grace.videoId === vid;
        return ok
          ? { hud: true, filter: true, mode: 'watch', videoId: vid }
          : { screen: 'grace', hud: true, filter: true, mode: 'block', videoId: vid };
      }
      case P.LOCKED:
        return { screen: 'lock', mode: 'block', videoId: vid };
      case P.IDLE:
      default:
        return { screen: 'start', mode: 'block', videoId: vid };
    }
  }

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

    // Sanfter Hinweis kurz vor Ende – einmalig, nur im sichtbaren Tab.
    const warned = st.phase === P.ACTIVE && !!st.session.warned;
    if (warned && !ctx.prevWarned && document.visibilityState === 'visible') {
      const rem = JF.remainingSec(st.session);
      if (rem > 0) JF.panel.toast(`Noch ${JF.formatMin(rem)}. Zeit, langsam zum Ende zu kommen.`, 10000);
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

  const validState = (s) => (s && Object.values(P).includes(s.phase) ? s : JF.initialState());

  chrome.storage.local.get(['state', 'settings']).then(({ state, settings }) => {
    ctx.state = validState(state);
    ctx.settings = JF.withDefaults(settings);
    ctx.prevWarned = ctx.state.phase === P.ACTIVE && !!(ctx.state.session && ctx.state.session.warned);
    render();
    unhide();
    JF.send('getState'); // lässt den Service Worker abgelaufene Sessions/Sperren aufräumen
    reportBrowseUrl();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.state) {
      const prev = ctx.state;
      ctx.state = validState(changes.state.newValue);
      if (!prev || prev.phase !== ctx.state.phase) {
        verdict = null;
        timeUpAsked = false;
        warnAsked = false;
      }
    }
    if (changes.settings) ctx.settings = JF.withDefaults(changes.settings.newValue);
    if (changes.state || changes.settings) JF.scheduleRender();
  });

  /* ---------- SPA-Navigation ---------- */

  let lastReportedBrowseUrl = null;
  function reportBrowseUrl() {
    const st = ctx.state;
    if (!st || st.phase !== P.ACTIVE || !st.session) return;
    const url = JF.browseUrl(location.href);
    if (!url || url === st.session.lastBrowseUrl || url === lastReportedBrowseUrl) return;
    lastReportedBrowseUrl = url;
    JF.send('setBrowseUrl', { url });
  }

  let lastUrl = location.href;
  const onNavigate = () => {
    lastUrl = location.href;
    JF.scheduleRender();
    reportBrowseUrl();
  };
  document.addEventListener('yt-navigate-finish', onNavigate);
  document.addEventListener('yt-page-data-updated', onNavigate);
  window.addEventListener('popstate', onNavigate);
  // Fallback, falls YouTube die Events umbenennt.
  setInterval(() => {
    if (location.href !== lastUrl) onNavigate();
  }, 400);

  /* ---------- DOM-Änderungen (neue Kacheln, recycelte Kacheln) ---------- */

  const sessionRunning = () => ctx.state && (ctx.state.phase === P.ACTIVE || ctx.state.phase === P.GRACE);

  const observer = new MutationObserver((records) => {
    if (!ctx.state) return;
    if (records.some((r) => r.attributeName === 'dark')) JF.ui.ensure(); // YouTube-Theme gewechselt
    if (sessionRunning()) JF.filter.schedule(ctx);
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'dark'],
  });

  document.addEventListener('fullscreenchange', () => JF.ui.ensure());

  /* ---------- Takt ---------- */

  // Jede Sekunde: HUD, Panel, Countdowns. Bei Zeitende/Vorwarnung den Service Worker anstoßen
  // (Alarme können sich etwas verspäten).
  setInterval(() => {
    JF.screens.tick();
    if (!sessionRunning() || !ctx.state.session) return;
    JF.panel.hud(JF.ui.layer('hud').firstChild ? ctx : null);
    JF.panel.tick(ctx);
    const st = ctx.state;
    if (st.phase !== P.ACTIVE) return;
    const rem = JF.remainingSec(st.session);
    const s = ctx.settings;
    if (!st.session.warned && s.warnMin > 0 && rem <= s.warnMin * 60 && !warnAsked) {
      warnAsked = true;
      JF.send('getState');
    }
    if (rem <= 0 && !timeUpAsked) {
      timeUpAsked = true;
      // Läuft gerade ein Video, die frische Restlänge mitschicken (für das Angebot „zu Ende schauen“).
      JF.player.reportNow().then(() => JF.send('getState'));
    }
  }, 1000);

  // Alle 30 s neu filtern: lange Videos fallen nach und nach weg.
  setInterval(() => {
    if (sessionRunning()) JF.filter.schedule(ctx, 0);
  }, 30000);
})(globalThis);
