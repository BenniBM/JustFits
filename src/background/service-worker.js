/*
 * Service Worker = einzige Stelle, die den Zustand verändert.
 * Content Scripts / Popup schicken Nachrichten, alle Änderungen laufen nacheinander
 * (Promise-Kette) und werden in chrome.storage.local gespeichert. Die UIs rendern
 * aus storage.onChanged. Dadurch übersteht alles Tab-Reloads und Browser-Neustarts.
 *
 * Kernmodell (v2): Die Session ist eine Deadline. endsAt = Start + Budget, gerechnet in
 * echter Uhrzeit. Nichts wird aufaddiert; abgespielte Zeit dient nur der Zusammenfassung.
 */
importScripts('../shared/config.js');

const P = JF.PHASE;

/* ---------- Laden / Speichern (serialisiert) ---------- */

async function load() {
  const { state, settings } = await chrome.storage.local.get(['state', 'settings']);
  const valid = state && Object.values(P).includes(state.phase);
  return {
    state: valid ? state : JF.initialState(),
    settings: JF.withDefaults(settings),
  };
}

let chain = Promise.resolve();

/**
 * Führt fn(state, settings) exklusiv aus, speichert Änderungen, aktualisiert Badge/Alarme.
 * Housekeeping läuft normalerweise vorher; mit { early: true } erst nach fn
 * (für Fortschrittsmeldungen, die das Housekeeping selbst beeinflussen sollen).
 */
function mutate(fn, opts = {}) {
  const run = chain.then(async () => {
    const { state, settings } = await load();
    const before = JSON.stringify(state);
    let result;
    if (opts.early && fn) result = await fn(state, settings);
    housekeeping(state, settings);
    if (!opts.early && fn) result = await fn(state, settings);
    if (JSON.stringify(state) !== before) await chrome.storage.local.set({ state });
    await syncSideEffects(state, settings);
    return { result, state, settings };
  });
  chain = run.catch(() => {});
  return run;
}

/* ---------- Zustandsübergänge ---------- */

function resetToIdle(st) {
  st.phase = P.IDLE;
  st.session = null;
  st.lock = null;
  st.unlockRequestedAt = null;
}

function requireSession(st, ...phases) {
  if (!phases.includes(st.phase) || !st.session) {
    throw new Error('Das geht in dieser Phase gerade nicht.');
  }
}

/** Zeitabhängige Aufräumarbeiten, laufen bei jeder Nachricht und jedem Alarm. */
function housekeeping(st, set) {
  const now = Date.now();
  const today = JF.todayKey();
  if (!st.daily || st.daily.date !== today) st.daily = { date: today, usedSec: 0 };
  if (st.dailyOverride && st.dailyOverride !== today) st.dailyOverride = null;

  if ((st.phase === P.ACTIVE || st.phase === P.GRACE) && !st.session) resetToIdle(st);

  if (st.phase === P.ACTIVE && now >= st.session.endsAt) finalize(st, set, 'time');
  if (st.phase === P.GRACE && (!st.session.grace || now >= st.session.grace.deadline)) finalize(st, set, 'time');

  if (st.phase === P.ACTIVE && !st.session.warned && set.warnMin > 0) {
    if (st.session.endsAt - now <= set.warnMin * 60000) st.session.warned = true;
  }

  // Nach finalize() prüfen: endsAt kann längst vorbei sein (Browser war zu), dann ist
  // die Sperre ab endsAt gerechnet womöglich auch schon abgelaufen.
  if (st.phase === P.LOCKED && (!st.lock || now >= st.lock.until)) resetToIdle(st);
}

/**
 * Session beenden → Abschluss + Sperre.
 * reason: 'time' (endsAt erreicht, Video zu Ende ohne Restzeit, Verlängerung vorbei) | 'manual'
 * Ist die Session durch das Tageslimit gedeckelt worden, wird aus 'time' → 'daily'.
 */
