# JustFits – YouTube mit Zeitbudget

Chrome-Extension (Manifest V3) für YouTube auf dem Desktop: erst Budget und Absicht festlegen,
dann nur Videos sehen, die noch hineinpassen, und am Ende sauber aussteigen.

Läuft parallel zu **Untrap for YouTube**. Empfehlungen, Endscreens, Shorts-Feeds und Autoplay
blendet Untrap aus. JustFits filtert nur nach Länge und kümmert sich um Warteschlange, Timer und Sperre.

## Ablauf

| Phase | Was passiert |
|---|---|
| **Start** (`idle`) | Overlay statt Startseite: Budget (15/30/45/60 Min. oder frei) + optional „Was hast du danach vor?“ |
| **Auswahl** (`selecting`) | Suchen und Stöbern erlaubt. Sichtbar sind nur Videos, deren Länge ≤ Restzeit (Budget − Warteschlange) ist. Shorts, Live und Videos ohne Länge sind ausgeblendet. „+ Zur Session“ auf jedem Thumbnail, Panel unten rechts mit Sortieren/Entfernen, „Los geht’s“. Auf Watch-Seiten wird nichts abgespielt, dort kann man das Video nur hinzufügen. |
| **Schauen** (`watching`) | Die Warteschlange läuft nacheinander. Gezählt wird echte Abspielzeit (Pause = Stopp, 1,5×/2× berücksichtigt). Suche ist ausgeblendet, andere Seiten zeigen „Deine Session läuft“. HUD unten links + Badge am Icon. Hinweis X Min. vor Ende. |
| **Verlängerung** (`grace`) | Nur wenn das Budget mitten im Video endet und weniger als 5 Min. übrig sind: „Dieses Video noch zu Ende schauen“. |
| **Abschluss + Sperre** (`locked`) | „Fertig für jetzt.“, was geschaut wurde, wie lange, „Als Nächstes: …“. Danach zeigt youtube.com nur noch diesen Bildschirm mit Countdown (Standard 60 Min.). Notausgang: Satz abtippen (Einfügen gesperrt) → 30 s warten → entsperren. |

## Dateien

```
manifest.json
icons/                        generierte Icons (tools/make_icons.py)
src/shared/config.js          Defaults, Phasen, Zeit-Helfer (überall genutzt)
src/shared/h.js               Mini-DOM-Builder (nur Textknoten, kein innerHTML)
src/shared/pages.css          Styles für Popup + Options
src/background/service-worker.js   einzige Stelle, die den Zustand ändert: Session, Timer, Sperre, Badge, Alarme
src/content/selectors.js      ALLE YouTube-Selektoren zentral, mit Fallbacks  ← hier anpassen, wenn YouTube sein DOM ändert
src/content/dom.js            Länge/ID/Titel aus Kacheln und Watch-Seite lesen
src/content/ui.js             Shadow-DOM-Host + Styles, Tastatur-/Fokus-Abschirmung
src/content/screens.js        Start-, Abschluss-/Sperr-, Tageslimit-, Auswahl-, „Session läuft“-Screens
src/content/panel.js          Warteschlangen-Panel, Timer-HUD, Toasts
src/content/filter.js         Längenfilter + „+ Zur Session“-Buttons
src/content/player.js         Zeitmessung am <video>, Videoende → nächstes Video
src/content/main.js           Orchestrierung, SPA-Navigation, MutationObserver
src/content/content.css       Ausblenden per Attribut, Button-Style
src/popup/                    Status + Schnellstart
src/options/                  Einstellungen
```

## Technische Entscheidungen

- **Ein Schreiber:** Alle Änderungen laufen als Nachricht an den Service Worker, nacheinander
  über eine Promise-Kette, und landen in `chrome.storage.local`. Tabs und Popup rendern nur aus
  `storage.onChanged`. Der Zustand übersteht so Tab-Reloads und Browser-Neustarts.
