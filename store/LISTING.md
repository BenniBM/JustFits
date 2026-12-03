# Chrome Web Store listing

Copy-paste texts for the Developer Dashboard. Images: `docs/start-light.png`, `docs/lock-light.png`, `docs/start-dark.png`, `docs/lock-dark.png` (1280×800) and `store/promo-small-440x280.png`.

## Store listing tab

**Name** (from manifest): JustFits – Time Budget for YouTube

**Summary** (from manifest, max. 132 characters):
YouTube on purpose: set a time budget, see only videos that fit, and stop cleanly when time is up.

**Category:** Productivity → Workflow & Planning (alternative: Lifestyle → Well-being)

**Language:** English

**Description:**

```
YouTube on purpose instead of on autopilot.

You have 30 minutes before you need to leave. You watch a short video, then click on a fascinating 50-minute one – and you're late. JustFits makes sure a video like that never shows up in the first place.

HOW IT WORKS
• Set your intention: when you open YouTube, a calm start screen asks how much time you're giving yourself (15, 30, 45, 60 minutes or custom) and, optionally, what you'll do afterwards.
• The clock is running: from the start, real time counts – whether a video is playing, paused, or you're still browsing.
• Only what fits stays visible: on the home page, subscriptions, search and channel pages, every video that no longer fits into your remaining time disappears. A small buffer for ads and short pauses is included. Shorts and live streams are always hidden.
• Watch, go back, repeat: after a video you land back where you came from, with a little less to choose from.
• A good ending: when time is up, a calm wrap-up screen shows what you watched and your plan for afterwards. If only a few minutes of the current video are left, you may finish it.
• A break: afterwards YouTube takes a break (default 60 minutes). There's an emergency exit, but it's deliberately a little inconvenient.

SETTINGS
Default budget, break length, buffer per video, usual playback speed (1× to 2×), a heads-up before the end, and an optional daily limit across all sessions.

PRIVACY
Everything stays in your browser. No servers, no accounts, no tracking, no analytics.

WORKS WELL WITH
JustFits only filters by length. To also hide recommendations, end screens and autoplay, combine it with an extension like Untrap for YouTube.

JustFits is open source: https://github.com/BenniBM/JustFits
JustFits is an independent project and is not affiliated with or endorsed by YouTube or Google.
```

## Privacy tab

**Single purpose:**
JustFits lets users set a time budget for YouTube and only shows videos that fit into the remaining time, followed by a wrap-up screen and a short break.

**Permission justifications:**

- `storage`: Saves the user's settings and the state of the current session (end time, plan, watched videos for the wrap-up screen) locally on the device.
- `alarms`: Ends the session and the following break on time and updates the remaining time in the toolbar badge, even when no YouTube tab is active.
- Host permission `https://www.youtube.com/*`: The content script reads video lengths and titles on YouTube pages to hide videos that don't fit into the remaining time, pauses videos that don't fit, and shows the start, wrap-up and break screens.

**Remote code:** No, I am not using remote code.

**Data usage:** Check none of the data categories (no data leaves the device). Tick all three certifications.

**Privacy policy URL:** https://github.com/BenniBM/JustFits/blob/main/PRIVACY.md

## Distribution

Visibility: Public. Regions: all.