function finalize(st, set, reason) {
  const s = st.session;
  const now = Date.now();
  const wasPhase = st.phase;

  // Ende der Session in echter Uhrzeit. Bei Zeitablauf zählt endsAt (bzw. die Deadline der
  // Verlängerung), nicht „jetzt“ – wichtig, wenn der Browser zwischendurch zu war.
  let end = now;
  if (s && reason === 'time') {
    if (wasPhase === P.GRACE && s.grace) end = Math.min(now, s.grace.deadline);
    else if (wasPhase === P.ACTIVE) end = Math.min(now, s.endsAt);
  }

  if (s) {
    const from = s.dailyCountedUntil || s.startedAt;
    if (end > from) st.daily.usedSec += Math.round((end - from) / 1000);
    s.dailyCountedUntil = Math.max(from, end);
  }

  const items = s
    ? Object.entries(s.watched || {})
        .map(([, w]) => ({ title: w.title, durationSec: w.durationSec, watchedSec: Math.round(w.watchedSec || 0) }))
        .filter((i) => i.watchedSec >= 3)
    : [];

  // „Dieses Video noch zu Ende schauen“ – nur bei Zeitende mitten in einem laufenden Video mit kurzem Rest.
  let graceOffer = null;
  if (reason === 'time' && wasPhase === P.ACTIVE && s && s.lastVideo && set.graceMaxMin > 0) {
    const lv = s.lastVideo;
    const fresh = now - lv.at < JF.LAST_VIDEO_FRESH_MS && now - s.endsAt < JF.LAST_VIDEO_FRESH_MS;
    if (fresh && lv.remainingSec > 1 && lv.remainingSec < set.graceMaxMin * 60) {
      graceOffer = { videoId: lv.id, remainingSec: Math.round(lv.remainingSec), expires: now + JF.GRACE_OFFER_MS };
    }
  }

  st.lock = {
    reason: reason === 'time' && s && s.dailyCapped ? 'daily' : reason,
    endedAt: end,
    until: end + Math.max(1, Number(set.lockMin) || 60) * 60000,
    graceOffer,
    summary: {
      items,
      usedSec: s ? Math.max(0, Math.round((end - s.startedAt) / 1000)) : 0,
      budgetSec: s ? s.budgetSec : 0,
      plan: s ? s.plan : '',
    },
  };
  st.phase = P.LOCKED;
  st.unlockRequestedAt = null;
  if (s) {
    s.currentVideo = null;
    s.grace = null;
  }
  // Die Session bleibt nur für eine mögliche Verlängerung erhalten.
  if (!graceOffer) st.session = null;
}

/* ---------- Nachrichten ---------- */

const VIDEO_ID_RE = /^[\w-]{6,20}$/;

