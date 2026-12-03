/*
 * Logic test for the service worker, no browser needed:
 *   node tests/sw-test.js
 * Loads src/background/service-worker.js via vm with a mocked chrome API and a controllable clock.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..');
const SW_PATH = path.join(ROOT, 'src/background/service-worker.js');

/* ---------- Environment ---------- */

function makeEnv(initialStorage = {}, startTime = Date.UTC(2026, 11, 3, 13, 0, 0)) {
  const clock = { now: startTime };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() {
      return clock.now;
    }
  }

  const store = JSON.parse(JSON.stringify(initialStorage));
  const listeners = { message: [], alarm: [], storage: [], installed: [], startup: [] };
  const alarms = new Map();
  const badge = { text: '', color: '', title: '' };
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          const list = typeof keys === 'string' ? [keys] : keys || Object.keys(store);
          const out = {};
          for (const k of list) if (k in store) out[k] = clone(store[k]);
          return out;
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: clone(store[k]), newValue: clone(v) };
            store[k] = clone(v);
          }
          for (const l of listeners.storage) l(changes, 'local');
        },
      },
      onChanged: { addListener: (fn) => listeners.storage.push(fn) },
    },
    runtime: {
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onStartup: { addListener: (fn) => listeners.startup.push(fn) },
    },
    alarms: {
      async create(name, info) {
        const scheduledTime = info.when != null ? info.when : clock.now + (info.delayInMinutes || info.periodInMinutes) * 60000;
        alarms.set(name, { name, scheduledTime, periodInMinutes: info.periodInMinutes });
      },
      async get(name) {
        return alarms.get(name);
      },
      async clear(name) {
        return alarms.delete(name);
      },
      onAlarm: { addListener: (fn) => listeners.alarm.push(fn) },
    },
    tabs: {
      async sendMessage() {},
      async query() {
        return [];
      },
      onRemoved: { addListener() {} },
    },
    action: {
      async setBadgeText({ text }) {
        badge.text = text;
      },
      async setBadgeBackgroundColor({ color }) {
        badge.color = color;
      },
      async setBadgeTextColor() {},
      async setTitle({ title }) {
        badge.title = title;
      },
    },
  };

  const context = {
    chrome,
    console,
    Date: FakeDate,
    setTimeout,
    clearTimeout,
    URL,
    Intl,
  };
  context.globalThis = context;
  context.importScripts = (...files) => {
    for (const f of files) {
      const p = path.resolve(path.dirname(SW_PATH), f);
      vm.runInContext(fs.readFileSync(p, 'utf8'), context, { filename: p });
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(SW_PATH, 'utf8'), context, { filename: SW_PATH });

  const send = (msg, sender = { tab: { id: 1 } }) =>
    new Promise((resolve) => {
      const handled = listeners.message[0](msg, sender, resolve);
      if (!handled) resolve(undefined);
    });

  return {
    clock,
    store,
    alarms,
    badge,
    JF: context.JF,
    send,
    advance(ms) {
      clock.now += ms;
    },
    async fireAlarm(name) {
      for (const l of listeners.alarm) l({ name });
      return send({ type: 'getState' }); // waits until the chain has finished
    },
    state: () => clone(store.state),
  };
}

const MIN = 60000;

/* ---------- Tests ---------- */

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('Filter formula: neededSec and fitState', () => {
  const { JF } = makeEnv();
  const set = JF.withDefaults();
  assert.equal(JF.neededSec(120, set), 180); // 2:00 → 3:00 (minimum buffer 60 s)
  assert.equal(JF.neededSec(600, set), 690); // 10:00 → 11:30
  assert.equal(JF.neededSec(1200, set), 1380); // 20:00 → 23:00
  assert.equal(JF.neededSec(1200, { ...set, planningRate: 2 }), 690); // 10:00 effective → 11:30
  assert.equal(JF.neededSec(600, { ...set, bufferPct: 0, bufferMinSec: 0 }), 600);
  assert.equal(JF.neededSec(600, { ...set, bufferPct: 50 }), 900);
  assert.equal(JF.fitState(600, 690, set), 'soon'); // fits exactly, but drops out soon
  assert.equal(JF.fitState(600, 749, set), 'soon');
  assert.equal(JF.fitState(600, 750, set), 'fit');
  assert.equal(JF.fitState(600, 689, set), 'out');
  assert.equal(JF.fitState(null, 9999, set), 'out');
  assert.equal(JF.remainingSec({ endsAt: 15000 }, 5000), 10);
  assert.equal(JF.remainingSec({ endsAt: 1000 }, 5000), 0);
});

