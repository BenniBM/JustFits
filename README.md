# JustFits

**YouTube on purpose instead of on autopilot.** A Chrome extension that asks for your time budget before you start watching, only shows you videos that fit into the time you have left, and gets you out cleanly at the end.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/mpgffgolfkccchidlcplbjfbnoommpbj)**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/start-dark.png">
    <img src="docs/start-light.png" alt="Start screen: How much time are you giving yourself? Choose 15, 30, 45 or 60 minutes, plus a field for what comes next" width="720">
  </picture>
</p>

## The problem

I have 30 minutes before I need to leave and want to watch a video or two. After a 12-minute video I click on an exciting 50-minute one and watch it to the end, because I rarely stop long videos halfway. Then I'm late.

JustFits makes sure a video like that never shows up in the first place.

## How it works

1. **Set your intention.** When you open YouTube, a calm start screen appears instead of the home feed. You pick your time budget (15 / 30 / 45 / 60 min or a custom value) and can optionally note what you'll do afterwards.
2. **The clock is running.** From the start, real time counts, whether a video is playing, paused, or you're still browsing. A small "12:34 left · until 2:30 PM" sits in the bottom left corner.
3. **Only what fits stays visible.** On the home page, subscriptions, search and channel pages, every video that no longer fits into your remaining time (including a small buffer) disappears. Since time keeps running, more of them drop out while you dawdle. Shortly before that they are greyed out, and nothing jumps away under your mouse. Shorts, live streams and videos without a detectable length are always hidden.
4. **Watch, go back, repeat.** After a video you land back on the page you came from, with a bit less to choose from than before.
5. **A good ending.** When time is up, a calm wrap-up screen appears: no thumbnails, no suggestions, just what you watched and your plan for afterwards. If a video is playing and only a few minutes are left, you may finish it.
6. **A break.** Afterwards YouTube is locked for a while (default: 60 min). There is an emergency exit, but it's deliberately inconvenient: you type out a sentence and wait 30 seconds.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/lock-dark.png">
    <img src="docs/lock-light.png" alt="Wrap-up screen: Done for now. Up next: Touch grass. A list of the videos you watched and a countdown until YouTube is available again" width="720">
  </picture>
</p>

### The buffer

So that a short pause or a few ads don't blow the video, JustFits adds some extra time: **15 % of the video length, at least 1 minute.**

| Video length | needs |
|---|---|
| 2:00 | 3:00 |
| 10:00 | 11:30 |
| 20:00 | 23:00 |

If you usually watch at 1.5× or 2×, set that in the settings and the filter will use the shorter time.

## Why this way?

The idea draws on research on *sense of agency* and digital wellbeing, in particular Lukoff et al., *"How the Design of YouTube Influences User Sense of Agency"* (CHI 2021):

- **Intention before consumption:** you decide before the pull kicks in.
- **Natural stopping points:** when time is up, nothing else follows.
- **Friction, not prohibition:** you can keep watching, but it takes a deliberate action.
- **Calm, not punishing:** the end should feel like a good ending, not like a penalty.

## Installation

The easiest way is the [Chrome Web Store](https://chromewebstore.google.com/detail/mpgffgolfkccchidlcplbjfbnoommpbj): click "Add to Chrome" and pin the icon (puzzle icon → pin) so you can see the remaining time in the badge.

To load it straight from the source instead:

1. Clone this repository or download it as a ZIP and unpack it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode** in the top right.
3. Click **"Load unpacked"** and select the project folder.
4. Pin the icon (puzzle icon → pin) so you can see the remaining time in the badge.
5. Reload any open YouTube tabs.

Developed and tested in Chrome on desktop. Other Chromium browsers (Edge, Brave, …) should work too, but are untested.

### Recommended: use it together with Untrap

JustFits **only filters by length**. It deliberately doesn't hide sidebar recommendations, end screens, Shorts feeds or autoplay itself. [Untrap for YouTube](https://untrap.app) is a good fit for that. Both extensions run side by side without problems.

## Settings

Via the popup → "Settings", or right-click the icon → "Options":

| Setting | Default |
|---|---|
| Default budget | 30 min |
| Break after the session | 60 min |
| Heads-up before the end | 2 min before |
| "Finish this video" if less than this is left | 5 min |
| Buffer per video | 15 % |
| Minimum buffer | 60 s |
| Usual playback speed | 1× |
| Daily limit across all sessions | off |
| Allow starting sessions from the popup | on |

## Privacy

Everything stays in your browser (`chrome.storage.local`). There are no servers, no accounts, no tracking and no analytics. The extension needs only three permissions: storage, alarms (for the timer), and access to `www.youtube.com`. Full details: [PRIVACY.md](PRIVACY.md).

## Development

Plain JavaScript with no build step and no dependencies, Manifest V3.

```
src/background/service-worker.js   state, deadline, lock, badge (the only place that changes state)
src/content/                       everything on youtube.com: filter, overlays, timer, video detection
src/content/selectors.js           all YouTube selectors in one place
src/popup/, src/options/           popup and settings
src/shared/                        shared constants and helpers
tests/sw-test.js                   logic test for the service worker
tools/make_icons.py                generates the icons
tools/package.py                   builds the ZIP for the Chrome Web Store
```

Logic test (Node, no browser):

```sh
node tests/sw-test.js
```

After code changes, click ↻ on JustFits in `chrome://extensions` and reload your YouTube tabs.

**YouTube changes its layout regularly.** If video lengths are no longer detected, it's almost always down to the selectors in `src/content/selectors.js`. Every entry has several fallbacks and can be adjusted there in one place. Issues and pull requests are welcome.
