'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveFormat, formatCountdown } = require('../lib/format');
const { runCountdown } = require('../lib/countdown');

const target = new Date(2026, 11, 14, 3, 57, 9);

test('preset formats', () => {
  assert.equal(formatCountdown(5400, target, 'human'), '1h 30m');
  assert.equal(formatCountdown(5400, target, 'clock'), '01:30:00');
  assert.equal(formatCountdown(5400, target, 'seconds'), '5400');
  assert.equal(formatCountdown(5400, target, 'iso8601'), 'PT1H30M');
  assert.equal(formatCountdown(5400, target, 'verbose'), '1 hour 30 minutes');
  // 'target' shows HH:MM when the firing time is "today" relative to `now`,
  // and prefixes the date otherwise — pass `now` explicitly so the test does
  // not depend on the date it happens to run on (this flaked in CI once).
  assert.equal(formatCountdown(5400, target, 'target', new Date(2026, 11, 14, 2, 0, 0)), '03:57');
  assert.equal(formatCountdown(5400, target, 'target', new Date(2026, 11, 13, 2, 0, 0)), '2026-12-14 03:57');
  assert.equal(formatCountdown(0, target, 'clock'), '00:00:00');
});

test('template formats with user text and component/total tokens', () => {
  assert.equal(formatCountdown(5400, target, 'T-minus %h:%M:%S fires %t'), 'T-minus 1:30:00 fires 03:57');
  assert.equal(formatCountdown(90061, target, '%d|%H|%M|%S|%h|%m|%s'), '1|01|01|01|25|1501|90061');
  assert.equal(formatCountdown(60, target, '%D %T %%'), '2026-12-14 03:57:09 %');
});

test('unknown format tokens are rejected, presets pass through', () => {
  assert.throws(() => resolveFormat('%Q'), /Unknown format token/);
  assert.equal(resolveFormat('CLOCK'), 'clock');
  assert.equal(resolveFormat(undefined), 'human');
});

test('runCountdown ticks down to zero with an injected clock', async () => {
  const start = new Date(2026, 11, 14, 2, 30, 0).getTime();
  let fakeNow = start;
  const tickTarget = new Date(start + 3000);
  const seen = [];
  await runCountdown({
    target: tickTarget,
    format: 'clock',
    intervalMs: 1000,
    now: () => fakeNow,
    wait: async (ms) => {
      fakeNow += ms;
    },
    onTick: (remaining, rendered) => seen.push([remaining, rendered]),
  });
  assert.deepEqual(seen, [
    [3, '00:00:03'],
    [2, '00:00:02'],
    [1, '00:00:01'],
    [0, '00:00:00'],
  ]);
});

test('runCountdown rejects when cancelled and never reaches zero', async () => {
  const start = Date.now();
  let fakeNow = start;
  let waits = 0;
  await assert.rejects(
    runCountdown({
      target: new Date(start + 60000),
      intervalMs: 1000,
      now: () => fakeNow,
      wait: async (ms) => {
        fakeNow += ms;
        waits++;
      },
      isCancelled: () => waits >= 2,
    }),
    (err) => err.code === 'PCNAP_COUNTDOWN_CANCELLED'
  );
});
