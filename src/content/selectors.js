/*
 * ALLE YouTube-Selektoren an einem Ort.
 * YouTube ändert sein DOM regelmäßig – wenn etwas nicht mehr erkannt wird, hier anpassen.
 * Jede Liste wird der Reihe nach probiert (erster Treffer gewinnt). Ungültige Selektoren
 * werden still übersprungen, fehlende Elemente (z. B. von Untrap ausgeblendet) sind kein Fehler.
 */
(function (g) {
  'use strict';
  const JF = (g.JF = g.JF || {});

  JF.SEL = {
    /** Einzelne Video-Kacheln (Startseite, Suche, Kanal, Seitenleiste). Verschachtelte Treffer werden ignoriert. */
    items: [
      'ytd-rich-item-renderer',
      'ytd-video-renderer',
      'ytd-grid-video-renderer',
      'ytd-compact-video-renderer',
      'ytd-playlist-video-renderer',
      'ytd-reel-item-renderer',
      'ytm-shorts-lockup-view-model',
      'ytm-shorts-lockup-view-model-v2',
      'yt-lockup-view-model',
    ],

    /** Kacheln, die immer Shorts sind. */
    shortsItems: ['ytd-reel-item-renderer', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2'],

    /** Werbung: eigene Kacheln/Slots oder Marker innerhalb einer normalen Kachel. */
    ads: [
      'ytd-ad-slot-renderer',
      'ytd-in-feed-ad-layout-renderer',
      'ytd-promoted-video-renderer',
      'ytd-promoted-sparkles-web-renderer',
      'ytd-display-ad-renderer',
      'ytd-search-pyv-renderer',
      'ytd-compact-promoted-video-renderer',
      'ytd-banner-promo-renderer',
      'ytd-statement-banner-renderer',
    ],

    /** Ganze Regale/Slots, die während einer Session komplett verschwinden (Shorts, Werbung). */
    shelves: [
      'ytd-reel-shelf-renderer',
      'ytd-rich-shelf-renderer[is-shorts]',
      'ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])',
      'ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model)',
      'ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model-v2)',
      'grid-shelf-view-model:has(ytm-shorts-lockup-view-model)',
      'grid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2)',
      'ytd-ad-slot-renderer',
      'ytd-in-feed-ad-layout-renderer',
      'ytd-search-pyv-renderer',
      'ytd-banner-promo-renderer',
      'ytd-statement-banner-renderer',
    ],

    /** Link zum Video innerhalb einer Kachel. */
    link: [
      'a#video-title-link[href]',
      'a#video-title[href]',
      'a#thumbnail[href]',
      'a.yt-lockup-view-model__content-image[href]',
      'a.yt-lockup-metadata-view-model__title[href]',
      'a[href*="/watch?v="]',
      'a[href^="/shorts/"]',
    ],

    /** Titel innerhalb einer Kachel. */
    title: [
      '#video-title',
      'a#video-title-link',
      '.yt-lockup-metadata-view-model__title',
      'h3 a',
      'h3',
    ],

    /** Zeit-Badge auf dem Thumbnail. Text im Format m:ss oder h:mm:ss. */
    durationBadge: [
      // Stand Dez. 2026: <badge-shape><div class="ytBadgeShapeText">12:03</div></badge-shape>
      'ytd-thumbnail-overlay-time-status-renderer .ytBadgeShapeText',
      '.ytdThumbnailOverlayTimeStatusRendererText',
      'badge-shape .ytBadgeShapeText',
      'ytd-thumbnail-overlay-time-status-renderer #text',
      'ytd-thumbnail-overlay-time-status-renderer .badge-shape-wiz__text',
      'yt-thumbnail-badge-view-model .yt-badge-shape__text',
      'yt-thumbnail-badge-view-model .badge-shape-wiz__text',
      'yt-thumbnail-badge-view-model',
      'badge-shape .yt-badge-shape__text',
      '.badge-shape-wiz__text',
    ],

    /** Bereich, in dem notfalls jeder kurze Text auf m:ss geprüft wird (Fallback). */
    thumbnailArea: ['ytd-thumbnail', 'yt-thumbnail-view-model', 'a#thumbnail', '.yt-lockup-view-model__content-image'],

    /** Marker für Livestreams / Premieren. */
    liveMarkers: [
      'ytd-thumbnail-overlay-time-status-renderer[overlay-style="LIVE"]',
      'ytd-thumbnail-overlay-time-status-renderer[overlay-style="UPCOMING"]',
      '.badge-style-type-live-now',
      '.badge-style-type-live-now-alternate',
      '.yt-badge-shape--thumbnail-live',
      '.badge-shape-wiz--thumbnail-live',
    ],
    liveText: /^(live|live now|jetzt live|live jetzt|premiere|upcoming|demnächst|bevorstehend)$/i,

    /** Watch-Seite */
    video: ['#movie_player video.html5-main-video', 'video.html5-main-video', '#movie_player video', 'ytd-player video'],
    player: ['#movie_player', '.html5-video-player'],
    adShowingClass: 'ad-showing',
    endedClass: 'ended-mode',
    playerDuration: ['.ytp-time-duration'],
    watchTitle: ['ytd-watch-metadata h1 yt-formatted-string', 'ytd-watch-metadata h1', 'h1.title', '#title h1'],
    microformatDuration: ['meta[itemprop="duration"]'],
    microformatId: ['meta[itemprop="identifier"]', 'meta[itemprop="videoId"]'],
  };

  /** Erstes passendes Element aus einer Selektorliste. */
  JF.q = (root, list) => {
    for (const sel of list) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (_) {
        /* ungültiger Selektor (z. B. :has in altem Browser) */
      }
    }
    return null;
  };

  /** Alle passenden Elemente aus einer Selektorliste (ungültige werden ignoriert). */
  JF.qAll = (root, list) => {
    const out = new Set();
    for (const sel of list) {
      try {
        root.querySelectorAll(sel).forEach((el) => out.add(el));
      } catch (_) {
        /* ignorieren */
      }
    }
    return [...out];
  };

  /** Komma-Liste nur aus Selektoren, die der Browser versteht. */
  JF.validSelector = (list) =>
    list
      .filter((sel) => {
        try {
          document.createDocumentFragment().querySelector(sel);
          return true;
        } catch (_) {
          return false;
        }
      })
      .join(',');
})(globalThis);
