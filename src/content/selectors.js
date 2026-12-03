/*
 * ALL YouTube selectors in one place.
 * YouTube changes its DOM regularly – if something is no longer detected, adjust it here.
 * Each list is tried in order (first match wins). Invalid selectors are skipped silently;
 * missing elements (e.g. hidden by Untrap) are not an error.
 */
(function (g) {
  'use strict';
  const JF = (g.JF = g.JF || {});

  JF.SEL = {
    /** Individual video tiles (home, search, channel, sidebar). Nested matches are ignored. */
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

    /** Tiles that are always Shorts. */
    shortsItems: ['ytd-reel-item-renderer', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2'],

    /** Ads: dedicated tiles/slots or markers inside a regular tile. */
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

    /** Whole shelves/slots that disappear completely during a session (Shorts, ads). */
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

    /** Link to the video inside a tile. */
    link: [
      'a#video-title-link[href]',
      'a#video-title[href]',
      'a#thumbnail[href]',
      'a.yt-lockup-view-model__content-image[href]',
      'a.yt-lockup-metadata-view-model__title[href]',
      'a[href*="/watch?v="]',
      'a[href^="/shorts/"]',
    ],

    /** Title inside a tile. */
    title: [
      '#video-title',
      'a#video-title-link',
      '.yt-lockup-metadata-view-model__title',
      'h3 a',
      'h3',
    ],

    /** Duration badge on the thumbnail. Text in the format m:ss or h:mm:ss. */
    durationBadge: [
      // As of Dec 2026: <badge-shape><div class="ytBadgeShapeText">12:03</div></badge-shape>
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

    /** Area where, as a fallback, every short text is checked for m:ss. */
    thumbnailArea: ['ytd-thumbnail', 'yt-thumbnail-view-model', 'a#thumbnail', '.yt-lockup-view-model__content-image'],

    /** Markers for live streams / premieres. */
    liveMarkers: [
      'ytd-thumbnail-overlay-time-status-renderer[overlay-style="LIVE"]',
      'ytd-thumbnail-overlay-time-status-renderer[overlay-style="UPCOMING"]',
      '.badge-style-type-live-now',
      '.badge-style-type-live-now-alternate',
      '.yt-badge-shape--thumbnail-live',
      '.badge-shape-wiz--thumbnail-live',
    ],
    liveText: /^(live|live now|jetzt live|live jetzt|premiere|upcoming|demnächst|bevorstehend)$/i,

    /** Watch page */
    video: ['#movie_player video.html5-main-video', 'video.html5-main-video', '#movie_player video', 'ytd-player video'],
    player: ['#movie_player', '.html5-video-player'],
    adShowingClass: 'ad-showing',
    endedClass: 'ended-mode',
    playerDuration: ['.ytp-time-duration'],
    watchTitle: ['ytd-watch-metadata h1 yt-formatted-string', 'ytd-watch-metadata h1', 'h1.title', '#title h1'],
    microformatDuration: ['meta[itemprop="duration"]'],
    microformatId: ['meta[itemprop="identifier"]', 'meta[itemprop="videoId"]'],
  };

  /** First matching element from a selector list. */
  JF.q = (root, list) => {
    for (const sel of list) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (_) {
        /* invalid selector (e.g. :has in an old browser) */
      }
    }
    return null;
  };

  /** All matching elements from a selector list (invalid ones are ignored). */
  JF.qAll = (root, list) => {
    const out = new Set();
    for (const sel of list) {
      try {
        root.querySelectorAll(sel).forEach((el) => out.add(el));
      } catch (_) {
        /* ignore */
      }
    }
    return [...out];
  };

  /** Comma list made only of selectors the browser understands. */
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
