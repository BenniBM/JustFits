/*
 * Orchestration in the YouTube tab.
 * State comes from chrome.storage.local (written by the service worker).
 * Re-renders on state changes, SPA navigation (yt-navigate-finish, URL change)
 * and DOM changes (MutationObserver, throttled, filter only).
 * The tab computes remaining time, HUD and countdown locally from endsAt (1 s tick); the filter
 * also runs every 30 s. There is no per-second messaging.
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
      return r || { ok: false, error: 'No response from the extension.' };
    } catch (_) {
      return { ok: false, error: 'The extension was reloaded – please reload the page.' };
    }
  };

  /* ---------- Allowing the video on the watch page ---------- */

  // Result of the check on opening, only for the current video in this tab.
  // { videoId, status: 'checking' | 'allowed' | 'denied' | 'ended', reason? }
  let verdict = null;
  // Nudge the service worker only once per phase when time runs out / the warning is due.
  let timeUpAsked = false;
  let warnAsked = false;

  function verdictFor(vid) {
    return verdict && verdict.videoId === vid ? verdict : null;
  }

  async function checkVideo(vid, info) {
    verdict = { videoId: vid, status: 'checking' };
    const r = await JF.send('openVideo', { id: vid, title: info.title, durationSec: info.durationSec });
    if (!verdict || verdict.videoId !== vid) return; // navigated away in the meantime
    verdict = r.ok
      ? { videoId: vid, status: r.allowed ? 'allowed' : 'denied', reason: r.reason }
      : { videoId: vid, status: 'denied', reason: 'error' };
    JF.scheduleRender();
  }

  /**
   * After the video ends, the permission no longer applies. Don't check again until the
   * navigation to the browse page takes effect (otherwise the video would be allowed again).
   */
  JF.onVideoEnded = (vid) => {
    verdict = { videoId: vid, status: 'ended' };
    JF.scheduleRender();
  };

  /** Watch page during a session: allowed, denied or still being checked? */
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
      // Length still unknown → wait (durationchange/loadedmetadata trigger render() again).
      if (info && info.durationSec) checkVideo(vid, info);
    }
    return { hud: true, mode: 'block', videoId: vid };
  }

  /* ---------- What should happen on this page? ---------- */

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

    // Gentle heads-up shortly before the end – once, only in the visible tab.
    const warned = st.phase === P.ACTIVE && !!st.session.warned;
    if (warned && !ctx.prevWarned && document.visibilityState === 'visible') {
      const rem = JF.remainingSec(st.session);
      if (rem > 0) JF.panel.toast(`${JF.formatMin(rem)} left. Time to start wrapping up.`, 10000);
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

  /* ---------- Load & observe state ---------- */

  // Hide briefly until the state is loaded (prevents the home page from flashing). Failsafe after 1.5 s.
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
    JF.send('getState'); // lets the service worker clean up expired sessions/locks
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

  /* ---------- SPA navigation ---------- */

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
  // Fallback in case YouTube renames the events.
  setInterval(() => {
    if (location.href !== lastUrl) onNavigate();
  }, 400);

  /* ---------- DOM changes (new tiles, recycled tiles) ---------- */

  const sessionRunning = () => ctx.state && (ctx.state.phase === P.ACTIVE || ctx.state.phase === P.GRACE);

  const observer = new MutationObserver((records) => {
    if (!ctx.state) return;
    if (records.some((r) => r.attributeName === 'dark')) JF.ui.ensure(); // YouTube theme changed
    if (sessionRunning()) JF.filter.schedule(ctx);
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'dark'],
  });

  document.addEventListener('fullscreenchange', () => JF.ui.ensure());

  /* ---------- Tick ---------- */

  // Every second: HUD, panel, countdowns. Nudge the service worker when time runs out or the
  // warning is due (alarms can be slightly late).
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
      // If a video is playing, send its fresh remaining length (for the "finish this video" offer).
      JF.player.reportNow().then(() => JF.send('getState'));
    }
  }, 1000);

  // Re-filter every 30 s: long videos drop out one by one.
  setInterval(() => {
    if (sessionRunning()) JF.filter.schedule(ctx, 0);
  }, 30000);
})(globalThis);