- **Keine Doppelzählung:** Der Tab, der zuletzt „play“ drückt, wird Besitzer. Ticks anderer Tabs
  werden abgelehnt, und diese Tabs pausieren.
- **Zeit = Medienfortschritt ÷ playbackRate**, gemessen über `timeupdate`. Sprünge (Spulen) zählen nicht.
- **Videoende robust:** `ended`, aber auch „Element wird kurz vor Ende geleert“, `ended-mode` am
  Player oder „YouTube springt selbst zum nächsten Video“. In allen Fällen navigiert die Extension
  selbst zur nächsten URL der Warteschlange.
- **Untrap-kompatibel:** Jeder Selektor ist optional. Fehlende Elemente führen zu `null`, nie zu Fehlern.
- **Tastatur/Fokus:** Ein `window`-Capture-Listener (bei `document_start` vor YouTube registriert)
  hält YouTubes Shortcuts (k, f, i, …) und Fokusfallen modaler Dialoge von unseren Eingabefeldern fern.
- **Lokal:** keine Server, kein Tracking. Berechtigungen: `storage`, `alarms`, Host `www.youtube.com`.

## Laden & Testen

1. `chrome://extensions` öffnen → oben rechts **Entwicklermodus** einschalten.
2. **Entpackte Erweiterung laden** → diesen Ordner (`JustFits/`) auswählen.
3. Icon anpinnen (Puzzle-Symbol → Pin), damit das Badge sichtbar ist.
4. youtube.com öffnen bzw. neu laden (bereits offene Tabs bekommen das Content Script erst nach dem Neuladen).

Nach Code-Änderungen: in `chrome://extensions` auf ↻ bei JustFits klicken **und** die YouTube-Tabs neu laden.

**Fehlersuche:** Service Worker → in `chrome://extensions` auf „Service Worker“ klicken (eigene DevTools).
Content Script → DevTools im YouTube-Tab, Konsole oben von „top“ auf „JustFits“ umstellen.
Zustand ansehen/zurücksetzen (in den Service-Worker-DevTools):

```js
await chrome.storage.local.get('state')
await chrome.storage.local.set({ state: null })   // alles zurück auf „keine Session“
```

**Schnelltest-Checkliste**

- [ ] Startbildschirm erscheint, „15 Min.“ + Plan → *Session starten*
- [ ] Suche nach etwas mit kurzen Videos: Nur Videos ≤ 15 Min. sind sichtbar, mit „+ Zur Session“
- [ ] Ein Video hinzufügen → Panel zeigt Summe, Restzeit sinkt, längere Videos verschwinden
- [ ] Reihenfolge ▲▼ und ✕ funktionieren
- [ ] *Los geht’s* → erstes Video spielt, HUD „Noch …“, Badge zeigt Minuten
- [ ] Pause → Timer steht. Auf 2× stellen → Timer läuft in Echtzeit, nicht doppelt so schnell
- [ ] Zweiter YouTube-Tab mit Play → der erste pausiert
- [ ] Startseite/Suche aufrufen → „Deine Session läuft“, Suchfeld weg
- [ ] Video zu Ende → nächstes startet automatisch, nach dem letzten kommt „Fertig für jetzt.“
- [ ] youtube.com neu laden → Sperrbildschirm mit Countdown, Badge z. B. „59m“
- [ ] Notausgang: Satz abtippen (Einfügen geht nicht) → 30 s → *YouTube entsperren* → Startbildschirm
- [ ] Verlängerung testen: in den Einstellungen „Übliche Wiedergabegeschwindigkeit“ auf 2× stellen,
      Session mit 3 Min. starten, ein ca. 5-Min.-Video hinzufügen (passt rechnerisch: 2:30) und
      mit **1×** schauen → nach 1 Min. Hinweis, nach 3 Min. Abschluss mit
      „Dieses Video noch zu Ende schauen (noch ~2:00)“

Tipp: Zum schnellen Durchtesten in den Einstellungen die Pause auf 1 Min. setzen.
