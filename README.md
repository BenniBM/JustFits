# JustFits

**YouTube mit Absicht statt mit Autopilot.** Eine Chrome-Extension, die vor dem Schauen nach deinem Zeitbudget fragt, dir nur noch Videos zeigt, die in die verbleibende Zeit passen, und dich am Ende sauber wieder rausbringt.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/start-dark.png">
    <img src="docs/start-light.png" alt="Startbildschirm: Wie viel Zeit nimmst du dir? Auswahl 15, 30, 45 oder 60 Minuten und ein Feld für den Plan danach" width="720">
  </picture>
</p>

## Das Problem

Ich habe 30 Minuten, bevor ich los muss, und will ein, zwei Videos schauen. Nach einem 12-Minuten-Video klicke ich ein spannendes 50-Minuten-Video an und schaue es bis zum Ende, weil ich lange Videos selten abbreche. Danach bin ich zu spät.

JustFits sorgt dafür, dass so ein Video gar nicht erst auftaucht.

## So funktioniert's

1. **Absicht festlegen.** Öffnest du YouTube, erscheint zuerst ein ruhiger Startbildschirm statt der Startseite. Du wählst dein Zeitbudget (15 / 30 / 45 / 60 Min. oder frei) und schreibst optional dazu, was du danach vorhast.
2. **Die Uhr läuft.** Ab dem Start zählt echte Zeit, egal ob ein Video läuft, pausiert ist oder du gerade suchst. Unten links siehst du dezent „Noch 12:34 · bis 14:30“.
3. **Nur was passt, bleibt sichtbar.** Auf Startseite, Abos, Suche und Kanalseiten verschwinden alle Videos, die nicht mehr in deine Restzeit passen, inklusive eines kleinen Puffers. Weil die Zeit weiterläuft, fallen beim Trödeln nach und nach weitere weg. Kurz vorher werden sie ausgegraut, und unter der Maus springt nichts weg. Shorts, Livestreams und Videos ohne erkennbare Länge sind immer ausgeblendet.
4. **Schauen, zurück, weiter.** Nach einem Video landest du wieder auf deiner Auswahlseite, mit etwas weniger Auswahl als vorher.
5. **Ein guter Schluss.** Ist die Zeit um, kommt ein ruhiger Abschlussbildschirm: ohne Thumbnails, ohne Vorschläge, mit dem, was du geschaut hast, und deinem Plan für danach. Läuft gerade ein Video und fehlen nur noch wenige Minuten, darfst du es zu Ende schauen.
6. **Pause.** Danach ist YouTube für eine Weile gesperrt (Standard: 60 Min.). Es gibt einen Notausgang, aber mit Absicht unbequem: Du tippst einen Satz ab und wartest 30 Sekunden.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/lock-dark.png">
    <img src="docs/lock-light.png" alt="Abschlussbildschirm: Fertig für jetzt. Als Nächstes: Zur Hochschule fahren. Liste der geschauten Videos und Countdown bis YouTube wieder verfügbar ist" width="720">
  </picture>
</p>

### Der Puffer

Damit eine kurze Pause oder etwas Werbung nicht gleich das Video sprengt, rechnet JustFits einen Zuschlag ein: **15 % der Videolänge, mindestens 1 Minute.**

| Videolänge | braucht noch |
|---|---|
| 2:00 | 3:00 |
| 10:00 | 11:30 |
| 20:00 | 23:00 |

Wer meist mit 1,5× oder 2× schaut, stellt das in den Einstellungen ein. Dann rechnet der Filter mit der kürzeren Zeit.

## Warum so?

Die Idee lehnt sich an Forschung zu *Sense of Agency* und digitalem Wohlbefinden an, insbesondere an Lukoff et al., *„How the Design of YouTube Influences User Sense of Agency“* (CHI 2021):

- **Absicht vor dem Konsum:** Du entscheidest, bevor der Sog einsetzt.
- **Natürliche Endpunkte:** Wenn die Zeit um ist, kommt nichts nach.
- **Reibung statt Verbot:** Weiterschauen bleibt möglich, kostet aber eine bewusste Handlung.
- **Ruhig statt strafend:** Der Abschluss soll sich wie ein guter Schluss anfühlen, nicht wie eine Strafe.

## Installation

JustFits ist (noch) nicht im Chrome Web Store. So lädst du es direkt aus dem Code:

1. Dieses Repository klonen oder als ZIP herunterladen und entpacken.
2. In Chrome `chrome://extensions` öffnen und oben rechts den **Entwicklermodus** einschalten.
3. **„Entpackte Erweiterung laden“** klicken und den Projektordner auswählen.
4. Das Icon anpinnen (Puzzle-Symbol → Pin), damit du die Restzeit im Badge siehst.
5. Offene YouTube-Tabs neu laden.

Entwickelt und getestet in Chrome auf dem Desktop. Andere Chromium-Browser (Edge, Brave, …) sollten ebenfalls funktionieren, sind aber nicht getestet.

### Empfohlen: zusammen mit Untrap

JustFits filtert **nur nach Länge**. Empfehlungen in der Seitenleiste, Endscreens, Shorts-Feeds und Autoplay blendet es bewusst nicht selbst aus. Dafür eignet sich [Untrap for YouTube](https://untrap.app). Beide Extensions laufen problemlos parallel.

## Einstellungen

Über das Popup → „Einstellungen“ oder Rechtsklick auf das Icon → „Optionen“:

| Einstellung | Standard |
|---|---|
| Standard-Budget | 30 Min. |
| Pause nach der Session | 60 Min. |
| Hinweis vor Ende | 2 Min. vorher |
| „Video noch zu Ende schauen“, wenn weniger übrig als | 5 Min. |
| Puffer pro Video | 15 % |
| Mindestpuffer | 60 s |
| Übliche Wiedergabegeschwindigkeit | 1× |
| Tageslimit über alle Sessions | aus |
| Sessions auch über das Popup starten | an |

## Datenschutz

Alles bleibt in deinem Browser (`chrome.storage.local`). Es gibt keine Server, keine Konten, kein Tracking und keine Analytics. Die Extension braucht nur drei Berechtigungen: Speicher, Alarme (für den Timer) und Zugriff auf `www.youtube.com`.

## Entwicklung

Reines JavaScript ohne Build-Schritt und ohne Abhängigkeiten, Manifest V3.

```
src/background/service-worker.js   Zustand, Deadline, Sperre, Badge (einzige Stelle, die den Zustand ändert)
src/content/                       alles auf youtube.com: Filter, Overlays, Timer, Videoerkennung
src/content/selectors.js           alle YouTube-Selektoren an einem Ort
src/popup/, src/options/           Popup und Einstellungen
src/shared/                        gemeinsame Konstanten und Helfer
tests/sw-test.js                   Logik-Test des Service Workers
tools/make_icons.py                erzeugt die Icons
```

Logik-Test (Node, ohne Browser):

```sh
node tests/sw-test.js
```

Nach Code-Änderungen in `chrome://extensions` bei JustFits auf ↻ klicken und die YouTube-Tabs neu laden.

**YouTube ändert sein Layout regelmäßig.** Wenn Videolängen nicht mehr erkannt werden, liegt es fast immer an den Selektoren in `src/content/selectors.js`. Jeder Eintrag hat mehrere Fallbacks und lässt sich dort zentral anpassen. Issues und Pull Requests sind willkommen.