test('Start: endsAt = startedAt + budget, alarms set, badge', async () => {
  const env = makeEnv();
  const r = await env.send({ type: 'startSession', budgetMin: 30, plan: 'Fold the laundry', url: '/feed/subscriptions' });
  assert.equal(r.ok, true, r.error);
  const s = env.state().session;
  assert.equal(env.state().phase, 'active');
  assert.equal(s.startedAt, env.clock.now);
  assert.equal(s.endsAt, env.clock.now + 30 * MIN);
  assert.equal(s.budgetSec, 1800);
  assert.equal(s.plan, 'Fold the laundry');
  assert.equal(s.lastBrowseUrl, '/feed/subscriptions');
  assert.equal(env.alarms.get('jf-end').scheduledTime, s.endsAt + 250);
  assert.equal(env.alarms.get('jf-warn').scheduledTime, s.endsAt - 2 * MIN);
  assert.ok(env.alarms.get('jf-refresh'));
  assert.equal(env.badge.text, '30m');

  // Time runs in wall-clock time, whether or not anything is playing.
  env.advance(10 * MIN);
  const g = await env.send({ type: 'getState' });
  assert.equal(JSON.stringify(g.state.session.endsAt), JSON.stringify(s.endsAt));
  assert.equal(env.badge.text, '20m');

  const again = await env.send({ type: 'startSession', budgetMin: 15 });
  assert.equal(again.ok, false);
  const tiny = makeEnv();
  assert.equal((await tiny.send({ type: 'startSession', budgetMin: 0.5 })).ok, false);
});

test('openVideo: fits / does not fit / stays allowed', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 15 });
  // 12:00 → needs 13:48 ≤ 15:00
  let r = await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'Video A', durationSec: 720 });
  assert.equal(r.allowed, true);
  assert.equal(env.state().session.currentVideo.id, 'abcdefghijk');
  // remaining time shrinks, video stays allowed (e.g. reload)
  env.advance(5 * MIN);
  r = await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'Video A', durationSec: 720 });
  assert.equal(r.allowed, true);
  // another 12 min video no longer fits into 10 min
  r = await env.send({ type: 'openVideo', id: 'zzzzzzzzzzz', title: 'Video B', durationSec: 720 });
  assert.equal(r.allowed, false);
  assert.ok(Math.abs(r.remainingSec - 600) < 1);
  assert.equal(env.state().session.currentVideo.id, 'abcdefghijk');
  // no length (live) → no
  r = await env.send({ type: 'openVideo', id: 'livelivelive', title: 'Live', durationSec: null });
  assert.equal(r.allowed, false);
  // progress only counts for the summary
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 5, remainingSec: 300 });
  await env.send({ type: 'progress', videoId: 'zzzzzzzzzzz', seconds: 5, remainingSec: 300 });
  const s = env.state().session;
  assert.equal(s.watched.abcdefghijk.watchedSec, 5);
  assert.equal(s.watched.zzzzzzzzzzz, undefined);
  assert.equal(s.endsAt, s.startedAt + 15 * MIN);
});

test('videoEnded: back to the browse page, wrap-up if too little time is left', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 10, url: '/' });
  await env.send({ type: 'setBrowseUrl', url: 'https://www.youtube.com/results?search_query=minutephysics' });
  await env.send({ type: 'setBrowseUrl', url: 'https://www.youtube.com/watch?v=abcdefghijk' }); // ignored
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 180 });
  env.advance(3 * MIN);
  let r = await env.send({ type: 'videoEnded', videoId: 'abcdefghijk' });
  assert.equal(r.url, '/results?search_query=minutephysics');
  assert.equal(env.state().session.currentVideo, null);
  assert.equal(env.state().phase, 'active');

  await env.send({ type: 'openVideo', id: 'bbbbbbbbbbb', title: 'B', durationSec: 240 });
  env.advance(5 * MIN + 30000); // 1:30 left < minimum buffer + 1 min
  r = await env.send({ type: 'videoEnded', videoId: 'bbbbbbbbbbb' });
  assert.equal(r.url, undefined);
  const st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.reason, 'time');
  assert.equal(st.lock.graceOffer, null);
});

test('Time up without a playing video → lock right away, no offer', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 5, plan: 'Study' });
  const startedAt = env.state().session.startedAt;
  env.advance(5 * MIN + 1000);
  await env.fireAlarm('jf-end');
  const st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.reason, 'time');
  assert.equal(st.lock.graceOffer, null);
  assert.equal(st.lock.endedAt, startedAt + 5 * MIN);
  assert.equal(st.lock.until, startedAt + 5 * MIN + 60 * MIN);
  assert.equal(st.lock.summary.usedSec, 300);
  assert.equal(st.lock.summary.plan, 'Study');
  assert.equal(st.session, null);
  assert.equal(env.badge.text, '60m');
  assert.ok(env.alarms.get('jf-lock-end'));
  assert.equal(env.alarms.get('jf-end'), undefined);
});

