'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseDuration, parseAt, formatDuration, secondsUntil } = require('../lib/parseTime');

test('smart duration inputs all convert to the same seconds', () => {
  assert.equal(parseDuration('90m'), 5400);
  assert.equal(parseDuration('1.5h'), 5400);
  assert.equal(parseDuration('1h30m'), 5400);
  assert.equal(parseDuration('1h 30m'), 5400);
  assert.equal(parseDuration('1 hour 30 minutes'), 5400);
  assert.equal(parseDuration('5400s'), 5400);
  assert.equal(parseDuration('PT1H30M'), 5400);
  assert.equal(parseDuration('1:30'), 5400);
  assert.equal(parseDuration('90', 'm'), 5400);
  assert.equal(parseDuration('5400', 's'), 5400);
  assert.equal(parseDuration(5400, 's'), 5400);
});

test('user inputs like 3400s convert canonically', () => {
  assert.equal(parseDuration('3400s'), 3400);
  assert.equal(formatDuration(parseDuration('3400s')), '56m 40s');
  assert.equal(formatDuration(parseDuration('90m')), '1h 30m');
  assert.equal(formatDuration(parseDuration('1h')), '1h');
  assert.equal(formatDuration(0), 'now');
  assert.equal(formatDuration(90061), '1d 1h 1m 1s');
});

test('invalid durations throw', () => {
  assert.throws(() => parseDuration(''), TypeError);
  assert.throws(() => parseDuration('soon'), /Unknown time unit|Could not parse/);
  assert.throws(() => parseDuration('-5m'), /Could not parse/);
  assert.throws(() => parseDuration('5x'), /Unknown time unit/);
});

test('--at clock times roll to tomorrow when already past', () => {
  const now = new Date(2026, 11, 14, 2, 30, 0);
  const futureToday = parseAt('03:57', now);
  assert.equal(futureToday.getDate(), 14);
  assert.equal(futureToday.getHours(), 3);
  const tomorrow = parseAt('01:00', now);
  assert.equal(tomorrow.getDate(), 15);
  assert.equal(secondsUntil(futureToday, now), 87 * 60);
});

test('--at tomorrow and ISO datetimes', () => {
  const now = new Date(2026, 11, 14, 2, 30, 0);
  const t = parseAt('tomorrow 07:00', now);
  assert.equal(t.getDate(), 15);
  assert.equal(t.getHours(), 7);
  assert.throws(() => parseAt('2020-01-01T00:00:00', now), /in the past/);
  assert.throws(() => parseAt('25:99', now), /Invalid time of day/);
});
