/*
 * Service Worker = einzige Stelle, die den Zustand verändert.
 * Content Scripts / Popup schicken Nachrichten, alle Änderungen laufen nacheinander
 * (Promise-Kette) und werden in chrome.storage.local gespeichert. Die UIs rendern
 * aus storage.onChanged. Dadurch übersteht alles Tab-Reloads und Browser-Neustarts.
 */
importScripts('../shared/config.js');

const P = JF.PHASE;

/* ---------- Laden / Speichern (serialisiert) ---------- */

async function load() {
  const { state, settings } = await chrome.storage.local.get(['state', 'settings']);
  return {
    state: state && state.phase ? state : JF.initialState(),
    settings: JF.withDefaults(settings),
  };
}

let chain = Promise.resolve();

/** Führt fn(state, settings) exklusiv aus, speichert Änderungen, aktualisiert Badge/Alarme. */
function mutate(fn) {
  const run = chain.then(async () => {
    const { state, settings } = await load();
    const before = JSON.stringify(state);
    housekeeping(state, settings);
    const result = fn ? await fn(state, settings) : undefined;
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

function touch(session) {
  session.lastActivity = Date.now();
}

function requirePhase(st, ...phases) {
  if (!phases.includes(st.phase) || !st.session) {
    throw new Error('Das geht in dieser Phase gerade nicht.');
  }
}

/** Zeitabhängige Aufräumarbeiten, laufen vor jeder Änderung. */
function housekeeping(st, set) {
  const now = Date.now();
  const today = JF.todayKey();
  if (!st.daily || st.daily.date !== today) st.daily = { date: today, usedSec: 0 };
  if (st.dailyOverride && st.dailyOverride !== today) st.dailyOverride = null;

  if (st.phase === P.LOCKED && (!st.lock || now >= st.lock.until)) resetToIdle(st);

  if ([P.SELECTING, P.WATCHING, P.GRACE].includes(st.phase) && !st.session) resetToIdle(st);

  if (st.phase === P.GRACE && st.session.grace && now >= st.session.grace.deadline) {
    finalize(st, set, 'budget');
  }

  // Vergessene Sessions (Browser über Nacht offen) nicht ewig mitschleppen.
  if ([P.SELECTING, P.WATCHING].includes(st.phase)) {
    const last = st.session.lastActivity || st.session.startedAt;
    if (now - last > JF.STALE_SESSION_MS) resetToIdle(st);
  }
}

/** Session beenden → Abschluss + Sperre. */
function finalize(st, set, reason) {
  const s = st.session;
  const now = Date.now();
  const items = s
    ? s.queue
        .map((q) => ({ title: q.title, durationSec: q.durationSec, watchedSec: Math.round(s.watched[q.id] || 0) }))
        .filter((i) => i.watchedSec >= 3)
    : [];

  // „Dieses Video noch zu Ende schauen“ – nur bei Budgetende mitten im Video und kurzem Rest.
  let graceOffer = null;
  if (reason === 'budget' && st.phase === P.WATCHING && s && s.lastVideo) {
    const lv = s.lastVideo;
    const fresh = now - lv.at < 20000;
    if (fresh && lv.remainingSec > 1 && lv.remainingSec < set.graceMaxMin * 60) {
      graceOffer = { videoId: lv.id, remainingSec: lv.remainingSec, expires: now + JF.GRACE_OFFER_MS };
    }
  }

  st.lock = {
    reason, // 'queue' | 'budget' | 'manual'
    endedAt: now,
    until: now + Math.max(1, Number(set.lockMin) || 60) * 60000,
    graceOffer,
    summary: {
      items,
      usedSec: Math.round(s ? s.usedSec : 0),
      budgetSec: s ? s.budgetSec : 0,
      plan: s ? s.plan : '',
    },
  };
  st.phase = P.LOCKED;
  st.unlockRequestedAt = null;
  if (s) s.ownerTabId = null; // Session bleibt nur für eine mögliche Verlängerung erhalten
}

/* ---------- Nachrichten ---------- */

const handlers = {
  getState() {},

  startSession(st, set, msg) {
    if (st.phase !== P.IDLE) throw new Error('Es läuft bereits eine Session.');
    let budgetSec = Math.round(Number(msg.budgetMin) * 60);
    if (!Number.isFinite(budgetSec) || budgetSec < 60) throw new Error('Bitte mindestens 1 Minute wählen.');
    budgetSec = Math.min(budgetSec, 12 * 3600);
    const daily = JF.dailyRemaining(st, set);
    if (daily != null) {
      if (daily < 60) throw new Error('Dein Tageslimit ist erreicht.');
      budgetSec = Math.min(budgetSec, daily);
    }
    const now = Date.now();
    st.session = {
      id: now.toString(36),
      startedAt: now,
      lastActivity: now,
      budgetSec,
      plan: String(msg.plan || '').trim().slice(0, 140),
      queue: [],
      currentIndex: 0,
      done: [],
      usedSec: 0,
      watched: {},
      warned: false,
      ownerTabId: null,
      lastVideo: null,
      grace: null,
    };
    st.phase = P.SELECTING;
  },

  addToQueue(st, set, msg) {
    requirePhase(st, P.SELECTING);
    const s = st.session;
    const item = msg.item || {};
    const id = String(item.id || '');
    const durationSec = Number(item.durationSec);
    if (!/^[\w-]{6,20}$/.test(id) || !(durationSec > 0)) throw new Error('Dieses Video hat keine erkennbare Länge.');
    if (s.queue.some((q) => q.id === id)) return;
    const rest = s.budgetSec - JF.queueSum(s.queue, set.planningRate);
    if (JF.effective(durationSec, set.planningRate) > rest + 1) throw new Error('Das passt nicht mehr in dein Budget.');
    s.queue.push({ id, title: String(item.title || 'Ohne Titel').slice(0, 200), durationSec });
    touch(s);
  },

  removeFromQueue(st, set, msg) {
    requirePhase(st, P.SELECTING);
    st.session.queue = st.session.queue.filter((q) => q.id !== msg.id);
    touch(st.session);
  },

  moveInQueue(st, set, msg) {
    requirePhase(st, P.SELECTING);
    const q = st.session.queue;
    const i = q.findIndex((x) => x.id === msg.id);
    const j = i + (msg.dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= q.length) return;
    [q[i], q[j]] = [q[j], q[i]];
    touch(st.session);
  },

  beginWatching(st) {
    requirePhase(st, P.SELECTING);
    const s = st.session;
    if (!s.queue.length) throw new Error('Füg zuerst mindestens ein Video hinzu.');
    st.phase = P.WATCHING;
    s.currentIndex = 0;
    touch(s);
    return { url: JF.watchUrl(s.queue[0].id), videoId: s.queue[0].id };
  },

  cancelSession(st, set) {
    if (st.phase === P.SELECTING) resetToIdle(st);
    else if (st.phase === P.WATCHING || st.phase === P.GRACE) finalize(st, set, 'manual');
  },

  /** Ein Tab beginnt abzuspielen → er wird „Besitzer“, alle anderen pausieren. */
  claim(st, set, msg, sender) {
    if (st.phase !== P.WATCHING && st.phase !== P.GRACE) return;
    const tabId = sender.tab && sender.tab.id;
    if (tabId == null) return;
    const prev = st.session.ownerTabId;
    st.session.ownerTabId = tabId;
    if (prev != null && prev !== tabId) chrome.tabs.sendMessage(prev, { type: 'yield' }).catch(() => {});
  },

  /** Echte Abspielzeit buchen (bereits durch playbackRate geteilt). */
  tick(st, set, msg, sender) {
    if (st.phase !== P.WATCHING && st.phase !== P.GRACE) return { counted: false };
    const s = st.session;
    const tabId = sender.tab && sender.tab.id;
    if (s.ownerTabId == null) s.ownerTabId = tabId;
    if (s.ownerTabId !== tabId) return { counted: false, notOwner: true };

    const vid = String(msg.videoId || '');
    const allowed = st.phase === P.GRACE ? s.grace && s.grace.videoId === vid : s.queue.some((q) => q.id === vid);
    if (!allowed) return { counted: false };

    const sec = Math.min(Math.max(Number(msg.seconds) || 0, 0), 15);
    s.usedSec += sec;
    s.watched[vid] = (s.watched[vid] || 0) + sec;
    st.daily.usedSec += sec;
    if (Number.isFinite(msg.remainingSec)) s.lastVideo = { id: vid, remainingSec: msg.remainingSec, at: Date.now() };
    touch(s);

    if (st.phase === P.WATCHING) {
      const rem = s.budgetSec - s.usedSec;
      if (!s.warned && set.warnMin > 0 && rem <= set.warnMin * 60) s.warned = true;
      if (rem <= 0) finalize(st, set, 'budget');
    }
    return { counted: true };
  },

  /** Video zu Ende → nächstes aus der Warteschlange oder Abschluss. */
  videoEnded(st, set, msg) {
    const vid = String(msg.videoId || '');
    if (st.phase === P.GRACE) {
      if (st.session.grace && st.session.grace.videoId === vid) finalize(st, set, 'budget');
      return {};
    }
    if (st.phase !== P.WATCHING) return {};
    const s = st.session;
    const idx = s.queue.findIndex((q) => q.id === vid);
    if (idx < 0) return {};
    if (!s.done.includes(vid)) s.done.push(vid);
    let next = s.queue.findIndex((q, i) => i > idx && !s.done.includes(q.id));
    if (next < 0) next = s.queue.findIndex((q) => !s.done.includes(q.id));
    if (next < 0) {
      finalize(st, set, 'queue');
      return {};
    }
    s.currentIndex = next;
    touch(s);
    return { url: JF.watchUrl(s.queue[next].id) };
  },

  setCurrent(st, set, msg) {
    if (st.phase !== P.WATCHING) return;
    const idx = st.session.queue.findIndex((q) => q.id === msg.videoId);
    if (idx >= 0) st.session.currentIndex = idx;
  },

  acceptGrace(st, set, msg) {
    const offer = st.lock && st.lock.graceOffer;
    if (st.phase !== P.LOCKED || !st.session || !offer || offer.videoId !== msg.videoId || Date.now() > offer.expires) {
      throw new Error('Das ist leider nicht mehr möglich.');
    }
    st.session.grace = {
      videoId: offer.videoId,
      // Puffer für langsamere Wiedergabe / kurze Pausen
      deadline: Date.now() + (offer.remainingSec * 1.5 + 120) * 1000,
    };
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

  /** Notausgang Schritt 2: nach der Wartezeit entsperren. */
  unlockConfirm(st) {
    const t = st.unlockRequestedAt;
    if (!t || Date.now() < t + JF.UNLOCK_WAIT_SEC * 1000 - 500) throw new Error('Noch einen Moment warten.');
    st.unlockRequestedAt = null;
    if (st.phase === P.LOCKED) resetToIdle(st);
    else st.dailyOverride = JF.todayKey();
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  mutate((st, set) => handler(st, set, msg, sender))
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

  if (st.phase === P.SELECTING && s) {
    const rest = Math.max(0, s.budgetSec - JF.queueSum(s.queue, set.planningRate));
    text = `${Math.floor(rest / 60)}m`;
    title = `JustFits – Auswahl: noch ${JF.formatMin(rest)} frei`;
  } else if (st.phase === P.WATCHING && s) {
    const rem = Math.max(0, s.budgetSec - s.usedSec);
    text = rem >= 60 ? `${Math.ceil(rem / 60)}m` : `${Math.ceil(rem)}s`;
    color = set.warnMin > 0 && rem <= set.warnMin * 60 ? COLORS.warn : COLORS.calm;
    title = `JustFits – noch ${JF.formatClock(rem)}`;
  } else if (st.phase === P.GRACE) {
    text = '+';
    color = COLORS.warn;
    title = 'JustFits – letztes Video läuft zu Ende';
  } else if (st.phase === P.LOCKED && st.lock) {
    const m = Math.max(0, Math.ceil((st.lock.until - Date.now()) / 60000));
    text = `${m}m`;
    color = COLORS.lock;
    title = `JustFits – Pause bis ${JF.formatTimeOfDay(st.lock.until)}`;
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setTitle({ title });
}

async function syncSideEffects(st, set) {
  try {
    await updateBadge(st, set);
  } catch (_) {
    /* Badge ist nicht kritisch */
  }
  // Minütlicher Refresh für Sperr-Countdown im Badge und Ablauf der Verlängerung.
  if (st.phase === P.LOCKED || st.phase === P.GRACE) {
    if (!(await chrome.alarms.get('jf-refresh'))) chrome.alarms.create('jf-refresh', { periodInMinutes: 1 });
  } else {
    chrome.alarms.clear('jf-refresh');
  }
  if (st.phase === P.LOCKED && st.lock) chrome.alarms.create('jf-lock-end', { when: st.lock.until + 500 });
  else chrome.alarms.clear('jf-lock-end');
}

/* ---------- Lebenszyklus ---------- */

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: JF.withDefaults(settings) });
  mutate();
});
chrome.runtime.onStartup.addListener(() => mutate());
chrome.alarms.onAlarm.addListener(() => mutate());
chrome.tabs.onRemoved.addListener((tabId) =>
  mutate((st) => {
    if (st.session && st.session.ownerTabId === tabId) st.session.ownerTabId = null;
  })
);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) mutate(); // Badge neu berechnen
});
