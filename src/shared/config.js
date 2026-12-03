/*
 * Shared constants and helpers.
 * Loaded by: service worker (importScripts), content script, popup, options.
 * Classic script (no modules), everything hangs off globalThis.JF.
 */
(function (g) {
  'use strict';
  const JF = (g.JF = g.JF || {});

  JF.DEFAULT_SETTINGS = Object.freeze({
    defaultBudgetMin: 30, // preselected on the start screen
    lockMin: 60, // break after the session
    warnMin: 2, // gentle heads-up before the budget ends (0 = off)
    graceMaxMin: 5, // "Finish this video" only if less than X min are left
    dailyLimitMin: 0, // daily limit across all sessions (0 = off)
    popupStart: true, // allow starting sessions from the popup
    planningRate: 1, // usual playback speed, used by the filter
    bufferPct: 15, // buffer per video as a percentage of its (effective) length
    bufferMinSec: 60, // minimum buffer per video in seconds
  });

  JF.BUDGET_CHOICES = [15, 30, 45, 60];
  JF.RATE_CHOICES = [1, 1.25, 1.5, 1.75, 2];
  JF.UNLOCK_PHRASE = 'I really want to keep watching YouTube now';
  JF.UNLOCK_WAIT_SEC = 30;
  JF.GRACE_OFFER_MS = 10 * 60 * 1000; // how long the "finish this video" offer stays valid
  JF.SOON_GONE_SEC = 60; // tiles that drop out in less than X s are greyed out
  JF.LAST_VIDEO_FRESH_MS = 20000; // max age of the last progress report when time runs out

  JF.PHASE = Object.freeze({
    IDLE: 'idle', // no session → start screen
    ACTIVE: 'active', // session runs until endsAt (wall-clock time)
    GRACE: 'grace', // time is up, the last video may finish
    LOCKED: 'locked', // wrap-up + lock
  });

  JF.todayKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  JF.initialState = () => ({
    phase: JF.PHASE.IDLE,
    session: null,
    lock: null,
    daily: { date: JF.todayKey(), usedSec: 0 },
    dailyOverride: null,
    unlockRequestedAt: null,
  });

  JF.withDefaults = (s) => ({ ...JF.DEFAULT_SETTINGS, ...(s || {}) });

  /** "12:03" / "1:02:03" → seconds, otherwise null. */
  const DUR_RE = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/;
  JF.parseDuration = (text) => {
    if (text == null) return null;
    const token = String(text).replace(/\s+/g, ' ').trim().split(' ')[0];
    const m = DUR_RE.exec(token);
    if (!m) return null;
    const h = m[1] ? Number(m[1]) : 0;
    const min = Number(m[2]);
    const s = Number(m[3]);
    if (s > 59 || (m[1] && min > 59)) return null;
    const total = h * 3600 + min * 60 + s;
    return total > 0 ? total : null;
  };

  /** ISO 8601 duration "PT1H2M3S" → seconds. */
  JF.parseIsoDuration = (text) => {
    const m = /^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(text || '').trim());
    if (!m) return null;
    const total = (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
    return total > 0 ? total : null;
  };

  const pad = (n) => String(n).padStart(2, '0');
  JF.formatClock = (sec) => {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  };

  JF.formatMin = (sec) => {
    sec = Math.max(0, Number(sec) || 0);
    if (sec > 0 && sec < 60) return '< 1 min';
    const total = Math.round(sec / 60);
    if (total < 60) return `${total} min`;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  };

  JF.formatTimeOfDay = (ts) =>
    new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  JF.rateLabel = (r) => `${r}×`;

  /** Real time a video takes at the planned playback speed. */
  JF.effective = (durationSec, rate) => durationSec / (rate > 0 ? rate : 1);

  /**
   * Real time including buffer that a video needs from the remaining time:
   *   effective = duration / rate,  buffer = max(effective × bufferPct / 100, bufferMinSec)
   */
  JF.neededSec = (durationSec, settings) => {
    const set = JF.withDefaults(settings);
    const eff = JF.effective(Number(durationSec) || 0, Number(set.planningRate) || 1);
    const buffer = Math.max((eff * (Number(set.bufferPct) || 0)) / 100, Number(set.bufferMinSec) || 0);
    return eff + buffer;
  };

  /** Remaining session time in seconds (wall clock until endsAt), never negative. */
  JF.remainingSec = (session, now = Date.now()) =>
    session && session.endsAt ? Math.max(0, (session.endsAt - now) / 1000) : 0;

  /** 'fit' | 'soon' (drops out in < SOON_GONE_SEC) | 'out' */
  JF.fitState = (durationSec, remainingSec, settings) => {
    const need = JF.neededSec(durationSec, settings);
    if (!(durationSec > 0) || need > remainingSec) return 'out';
    return remainingSec < need + JF.SOON_GONE_SEC ? 'soon' : 'fit';
  };

  JF.normalizePhrase = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[’'`´]/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/[\s.!?,;:]+$/, '')
      .trim();

  /** Remaining daily budget in seconds, or null if no limit is active. */
  JF.dailyRemaining = (st, set) => {
    if (!(set.dailyLimitMin > 0) || st.dailyOverride === JF.todayKey()) return null;
    const used = st.daily && st.daily.date === JF.todayKey() ? st.daily.usedSec : 0;
    return Math.max(0, set.dailyLimitMin * 60 - used);
  };

  JF.watchUrl = (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

  /** Browse page to return to after a video (relative YouTube paths only). */
  JF.browseUrl = (href) => {
    try {
      const u = new URL(href, 'https://www.youtube.com');
      if (u.origin !== 'https://www.youtube.com') return null;
      if (u.pathname === '/watch' || u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/live/')) return null;
      return (u.pathname + u.search).slice(0, 500);
    } catch (_) {
      return null;
    }
  };
})(globalThis);