const handlers = {
  getState() {},

  startSession(st, set, msg) {
    if (st.phase !== P.IDLE) throw new Error('Es läuft bereits eine Session.');
    let budgetSec = Math.round(Number(msg.budgetMin) * 60);
    if (!Number.isFinite(budgetSec) || budgetSec < 60) throw new Error('Bitte mindestens 1 Minute wählen.');
    budgetSec = Math.min(budgetSec, 12 * 3600);
    let dailyCapped = false;
    const daily = JF.dailyRemaining(st, set);
    if (daily != null) {
      if (daily < 60) throw new Error('Dein Tageslimit ist erreicht.');
      if (daily < budgetSec) {
        budgetSec = daily;
        dailyCapped = true;
      }
    }
    const now = Date.now();
    st.session = {
      id: now.toString(36),
      startedAt: now,
      endsAt: now + budgetSec * 1000,
      budgetSec,
      dailyCapped,
      plan: String(msg.plan || '').trim().slice(0, 140),
      // Kein Hinweis, wenn die Session ohnehin kürzer ist als die Vorwarnzeit.
      warned: !(set.warnMin > 0) || budgetSec <= set.warnMin * 60,
      lastBrowseUrl: JF.browseUrl(msg.url || '/') || '/',
      currentVideo: null,
      watched: {},
      lastVideo: null,
      grace: null,
    };
    st.lock = null;
    st.phase = P.ACTIVE;
    return { endsAt: st.session.endsAt, budgetSec };
  },

  /** Watch-Seite geöffnet: passt das Video (mit Puffer) noch in die Restzeit? */
  openVideo(st, set, msg) {
    const id = String(msg.id || '');
    if (!VIDEO_ID_RE.test(id)) throw new Error('Unbekanntes Video.');
    if (st.phase === P.GRACE) {
      return { allowed: !!(st.session.grace && st.session.grace.videoId === id) };
    }
    requireSession(st, P.ACTIVE);
    const s = st.session;
    const remainingSec = JF.remainingSec(s);
    // Einmal freigegeben bleibt freigegeben (z. B. nach Neuladen), bis das Video endet.
    if (s.currentVideo && s.currentVideo.id === id) return { allowed: true, remainingSec };

    const durationSec = Number(msg.durationSec);
    if (!(durationSec > 0)) return { allowed: false, remainingSec, reason: 'nodur' };
    const neededSec = JF.neededSec(durationSec, set);
    if (neededSec > remainingSec) return { allowed: false, remainingSec, neededSec };

    const title = String(msg.title || 'Ohne Titel').slice(0, 200);
    s.currentVideo = { id, title, durationSec, openedAt: Date.now() };
    if (!s.watched[id]) s.watched[id] = { title, durationSec, watchedSec: 0 };
    return { allowed: true, remainingSec, neededSec };
  },

  /** Letzte Auswahlseite merken (Startseite, Abos, Suche, Kanal …). */
  setBrowseUrl(st, set, msg) {
    if (st.phase !== P.ACTIVE || !st.session) return;
    const url = JF.browseUrl(msg.url);
    if (url) st.session.lastBrowseUrl = url;
  },

  /**
   * Abspielfortschritt (bereits durch playbackRate geteilt). Nur für die Zusammenfassung und
   * das Verlängerungsangebot – zählt nicht gegen die Restzeit. Läuft vor dem Housekeeping
   * (siehe mutate), damit bei Zeitende die frischeste Restlänge des Videos vorliegt.
   */
  progress(st, set, msg) {
    if ((st.phase !== P.ACTIVE && st.phase !== P.GRACE) || !st.session) return { counted: false };
    const s = st.session;
    const vid = String(msg.videoId || '');
    const w = s.watched && s.watched[vid];
    if (!w) return { counted: false };
    w.watchedSec += Math.min(Math.max(Number(msg.seconds) || 0, 0), 30);
    if (Number.isFinite(msg.remainingSec)) s.lastVideo = { id: vid, remainingSec: msg.remainingSec, at: Date.now() };
    return { counted: true };
  },

  /** Video zu Ende → zurück zur letzten Auswahlseite oder Abschluss. */
  videoEnded(st, set, msg) {
    const vid = String(msg.videoId || '');
    if (st.phase === P.GRACE) {
      if (st.session.grace && st.session.grace.videoId === vid) finalize(st, set, 'time');
      return {};
    }
    if (st.phase !== P.ACTIVE || !st.session) return {};
    const s = st.session;
    if (s.currentVideo && s.currentVideo.id === vid) s.currentVideo = null;
    if (s.lastVideo && s.lastVideo.id === vid) s.lastVideo = null;
    // Realistisch passt nichts mehr → direkt zum Abschluss.
    if (JF.remainingSec(s) < (Number(set.bufferMinSec) || 0) + 60) {
      finalize(st, set, 'time');
      return {};
    }
    return { url: s.lastBrowseUrl || '/' };
  },

  endSession(st, set) {
    if (st.phase === P.ACTIVE || st.phase === P.GRACE) finalize(st, set, 'manual');
  },

  acceptGrace(st, set, msg) {
    const offer = st.lock && st.lock.graceOffer;
    if (st.phase !== P.LOCKED || !st.session || !offer || offer.videoId !== msg.videoId || Date.now() > offer.expires) {
      throw new Error('Das ist leider nicht mehr möglich.');
    }
    const now = Date.now();
    st.session.grace = {
      videoId: offer.videoId,
      startedAt: now,
      // Puffer für langsamere Wiedergabe / kurze Pausen
      deadline: now + (offer.remainingSec * 1.5 + 120) * 1000,
    };
    st.session.dailyCountedUntil = now; // Bedenkzeit vor dem Klick zählt nicht
    st.lock = null;
    st.phase = P.GRACE;
  },

  /** Notausgang Schritt 1: Satz prüfen, Wartezeit starten. */
  unlockRequest(st, set, msg) {
    if (JF.normalizePhrase(msg.phrase) !== JF.normalizePhrase(JF.UNLOCK_PHRASE)) {
      throw new Error('Der Satz stimmt noch nicht ganz.');
    }
    const daily = JF.dailyRemaining(st, set);
    const dailyBlocked = st.phase === P.IDLE && daily != null && daily < 60;
    if (st.phase !== P.LOCKED && !dailyBlocked) throw new Error('Es gibt gerade nichts zu entsperren.');
    st.unlockRequestedAt = Date.now();
    return { readyAt: st.unlockRequestedAt + JF.UNLOCK_WAIT_SEC * 1000 };
  },

  /** Notausgang Schritt 2: nach der Wartezeit entsperren → Startbildschirm (neue Absicht). */
  unlockConfirm(st, set) {
    const t = st.unlockRequestedAt;
    if (!t || Date.now() < t + JF.UNLOCK_WAIT_SEC * 1000 - 500) throw new Error('Noch einen Moment warten.');
    st.unlockRequestedAt = null;
    if (st.phase === P.LOCKED) resetToIdle(st);
    // Tageslimit erreicht → nur für heute aufheben (sonst stünde gleich der nächste Sperrbildschirm da).
    const daily = JF.dailyRemaining(st, set);
    if (st.phase === P.IDLE && daily != null && daily < 60) st.dailyOverride = JF.todayKey();
  },
};

