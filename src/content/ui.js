/*
 * Shadow-DOM-Host für alle eigenen Oberflächen (Overlays, Panel, HUD, Toasts).
 * Isoliert von YouTubes CSS und umgekehrt. Ebenen: overlay < panel < hud < toast.
 */
(function (g) {
  'use strict';
  const JF = g.JF;

  const CSS = `
:host {
  all: initial;
  position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;
  font-family: "Roboto", "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: 15px; line-height: 1.45;
  --bg: #f3f1ec; --card: #ffffff; --text: #1d2125; --muted: #5f6670; --line: #dedad2;
  --accent: #2f6f6a; --accent-ink: #ffffff; --accent-soft: #e4eeec; --warn: #9a6a14; --danger: #a3341f;
  --shadow: 0 12px 32px rgba(20, 25, 30, .14);
  color-scheme: light;
}
:host([data-theme="dark"]) {
  --bg: #141618; --card: #1e2124; --text: #e9e7e3; --muted: #a3a8ae; --line: #33383d;
  --accent: #82b8af; --accent-ink: #0f1a19; --accent-soft: #23302e; --warn: #e0b25a; --danger: #f08a75;
  --shadow: 0 12px 32px rgba(0, 0, 0, .5);
  color-scheme: dark;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }

/* ---------- Vollbild-Screens ---------- */
.screen {
  position: fixed; inset: 0; pointer-events: auto; overflow: auto; overscroll-behavior: contain;
  background: var(--bg); color: var(--text);
  display: flex; align-items: flex-start; justify-content: center;
  padding: max(48px, 12vh) 24px 48px;
  animation: fade .35s ease-out;
}
.screen.dim { background: rgba(12, 14, 16, .72); align-items: center; padding-top: 48px; }
@keyframes fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.wrap { width: 100%; max-width: 540px; animation: rise .4s ease-out; }
.card {
  width: 100%; max-width: 480px; background: var(--card); color: var(--text);
  border-radius: 16px; padding: 28px; box-shadow: var(--shadow); animation: rise .3s ease-out;
}
.eyebrow { margin: 0 0 10px; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
h1 { font-size: 34px; font-weight: 500; letter-spacing: -.015em; line-height: 1.15; margin: 0 0 10px; }
h2 { font-size: 20px; font-weight: 500; line-height: 1.3; margin: 0 0 8px; }
.lead { font-size: 16px; color: var(--muted); margin: 0 0 32px; }
.card .lead { margin-bottom: 20px; font-size: 15px; }
.section { margin: 0 0 24px; }
.label { display: block; font-size: 13px; font-weight: 500; color: var(--muted); margin: 0 0 10px; }
.label .opt { font-weight: 400; opacity: .8; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.note { font-size: 13px; color: var(--muted); margin: 12px 0 0; }
.error { color: var(--danger); font-size: 14px; min-height: 1.4em; margin: 0 0 8px; }
.mono { font-variant-numeric: tabular-nums; }

/* ---------- Bedienelemente ---------- */
button { font: inherit; color: inherit; }
.chip {
  border: 1px solid var(--line); background: var(--card); color: var(--text);
  padding: 9px 16px; border-radius: 999px; font-size: 15px; cursor: pointer;
  transition: background .15s, border-color .15s;
}
.chip:hover { border-color: var(--accent); }
.chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
input[type="text"], input[type="number"] {
  font: inherit; font-size: 15px; color: var(--text); background: var(--card);
  border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; width: 100%;
}
input.custom { width: 110px; border-radius: 999px; padding: 9px 14px; }
input::placeholder { color: var(--muted); opacity: .8; }
input:disabled { opacity: .6; }
:is(input, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.btn {
  border: 1px solid transparent; border-radius: 10px; padding: 11px 20px;
  font-size: 15px; font-weight: 500; cursor: pointer; transition: filter .15s, background .15s;
}
.btn.primary { background: var(--accent); color: var(--accent-ink); }
.btn.primary:hover { filter: brightness(1.06); }
.btn.secondary { background: transparent; border-color: var(--line); color: var(--text); }
.btn.secondary:hover { border-color: var(--muted); }
.btn.link {
  background: none; border: none; padding: 6px 0; color: var(--muted); font-weight: 400; font-size: 14px;
  text-decoration: underline; text-underline-offset: 3px;
}
.btn.block { width: 100%; }
.btn:disabled { opacity: .45; cursor: default; filter: none; }
.actions { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; margin-top: 8px; }

/* ---------- Abschluss / Sperre ---------- */
.next {
  background: var(--accent-soft); border-radius: 14px; padding: 18px 20px; margin: 0 0 28px;
}
.next .k { display: block; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px; }
.next .v { font-size: 22px; font-weight: 500; }
.stat { font-size: 15px; margin: 0 0 10px; }
.watched { list-style: none; margin: 0 0 28px; padding: 0; border-top: 1px solid var(--line); }
.watched li { display: flex; gap: 16px; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--line); font-size: 14px; }
.watched .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.watched .d { color: var(--muted); font-variant-numeric: tabular-nums; flex: none; }
.pause { font-size: 15px; color: var(--muted); margin: 0 0 18px; }
.pause strong { color: var(--text); font-weight: 500; }
.grace { margin: -8px 0 28px; }
.exit { margin-top: 12px; padding: 16px; border: 1px dashed var(--line); border-radius: 12px; }
.phrase { user-select: none; -webkit-user-select: none; font-size: 15px; margin: 0 0 10px; }

/* ---------- Warteschlangen-Panel ---------- */
.panel {
  position: fixed; right: 16px; bottom: 16px; width: 340px; max-height: min(72vh, 580px);
  display: flex; flex-direction: column; pointer-events: auto;
  background: var(--card); color: var(--text); border: 1px solid var(--line);
  border-radius: 14px; box-shadow: var(--shadow); font-size: 14px; overflow: hidden;
  animation: rise .25s ease-out;
}
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px 10px; cursor: pointer; user-select: none; }
.panel-head h3 { margin: 0; font-size: 15px; font-weight: 500; }
.panel-head .free { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 13px; }
.panel-body { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.panel.collapsed .panel-body { display: none; }
.stats { padding: 0 14px 10px; }
.bar { height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; margin: 6px 0; }
.bar > i { display: block; height: 100%; background: var(--accent); transition: width .3s; }
.stats .nums { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.queue { list-style: none; margin: 0; padding: 0 6px; overflow: auto; flex: 1; min-height: 0; }
.queue li { display: grid; grid-template-columns: 18px 1fr auto auto; gap: 8px; align-items: center; padding: 8px; border-radius: 8px; }
.queue li:hover { background: var(--accent-soft); }
.queue .n { color: var(--muted); font-size: 12px; text-align: right; }
.queue .title { font-size: 13px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.queue .dur { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.queue .tools { display: flex; gap: 2px; opacity: .55; }
.queue li:hover .tools { opacity: 1; }
.icon-btn { width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; font-size: 12px; line-height: 1; padding: 0; }
.icon-btn:hover:not(:disabled) { background: var(--line); color: var(--text); }
.icon-btn:disabled { opacity: .3; cursor: default; }
.empty { padding: 4px 14px 12px; color: var(--muted); font-size: 13px; }
.hint { padding: 0 14px 10px; color: var(--muted); font-size: 12px; }
.panel-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border-top: 1px solid var(--line); }
.panel-foot .btn.primary { padding: 9px 18px; }

/* ---------- Timer-HUD ---------- */
.hud {
  position: fixed; left: 16px; bottom: 16px; pointer-events: auto;
  background: rgba(22, 24, 27, .8); color: #f2f2f2; backdrop-filter: blur(6px);
  border-radius: 999px; padding: 7px 14px; font-size: 13px; font-variant-numeric: tabular-nums;
  opacity: .7; transition: opacity .2s, background .3s; animation: fade .3s ease-out;
}
.hud:hover { opacity: 1; }
.hud .sub { opacity: .7; margin-left: 6px; }
.hud.warn { background: rgba(120, 84, 18, .92); opacity: 1; }

/* ---------- Toast ---------- */
.toast {
  position: fixed; left: 50%; top: 72px; transform: translateX(-50%); pointer-events: auto;
  max-width: min(520px, calc(100vw - 32px));
  background: var(--card); color: var(--text); border: 1px solid var(--line); border-radius: 12px;
  box-shadow: var(--shadow); padding: 12px 18px; font-size: 14px; animation: rise .25s ease-out;
}
`;

  let host = null;
  let root = null;
  const layers = {};
  const LAYER_ORDER = ['overlay', 'panel', 'hud', 'toast'];

  function themeIsDark() {
    const html = document.documentElement;
    if (html.hasAttribute('dark')) return true;
    if (document.querySelector('ytd-app')) return false; // YouTube geladen, helles Theme
    return matchMedia('(prefers-color-scheme: dark)').matches;
  }

  /*
   * Tastendrücke in unseren Feldern dürfen YouTubes Shortcuts (k, f, i, t, /, …) nicht auslösen.
   * YouTube lauscht teils schon in der Capture-Phase, daher fangen wir am window ab –
   * registriert bei document_start, also vor YouTube. Texteingabe selbst (Default-Aktion)
   * bleibt unberührt; Enter-Handler unserer Felder werden hier direkt aufgerufen.
   * Fokus-Events ebenso: YouTubes modale Dialoge (tp-yt-iron-overlay, z. B. Cookie-Consent)
   * haben eine Fokusfalle und würden unseren Eingabefeldern sonst sofort den Fokus klauen.
   */
  for (const type of ['keydown', 'keyup', 'keypress', 'focus', 'focusin', 'focusout', 'blur']) {
    window.addEventListener(
      type,
      (e) => {
        if (!host || !e.composedPath().includes(host)) return;
        e.stopImmediatePropagation();
        const target = e.composedPath()[0];
        if (type === 'keydown' && e.key === 'Enter' && target && typeof target._jfOnEnter === 'function') {
          target._jfOnEnter(e);
        }
      },
      true
    );
  }

  /** Enter-Handler für ein Eingabefeld im Overlay (siehe oben). */
  JF.onEnter = (el, fn) => {
    el._jfOnEnter = fn;
    return el;
  };

  JF.ui = {
    ensure() {
      if (!host) {
        host = document.createElement('justfits-root');
        root = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = CSS;
        root.append(style);
        for (const name of LAYER_ORDER) {
          const div = document.createElement('div');
          div.className = `layer-${name}`;
          layers[name] = div;
          root.append(div);
        }
      }
      host.setAttribute('data-theme', themeIsDark() ? 'dark' : 'light');
      const parent = document.fullscreenElement || document.documentElement;
      if (host.parentNode !== parent) parent.appendChild(host);
      return root;
    },

    layer(name) {
      this.ensure();
      return layers[name];
    },
  };
})(globalThis);
