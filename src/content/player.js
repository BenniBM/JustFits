/*
 * Wiedergabe-Steuerung am <video>-Element.
 *  - Die Restzeit der Session ist echte Uhrzeit (endsAt). Hier wird Abspielzeit nur für die
 *    Zusammenfassung und das Verlängerungsangebot gemessen: Medienfortschritt ÷ playbackRate,
 *    Sprünge (Spulen) zählen nicht. Gemeldet wird per 'progress' an den Service Worker.
 *  - Videoende wird robust erkannt (ended, geleertes Element, ended-mode, URL-Wechsel – jeweils
 *    nur kurz vor Schluss). Danach geht es zurück zur letzten Auswahlseite.
 *
 * Modi (von main.js gesetzt):
 *  'watch' – Video ist freigegeben → abspielen lassen, Fortschritt melden
 *  'block' – Wiedergabe nicht erlaubt (Start, Sperre, nicht freigegeben, Prüfung läuft) → pausieren
 */
(function (g) {
  'use strict';
  const JF = g.JF;

  let mode = 'block';
  let videoId = null;
  let lastT = null;
  let pending = 0;
  let endedFor = null;
  let pausedByUs = false;

  const isMain = (v) => v === JF.dom.getVideo();

  function pauseAll() {
    document.querySelectorAll('video').forEach((v) => {
      if (!v.paused) {
        v.pause();
        if (isMain(v)) pausedByUs = true;
      }
    });
  }

  /** Fortschritt melden. force: auch ohne neue Sekunden (z. B. genau bei Zeitende). */
  const FLUSH_SEC = 5;
  async function flush(v, force = false) {
    const seconds = pending;
    if ((seconds <= 0 && !force) || !videoId || !v) return;
    pending = 0;
    const ad = JF.dom.isAdShowing();
    const rate = v.playbackRate || 1;
    // Restlänge nur melden, wenn das Video wirklich läuft (pausiert = „läuft nicht“).
    const remainingSec =
      !ad && !v.paused && Number.isFinite(v.duration) && v.duration > 0
        ? Math.max(0, (v.duration - v.currentTime) / rate)
        : undefined;
    await JF.send('progress', { seconds, videoId, remainingSec });
  }

  /** Letzte bekannte Position des Session-Videos (ohne Werbung). */
  let lastPos = { id: null, t: 0, d: 0 };
  const NEAR_END_SEC = 5;

  function nearEnd(id) {
    return lastPos.id === id && lastPos.d > 1 && lastPos.t >= lastPos.d - NEAR_END_SEC;
  }

  function atEnd(v) {
    return Number.isFinite(v.duration) && v.duration > 1 && v.currentTime >= v.duration - 0.3;
  }

  /**
   * Video ist fertig → Service Worker fragen, wie es weitergeht (letzte Auswahlseite oder Abschluss).
   * Werbung am Ende wird ignoriert, außer das eigentliche Video war schon praktisch durch.
   */
  async function handleEnded(v, id = videoId) {
    if (mode !== 'watch' || !id || endedFor === id) return;
    if (JF.dom.isAdShowing() && !nearEnd(id)) return;
    endedFor = id;
    if (v && pending > 0) await flush(v);
    const r = await JF.send('videoEnded', { videoId: id });
    if (JF.onVideoEnded) JF.onVideoEnded(id);
    if (r.ok && r.url) location.assign(r.url);
  }

  /* Media-Events bubbeln nicht, kommen aber in der Capture-Phase am document an. */
  document.addEventListener(
    'play',
    (e) => {
      const v = e.target;
      if (!(v instanceof HTMLMediaElement)) return;
      if (mode === 'block') {
        v.pause();
        if (isMain(v)) pausedByUs = true;
      } else if (mode === 'watch' && isMain(v)) {
        lastT = v.currentTime;
      }
    },
    true
  );

  document.addEventListener(
    'timeupdate',
    (e) => {
      const v = e.target;
      if (!(v instanceof HTMLMediaElement) || !isMain(v)) return;
      if (mode !== 'watch') {
        lastT = null;
        if (mode === 'block' && !v.paused) {
          v.pause();
          pausedByUs = true;
        }
        return;
      }
      const t = v.currentTime;
      const rate = v.playbackRate || 1;
      if (lastT != null && !v.paused && !v.seeking) {
        const d = t - lastT;
        // Normale Fortschritte sind ~0,25 s × rate. Größere Sprünge = Spulen → ignorieren.
        if (d > 0 && d < 2 * rate + 1) pending += d / rate;
      }
      lastT = t;
      if (!JF.dom.isAdShowing() && Number.isFinite(v.duration)) lastPos = { id: videoId, t, d: v.duration };
      if (pending >= FLUSH_SEC) flush(v);
      if (atEnd(v) && v.paused) handleEnded(v);
    },
    true
  );

  document.addEventListener(
    'seeking',
    (e) => {
      if (isMain(e.target)) lastT = null;
    },
    true
  );

  document.addEventListener(
    'pause',
    (e) => {
      const v = e.target;
      if (!isMain(v) || mode !== 'watch') return;
      if (pending > 0) flush(v);
      if (atEnd(v)) handleEnded(v);
    },
    true
  );

  document.addEventListener(
    'ended',
    (e) => {
      if (isMain(e.target)) handleEnded(e.target);
    },
    true
  );

  // YouTube leert/ersetzt das Element manchmal am Ende, ohne „ended“ zu feuern
  // (Post-Roll, Fehler beim Nachladen, eigenes Autoplay).
  for (const type of ['emptied', 'loadstart']) {
    document.addEventListener(
      type,
      (e) => {
        if (isMain(e.target) && mode === 'watch' && nearEnd(videoId)) handleEnded(null);
      },
      true
    );
  }

  // Zusätzliches Signal: YouTube setzt „ended-mode“ am Player.
  setInterval(() => {
    if (mode !== 'watch' || !videoId) return;
    const p = JF.q(document, JF.SEL.player);
    if (p && p.classList.contains(JF.SEL.endedClass) && nearEnd(videoId)) handleEnded(JF.dom.getVideo());
  }, 1000);

  for (const type of ['loadedmetadata', 'durationchange']) {
    document.addEventListener(type, (e) => isMain(e.target) && JF.scheduleRender && JF.scheduleRender(), true);
  }

  JF.player = {
    setMode(nextMode, nextVideoId) {
      const prevMode = mode;
      const prevVid = videoId;
      mode = nextMode;
      videoId = nextVideoId || null;
      if (videoId !== prevVid) {
        // YouTube ist selbst zum nächsten Video gesprungen (eigenes Autoplay), das alte war durch:
        // als beendet werten und zur letzten Auswahlseite umleiten statt YouTubes Vorschlag.
        if (prevMode === 'watch' && prevVid && endedFor !== prevVid && nearEnd(prevVid)) {
          mode = 'watch';
          handleEnded(null, prevVid);
          mode = nextMode;
        }
        lastT = null;
        pending = 0;
        endedFor = null;
      }
      if (mode === 'block') {
        pauseAll();
        if (prevMode !== 'block' && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } else if (mode === 'watch' && prevMode !== 'watch') {
        const v = JF.dom.getVideo();
        // Wir hatten pausiert (Seitenstart während der Prüfung, „Video noch zu Ende schauen“) → weiter
        if (v && v.paused && pausedByUs) v.play().catch(() => {});
        pausedByUs = false;
      }
    },

    /** Sofort Fortschritt melden (bei Zeitende, damit der Service Worker die frische Restlänge kennt). */
    reportNow() {
      if (mode !== 'watch') return Promise.resolve();
      return flush(JF.dom.getVideo(), true);
    },
  };
})(globalThis);