const EARLY = new Set(['progress']);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && Object.prototype.hasOwnProperty.call(handlers, msg.type) && handlers[msg.type];
  if (!handler) return false;
  mutate((st, set) => handler(st, set, msg, sender), { early: EARLY.has(msg.type) })
    .then(({ result, state, settings }) => sendResponse({ ok: true, ...(result || {}), state, settings }))
    .catch((e) => sendResponse({ ok: false, error: (e && e.message) || String(e) }));
  return true; // asynchrone Antwort
});

/* ---------- Badge & Alarme ---------- */

const COLORS = { neutral: '#5f6b73', calm: '#2f6f6a', warn: '#a8741a', lock: '#6b7280' };

async function updateBadge(st, set) {
  let text = '';
  let color = COLORS.neutral;
  let title = 'JustFits – keine Session';
  const s = st.session;

  if (st.phase === P.ACTIVE && s) {
    const rem = JF.remainingSec(s);
    text = `${Math.max(1, Math.ceil(rem / 60))}m`;
    color = set.warnMin > 0 && rem <= set.warnMin * 60 ? COLORS.warn : COLORS.calm;
    title = `JustFits – noch ${JF.formatMin(rem)}, bis ${JF.formatTimeOfDay(s.endsAt)} Uhr`;
  } else if (st.phase === P.GRACE) {
    text = '+';
    color = COLORS.warn;
    title = 'JustFits – letztes Video läuft zu Ende';
  } else if (st.phase === P.LOCKED && st.lock) {
    const m = Math.max(0, Math.ceil((st.lock.until - Date.now()) / 60000));
    text = `${m}m`;
    color = COLORS.lock;
    title = `JustFits – Pause bis ${JF.formatTimeOfDay(st.lock.until)} Uhr`;
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setTitle({ title });
}

async function setAlarm(name, when) {
  if (when == null) return chrome.alarms.clear(name);
  const existing = await chrome.alarms.get(name);
  if (!existing || Math.abs(existing.scheduledTime - when) > 1000) chrome.alarms.create(name, { when });
}

async function syncSideEffects(st, set) {
  try {
    await updateBadge(st, set);
  } catch (_) {
    /* Badge ist nicht kritisch */
  }
  try {
    const s = st.session;
    const now = Date.now();

    // Minütlicher Refresh für Badge und Housekeeping, solange etwas läuft.
    if (st.phase !== P.IDLE) {
      if (!(await chrome.alarms.get('jf-refresh'))) chrome.alarms.create('jf-refresh', { periodInMinutes: 1 });
    } else {
      await chrome.alarms.clear('jf-refresh');
    }

    let end = null;
    if (st.phase === P.ACTIVE && s) end = s.endsAt + 250;
    else if (st.phase === P.GRACE && s && s.grace) end = s.grace.deadline + 250;
    await setAlarm('jf-end', end);

    const warnAt = st.phase === P.ACTIVE && s && !s.warned && set.warnMin > 0 ? s.endsAt - set.warnMin * 60000 : null;
    await setAlarm('jf-warn', warnAt != null && warnAt > now ? warnAt : null);

    await setAlarm('jf-lock-end', st.phase === P.LOCKED && st.lock ? st.lock.until + 250 : null);
  } catch (_) {
    /* Alarme werden beim nächsten Durchlauf erneut gesetzt */
  }
}

/* ---------- Lebenszyklus ---------- */

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: JF.withDefaults(settings) });
  mutate();
});
chrome.runtime.onStartup.addListener(() => mutate());
chrome.alarms.onAlarm.addListener(() => mutate());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) mutate(); // Badge/Alarme neu berechnen
});
