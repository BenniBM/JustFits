/*
 * Playback control on the <video> element.
 *  - The session's remaining time is wall-clock time (endsAt). Playback time is measured here
 *    only for the summary and the grace offer: media progress ÷ playbackRate, jumps (seeking)
 *    don't count. It is reported to the service worker via 'progress'.
 *  - The end of a video is detected robustly (ended, emptied element, ended-mode, URL change –
 *    each only shortly before the end). Afterwards it goes back to the last browse page.
 *
 * Modes (set by main.js):
 *  'watch' – video is allowed → let it play, report progress
 *  'block' – playback not allowed (start, lock, not allowed, check pending) → pause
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

  /** Report progress. force: even without new seconds (e.g. exactly when time runs out). */
  const FLUSH_SEC = 5;
  async function flush(v, force = false) {
    const seconds = pending;
    if ((seconds <= 0 && !force) || !videoId || !v) return;
    pending = 0;
    const ad = JF.dom.isAdShowing();
    const rate = v.playbackRate || 1;
    // Only report the remaining length if the video is actually playing (paused = "not playing").
    const remainingSec =
      !ad && !v.paused && Number.isFinite(v.duration) && v.duration > 0
        ? Math.max(0, (v.duration - v.currentTime) / rate)
        : undefined;
    await JF.send('progress', { seconds, videoId, remainingSec });
  }

  /** Last known position of the session video (excluding ads). */
  let lastPos = { id: null, t: 0, d: 0 };
  const NEAR_END_SEC = 5;

  function nearEnd(id) {
    return lastPos.id === id && lastPos.d > 1 && lastPos.t >= lastPos.d - NEAR_END_SEC;
  }

  function atEnd(v) {
    return Number.isFinite(v.duration) && v.duration > 1 && v.currentTime >= v.duration - 0.3;
  }

  /**
   * Video is done → ask the service worker what's next (last browse page or wrap-up).
   * Ads at the end are ignored unless the actual video was practically finished.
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

  /* Media events don't bubble, but they do reach document in the capture phase. */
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
        // Normal steps are ~0.25 s × rate. Bigger jumps = seeking → ignore.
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

  // YouTube sometimes empties/replaces the element at the end without firing "ended"
  // (post-roll, loading errors, its own autoplay).
  for (const type of ['emptied', 'loadstart']) {
    document.addEventListener(
      type,
      (e) => {
        if (isMain(e.target) && mode === 'watch' && nearEnd(videoId)) handleEnded(null);
      },
      true
    );
  }

  // Additional signal: YouTube sets "ended-mode" on the player.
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
        // YouTube jumped to the next video on its own (its autoplay) and the old one was done:
        // treat it as ended and redirect to the last browse page instead of YouTube's pick.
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
        // We had paused it (page load during the check, "finish this video") → resume
        if (v && v.paused && pausedByUs) v.play().catch(() => {});
        pausedByUs = false;
      }
    },

    /** Report progress immediately (when time runs out, so the service worker knows the fresh remaining length). */
    reportNow() {
      if (mode !== 'watch') return Promise.resolve();
      return flush(JF.dom.getVideo(), true);
    },
  };
})(globalThis);