test('Time up mid-video with little left → offer, grace, then lock', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 10 });
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 480 });
  env.advance(10 * MIN - 2000);
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 5, remainingSec: 194 });
  env.advance(3000);
  // progress when time runs out: recorded before housekeeping
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 1, remainingSec: 193 });
  let st = env.state();
  assert.equal(st.phase, 'locked');
  assert.deepEqual(
    { videoId: st.lock.graceOffer.videoId, remainingSec: st.lock.graceOffer.remainingSec },
    { videoId: 'abcdefghijk', remainingSec: 193 }
  );
  assert.ok(st.session, 'session is kept for the grace period');

  // wrong video → no
  assert.equal((await env.send({ type: 'acceptGrace', videoId: 'xxxxxxxxxxx' })).ok, false);
  const r = await env.send({ type: 'acceptGrace', videoId: 'abcdefghijk' });
  assert.equal(r.ok, true, r.error);
  st = env.state();
  assert.equal(st.phase, 'grace');
  assert.equal(st.session.grace.deadline, env.clock.now + (193 * 1.5 + 120) * 1000);
  assert.equal((await env.send({ type: 'openVideo', id: 'abcdefghijk' })).allowed, true);
  assert.equal((await env.send({ type: 'openVideo', id: 'ccccccccccc', durationSec: 60 })).allowed, false);

  env.advance(193000);
  await env.send({ type: 'videoEnded', videoId: 'abcdefghijk' });
  st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.graceOffer, null);
  assert.equal(st.session, null);
});

test('Grace safety net: deadline reached → lock', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 3 });
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 100 });
  env.advance(3 * MIN);
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 1, remainingSec: 60 });
  await env.send({ type: 'acceptGrace', videoId: 'abcdefghijk' });
  assert.equal(env.state().phase, 'grace');
  env.advance((60 * 1.5 + 120) * 1000 + 1);
  await env.fireAlarm('jf-end');
  assert.equal(env.state().phase, 'locked');
});

test('Time up mid-video with a lot left → lock without offer', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 10 });
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 480 });
  env.advance(10 * MIN + 500);
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 1, remainingSec: 5 * 60 }); // = graceMaxMin
  const st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.graceOffer, null);
  assert.equal((await env.send({ type: 'acceptGrace', videoId: 'abcdefghijk' })).ok, false);
});

test('Offer only with fresh progress (a paused video counts as "not playing")', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 10 });
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 480 });
  env.advance(9 * MIN);
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 5, remainingSec: 60 });
  env.advance(MIN + 1000); // no report for 61 s
  await env.fireAlarm('jf-end');
  assert.equal(env.state().lock.graceOffer, null);
});

test('graceMaxMin = 0 → never an offer', async () => {
  const env = makeEnv({ settings: { graceMaxMin: 0 } });
  await env.send({ type: 'startSession', budgetMin: 10 });
  await env.send({ type: 'openVideo', id: 'abcdefghijk', title: 'A', durationSec: 480 });
  env.advance(10 * MIN);
  await env.send({ type: 'progress', videoId: 'abcdefghijk', seconds: 1, remainingSec: 30 });
  assert.equal(env.state().lock.graceOffer, null);
});

test('Heads-up before the end: warned is set', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 10 });
  assert.equal(env.state().session.warned, false);
  env.advance(8 * MIN);
  await env.fireAlarm('jf-warn');
  assert.equal(env.state().session.warned, true);
  assert.equal(env.alarms.get('jf-warn'), undefined);
  // very short session: no heads-up
  const env2 = makeEnv();
  await env2.send({ type: 'startSession', budgetMin: 1 });
  assert.equal(env2.state().session.warned, true);
});

test('End session (manual)', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 30 });
  env.advance(7 * MIN);
  await env.send({ type: 'endSession' });
  const st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.reason, 'manual');
  assert.equal(st.lock.summary.usedSec, 420);
  assert.equal(st.lock.until, env.clock.now + 60 * MIN);
  assert.equal(st.daily.usedSec, 420);
});

test('Emergency exit: check sentence + 30 s wait in the service worker', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 30 });
  await env.send({ type: 'endSession' });
  let r = await env.send({ type: 'unlockRequest', phrase: 'I really' });
  assert.equal(r.ok, false);
  r = await env.send({ type: 'unlockConfirm' });
  assert.equal(r.ok, false);
  r = await env.send({ type: 'unlockRequest', phrase: '  i really want to keep watching YOUTUBE now. ' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.readyAt, env.clock.now + 30000);
  env.advance(10000);
  r = await env.send({ type: 'unlockConfirm' });
  assert.equal(r.ok, false);
  assert.equal(env.state().phase, 'locked');
  env.advance(20000);
  r = await env.send({ type: 'unlockConfirm' });
  assert.equal(r.ok, true, r.error);
  assert.equal(env.state().phase, 'idle');
  assert.equal(env.state().session, null);
  // in idle there is nothing to unlock
  r = await env.send({ type: 'unlockRequest', phrase: 'I really want to keep watching YouTube now' });
  assert.equal(r.ok, false);
});

