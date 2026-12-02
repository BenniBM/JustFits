/*
 * Zeitmessung über das <video>-Element.
 *  - Gezählt wird nur echte Abspielzeit: Medienzeit-Fortschritt ÷ playbackRate.
 *    (12 Min. Video bei 1,5× kosten 8 Min. Budget; Pause = nichts passiert.)
 *  - Sprünge (Spulen) zählen nicht.
 *  - Nach „ended“ navigiert die Extension selbst zum nächsten Video der Warteschlange.
 *
 * Modi (von main.js gesetzt):
 *  'count' – aktuelles Video gehört zur Session → Zeit buchen
 *  'block' – Wiedergabe nicht erlaubt (Start, Sperre, Auswahl, falsche Seite) → pausieren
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

  async function flush(v) {
    const seconds = pending;
    pending = 0;
    if (seconds <= 0 || !videoId) return;
    const ad = JF.dom.isAdShowing();
    const rate = v.playbackRate || 1;
    const remainingSec =
      !ad && Number.isFinite(v.duration) && v.duration > 0 ? Math.max(0, (v.duration - v.currentTime) / rate) : undefined;
    const r = await JF.send('tick', { seconds, videoId, remainingSec });
    // Ein anderer YouTube-Tab spielt gerade die Session → hier pausieren, nicht doppelt zählen.
    if (r && r.notOwner && !v.paused) v.pause();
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
   * Video ist fertig → Service Worker fragen, wie es weitergeht.
   * Werbung am Ende wird ignoriert, außer das eigentliche Video war schon praktisch durch.
   */
  async function handleEnded(v, id = videoId) {
    if (mode !== 'count' || !id || endedFor === id) return;
    if (JF.dom.isAdShowing() && !nearEnd(id)) return;
    endedFor = id;
    if (v && pending > 0) await flush(v);
    const r = await JF.send('videoEnded', { videoId: id });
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
      } else if (mode === 'count' && isMain(v)) {
        lastT = v.currentTime;
        JF.send('claim');
      }
    },
    true
  );

  document.addEventListener(
    'timeupdate',
    (e) => {
      const v = e.target;
      if (!(v instanceof HTMLMediaElement) || !isMain(v)) return;
      if (mode !== 'count') {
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
      if (pending >= 1) flush(v);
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
      if (!isMain(v) || mode !== 'count') return;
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
        if (isMain(e.target) && mode === 'count' && nearEnd(videoId)) handleEnded(null);
      },
      true
    );
  }

  // Zusätzliches Signal: YouTube setzt „ended-mode“ am Player.
  setInterval(() => {
    if (mode !== 'count' || !videoId) return;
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
        // als beendet werten und zur nächsten Session-URL umleiten statt YouTubes Vorschlag.
        if (prevMode === 'count' && prevVid && endedFor !== prevVid && nearEnd(prevVid)) {
          mode = 'count';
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
      } else if (mode === 'count' && prevMode !== 'count') {
        const v = JF.dom.getVideo();
        if (v && v.paused && pausedByUs) {
          // Wir hatten pausiert (Seitenstart, „Video noch zu Ende schauen“, „Los geht’s“) → weiter
          v.play().catch(() => {});
        } else if (v && !v.paused) {
          JF.send('claim');
        }
        pausedByUs = false;
      }
    },

    /** Ein anderer Tab hat übernommen. */
    yieldPlayback() {
      const v = JF.dom.getVideo();
      if (v && !v.paused) v.pause();
    },
  };
})(globalThis);
