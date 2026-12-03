/*
 * Informationen aus YouTubes DOM lesen: Video-ID, Titel, Länge.
 * Alles defensiv – fehlende Elemente führen zu null, nie zu Exceptions.
 */
(function (g) {
  'use strict';
  const JF = g.JF;
  const SEL = JF.SEL;

  /** Zuletzt gesehene Videos (aus Kacheln), damit die Watch-Seite Titel/Länge sofort kennt. */
  const known = new Map();
  /** Cache pro Kachel – YouTube recycelt Elemente, daher Abgleich über href. */
  const cache = new WeakMap();

  function parseHref(href) {
    if (!href) return {};
    try {
      const u = new URL(href, location.origin);
      if (u.pathname.startsWith('/shorts/')) return { shorts: true };
      if (u.pathname === '/watch') return { id: u.searchParams.get('v') };
    } catch (_) {
      /* ignorieren */
    }
    return {};
  }

  function readTitle(item, link) {
    const el = JF.q(item, SEL.title);
    const text = (el && el.textContent.trim()) || (link && (link.getAttribute('title') || link.getAttribute('aria-label'))) || '';
    return text.replace(/\s+/g, ' ').trim();
  }

  function isLive(item) {
    if (JF.q(item, SEL.liveMarkers)) return true;
    return JF.qAll(item, SEL.durationBadge).some((el) => SEL.liveText.test(el.textContent.trim()));
  }

  function readDuration(item) {
    // 1) bekannte Badge-Elemente
    for (const el of JF.qAll(item, SEL.durationBadge)) {
      const sec = JF.parseDuration(el.textContent);
      if (sec) return sec;
    }
    // 2) Fallback: kurze Texte im Thumbnail-Bereich auf m:ss prüfen
    const area = JF.q(item, SEL.thumbnailArea);
    if (!area) return null;
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.nodeValue.trim();
      if (t.length >= 4 && t.length <= 9) {
        const sec = JF.parseDuration(t);
        if (sec) return sec;
      }
    }
    return null;
  }

  JF.dom = {
    known,

    /**
     * Kachel einordnen:
     *  { kind: 'video', id, title, durationSec } | { kind: 'shorts' | 'live' | 'nodur' | 'ad' | 'other' }
     */
    classify(item) {
      try {
        if (SEL.shortsItems.some((s) => item.matches(s))) return { kind: 'shorts' };
        if (JF.q(item, SEL.ads)) return { kind: 'ad' };
        const link = JF.q(item, SEL.link);
        const href = (link && link.getAttribute('href')) || '';
        const cached = cache.get(item);
        if (cached && cached.href === href) return cached.info;

        const ref = parseHref(href);
        let info;
        if (ref.shorts) info = { kind: 'shorts' };
        else if (!ref.id) info = { kind: 'other' };
        else if (isLive(item)) info = { kind: 'live', id: ref.id };
        else {
          const durationSec = readDuration(item);
          info = durationSec
            ? { kind: 'video', id: ref.id, title: readTitle(item, link), durationSec }
            : { kind: 'nodur', id: ref.id };
        }
        // Nur stabile Ergebnisse cachen – Badges werden manchmal nachgeladen.
        if (info.kind === 'video' || info.kind === 'shorts') cache.set(item, { href, info });
        if (info.kind === 'video') known.set(info.id, { title: info.title, durationSec: info.durationSec });
        return info;
      } catch (_) {
        return { kind: 'other' };
      }
    },

    currentVideoId() {
      if (location.pathname !== '/watch') return null;
      return new URLSearchParams(location.search).get('v');
    },

    getVideo() {
      return JF.q(document, SEL.video);
    },

    isAdShowing() {
      const p = JF.q(document, SEL.player);
      return !!(p && p.classList.contains(SEL.adShowingClass));
    },

    /** Titel/Länge des Videos auf der aktuellen Watch-Seite. */
    watchInfo() {
      const id = this.currentVideoId();
      if (!id) return null;
      const k = known.get(id) || {};
      let durationSec = k.durationSec || null;
      let live = false;

      if (!durationSec) {
        const metaId = JF.q(document, SEL.microformatId);
        const metaDur = JF.q(document, SEL.microformatDuration);
        if (metaDur && metaId && metaId.getAttribute('content') === id) {
          durationSec = JF.parseIsoDuration(metaDur.getAttribute('content'));
        }
      }
      if (!durationSec && !this.isAdShowing()) {
        const v = this.getVideo();
        if (v && v.duration === Infinity) live = true;
        else if (v && Number.isFinite(v.duration) && v.duration > 0) durationSec = Math.round(v.duration);
        else {
          const el = JF.q(document, SEL.playerDuration);
          durationSec = el ? JF.parseDuration(el.textContent) : null;
        }
      }

      const titleEl = JF.q(document, SEL.watchTitle);
      const title =
        k.title ||
        (titleEl && titleEl.textContent.trim()) ||
        document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube\s*$/, '').trim();

      return { id, title, durationSec, live };
    },
  };
})(globalThis);