test('Daily limit: sum of session durations, endsAt capped at start', async () => {
  const env = makeEnv({ settings: { dailyLimitMin: 40 } });
  await env.send({ type: 'startSession', budgetMin: 30 });
  env.advance(25 * MIN);
  await env.send({ type: 'endSession' });
  assert.equal(env.state().daily.usedSec, 25 * 60);
  env.advance(60 * MIN);
  await env.send({ type: 'getState' });
  assert.equal(env.state().phase, 'idle');

  const r = await env.send({ type: 'startSession', budgetMin: 30 });
  assert.equal(r.ok, true, r.error);
  let s = env.state().session;
  assert.equal(s.budgetSec, 15 * 60);
  assert.equal(s.endsAt, s.startedAt + 15 * MIN);
  assert.equal(s.dailyCapped, true);
  env.advance(15 * MIN);
  await env.fireAlarm('jf-end');
  let st = env.state();
  assert.equal(st.phase, 'locked');
  assert.equal(st.lock.reason, 'daily');
  assert.equal(st.daily.usedSec, 40 * 60);

  env.advance(61 * MIN);
  await env.send({ type: 'getState' });
  assert.equal(env.state().phase, 'idle');
  assert.equal((await env.send({ type: 'startSession', budgetMin: 10 })).ok, false);

  // the emergency exit lifts the daily limit for today only
  assert.equal((await env.send({ type: 'unlockRequest', phrase: 'I really want to keep watching YouTube now' })).ok, true);
  env.advance(30000);
  assert.equal((await env.send({ type: 'unlockConfirm' })).ok, true);
  st = env.state();
  assert.equal(st.dailyOverride, env.JF.todayKey());
  assert.equal((await env.send({ type: 'startSession', budgetMin: 10 })).ok, true);
  s = env.state().session;
  assert.equal(s.budgetSec, 600);
});

test('Browser restart after endsAt → locked, lock counted from endsAt', async () => {
  const env = makeEnv();
  await env.send({ type: 'startSession', budgetMin: 30 });
  const { endsAt, startedAt } = env.state().session;
  // "browser closed": first message 50 minutes later
  env.advance(50 * MIN);
  const r = await env.send({ type: 'getState' });
  assert.equal(r.state.phase, 'locked');
  assert.equal(r.state.lock.endedAt, endsAt);
  assert.equal(r.state.lock.until, endsAt + 60 * MIN);
  assert.equal(r.state.lock.graceOffer, null);
  assert.equal(r.state.lock.summary.usedSec, 1800);
  assert.equal(r.state.daily.usedSec, (endsAt - startedAt) / 1000);

  // lock has also expired → straight to idle
  const env2 = makeEnv();
  await env2.send({ type: 'startSession', budgetMin: 30 });
  env2.advance(30 * MIN + 61 * MIN);
  const r2 = await env2.send({ type: 'getState' });
  assert.equal(r2.state.phase, 'idle');
  assert.equal(r2.state.daily.usedSec, 1800);
});

test('Lock ends via alarm → idle', async () => {
  const env = makeEnv({ settings: { lockMin: 1 } });
  await env.send({ type: 'startSession', budgetMin: 5 });
  await env.send({ type: 'endSession' });
  assert.equal(env.state().phase, 'locked');
  env.advance(MIN + 500);
  await env.fireAlarm('jf-lock-end');
  assert.equal(env.state().phase, 'idle');
  assert.equal(env.badge.text, '');
  assert.equal(env.alarms.get('jf-refresh'), undefined);
});

test('Old v1 state (queue) is discarded', async () => {
  const env = makeEnv({ state: { phase: 'selecting', session: { queue: [] } } });
  const r = await env.send({ type: 'getState' });
  assert.equal(r.state.phase, 'idle');
  const unknown = await env.send({ type: 'addToQueue' });
  assert.equal(unknown, undefined);
});

/* ---------- Run ---------- */

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`  ok  ${t.name}`);
    } catch (e) {
      failed++;
      console.log(`  FAIL ${t.name}\n       ${(e && e.stack) || e}`);
    }
  }
  console.log(failed ? `\n${failed} of ${tests.length} tests failed` : `\nAll ${tests.length} tests passed`);
  process.exit(failed ? 1 : 0);
})();
