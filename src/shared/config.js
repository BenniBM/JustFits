/*
 * Gemeinsame Konstanten und Helfer.
 * Wird geladen von: Service Worker (importScripts), Content Script, Popup, Options.
 * Klassisches Script (keine Module), alles hängt an globalThis.JF.
 */
(function (g) {
  'use strict';
  const JF = (g.JF = g.JF || {});

  JF.DEFAULT_SETTINGS = Object.freeze({
    defaultBudgetMin: 30, // Vorauswahl auf dem Startbildschirm
    lockMin: 60, // Pause nach der Session
    warnMin: 2, // sanfter Hinweis vor Budgetende (0 = aus)
    graceMaxMin: 5, // „Video noch zu Ende schauen“ nur, wenn weniger als X Min. übrig
    dailyLimitMin: 0, // Tageslimit über alle Sessions (0 = aus)
    popupStart: true, // Sessions auch über das Popup starten
    planningRate: 1, // übliche Wiedergabegeschwindigkeit für den Filter
    bufferPct: 15, // Puffer pro Video in Prozent der (effektiven) Länge
    bufferMinSec: 60, // Mindestpuffer pro Video in Sekunden
  });

  JF.BUDGET_CHOICES = [15, 30, 45, 60];
  JF.RATE_CHOICES = [1, 1.25, 1.5, 1.75, 2];
  JF.UNLOCK_PHRASE = 'Ich will jetzt wirklich weiter YouTube schauen';
  JF.UNLOCK_WAIT_SEC = 30;
  JF.GRACE_OFFER_MS = 10 * 60 * 1000; // so lange gilt das Angebot „zu Ende schauen“
  JF.SOON_GONE_SEC = 60; // Kacheln, die in weniger als X s herausfallen, werden ausgegraut
  JF.LAST_VIDEO_FRESH_MS = 20000; // so alt darf die letzte Fortschrittsmeldung bei Zeitende sein

  JF.PHASE = Object.freeze({
    IDLE: 'idle', // keine Session → Startbildschirm
    ACTIVE: 'active', // Session läuft bis endsAt (echte Uhrzeit)
    GRACE: 'grace', // Zeit um, das letzte Video darf zu Ende laufen
    LOCKED: 'locked', // Abschluss + Sperre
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

  /** "12:03" / "1:02:03" → Sekunden, sonst null. */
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

  /** ISO-8601-Dauer "PT1H2M3S" → Sekunden. */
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
    if (sec > 0 && sec < 60) return '< 1 Min.';
    const total = Math.round(sec / 60);
    if (total < 60) return `${total} Min.`;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
  };

  JF.formatTimeOfDay = (ts) =>
    new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  JF.rateLabel = (r) => `${String(r).replace('.', ',')}×`;

  /** Echte Zeit, die ein Video bei der geplanten Geschwindigkeit kostet. */
  JF.effective = (durationSec, rate) => durationSec / (rate > 0 ? rate : 1);

  /**
   * Echte Zeit inklusive Puffer, die ein Video in der Restzeit braucht:
   *   effektiv = dauer / rate,  puffer = max(effektiv × bufferPct / 100, bufferMinSec)
   */
  JF.neededSec = (durationSec, settings) => {
    const set = JF.withDefaults(settings);
    const eff = JF.effective(Number(durationSec) || 0, Number(set.planningRate) || 1);
    const buffer = Math.max((eff * (Number(set.bufferPct) || 0)) / 100, Number(set.bufferMinSec) || 0);
    return eff + buffer;
  };

  /** Restzeit der Session in Sekunden (echte Uhrzeit bis endsAt), nie negativ. */
  JF.remainingSec = (session, now = Date.now()) =>
    session && session.endsAt ? Math.max(0, (session.endsAt - now) / 1000) : 0;

  /** 'fit' | 'soon' (fällt in < SOON_GONE_SEC heraus) | 'out' */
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

  /** Restliches Tagesbudget in Sekunden, oder null wenn kein Limit aktiv. */
  JF.dailyRemaining = (st, set) => {
    if (!(set.dailyLimitMin > 0) || st.dailyOverride === JF.todayKey()) return null;
    const used = st.daily && st.daily.date === JF.todayKey() ? st.daily.usedSec : 0;
    return Math.max(0, set.dailyLimitMin * 60 - used);
  };

  JF.watchUrl = (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

  /** Auswahlseite, zu der nach einem Video zurückgekehrt wird (nur relative YouTube-Pfade). */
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
