'use strict';

const UNIT_SECONDS = {
  ms: 0.001,
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  m: 60,
  min: 60,
  mins: 60,
  minute: 60,
  minutes: 60,
  h: 3600,
  hr: 3600,
  hrs: 3600,
  hour: 3600,
  hours: 3600,
  d: 86400,
  day: 86400,
  days: 86400,
  w: 604800,
  week: 604800,
  weeks: 604800,
};

/**
 * Parse a duration into whole seconds.
 *
 * Accepts numbers (interpreted in `defaultUnit`) and strings such as
 * "90m", "1.5h", "2h30m", "5400s", "1:30" (h:mm), or a bare number.
 * A bare number uses `defaultUnit` — minutes for `--in` (mirroring
 * `shutdown +90`), seconds for `--delay`.
 */
function parseDuration(input, defaultUnit = 's') {
  if (UNIT_SECONDS[defaultUnit] === undefined) {
    throw new Error(`Unknown default time unit "${defaultUnit}" (use s, m, h or d)`);
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) {
      throw new Error(`Duration must be a non-negative number, got ${input}`);
    }
    return Math.round(input * UNIT_SECONDS[defaultUnit]);
  }
  if (typeof input !== 'string' || !input.trim()) {
    throw new TypeError('Duration must be a non-empty string like "90m", "1.5h" or "5400s"');
  }

  const str = input.trim().toLowerCase();

  // ISO 8601 duration: PT1H30M, P1DT2H, PT90M, ...
  const iso = str.match(/^p(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/);
  if (str.startsWith('p') && iso && (iso[1] || iso[2] || iso[3] || iso[4])) {
    return Math.round(
      (parseFloat(iso[1] || 0) * 86400) +
        (parseFloat(iso[2] || 0) * 3600) +
        (parseFloat(iso[3] || 0) * 60) +
        parseFloat(iso[4] || 0)
    );
  }

  const clock = str.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (clock) {
    return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] || 0);
  }

  if (/^\d+(?:\.\d+)?$/.test(str)) {
    return Math.round(parseFloat(str) * UNIT_SECONDS[defaultUnit]);
  }

  let total = 0;
  let found = false;
  let lastIndex = 0;
  for (const match of str.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)?/g)) {
    const gap = str.slice(lastIndex, match.index);
    if (!/^[\s,]*$/.test(gap)) {
      throw new Error(`Could not parse duration "${input}" (try "90m", "1.5h" or "5400s")`);
    }
    const unit = match[2];
    let multiplier;
    if (!unit) {
      multiplier = UNIT_SECONDS[defaultUnit];
    } else if (UNIT_SECONDS[unit] !== undefined) {
      multiplier = UNIT_SECONDS[unit];
    } else {
      throw new Error(`Unknown time unit "${unit}" in "${input}" (use s, m, h, d or w)`);
    }
    total += parseFloat(match[1]) * multiplier;
    found = true;
    lastIndex = match.index + match[0].length;
  }
  if (!found || str.slice(lastIndex).trim() !== '') {
    throw new Error(`Could not parse duration "${input}" (try "90m", "1.5h" or "5400s")`);
  }
  return Math.round(total);
}

function parseClockTime(str, base) {
  const m = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = Number(m[3] || 0);
  if (hour > 23 || minute > 59 || second > 59) {
    throw new Error(`Invalid time of day "${str}" (use HH:MM, 00:00-23:59)`);
  }
  const date = new Date(base);
  date.setHours(hour, minute, second, 0);
  return date;
}

/**
 * Parse `--at` values: "HH:MM" (today, or tomorrow if already past),
 * "tomorrow", "tomorrow HH:MM", "now", or a full ISO datetime
 * (which must be in the future).
 */
function parseAt(input, now = new Date()) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) throw new Error('Invalid date');
    return new Date(input.getTime());
  }
  if (typeof input !== 'string' || !input.trim()) {
    throw new TypeError('--at needs a value like "23:30", "tomorrow 07:00" or an ISO datetime');
  }
  const str = input.trim().toLowerCase();

  if (str === 'now') return new Date(now.getTime());

  const tomorrow = str.match(/^tomorrow(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/);
  if (tomorrow) {
    const base = new Date(now);
    base.setDate(base.getDate() + 1);
    if (!tomorrow[1]) {
      base.setHours(0, 0, 0, 0);
      return base;
    }
    return parseClockTime(tomorrow[1], base);
  }

  const clockOnly = parseClockTime(str, now);
  if (clockOnly) {
    if (clockOnly.getTime() <= now.getTime()) clockOnly.setDate(clockOnly.getDate() + 1);
    return clockOnly;
  }

  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Could not parse --at value "${input}" (try "23:30" or "2026-12-25T07:00")`);
  }
  if (parsed.getTime() <= now.getTime()) {
    throw new Error(`--at value "${input}" is in the past`);
  }
  return parsed;
}

function secondsUntil(target, now = new Date()) {
  return Math.max(0, Math.round((target.getTime() - now.getTime()) / 1000));
}

function formatDuration(totalSeconds) {
  let rest = Math.max(0, Math.round(totalSeconds));
  if (rest === 0) return 'now';
  const parts = [];
  for (const [unit, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]) {
    const value = Math.floor(rest / size);
    if (value > 0) {
      parts.push(`${value}${unit}`);
      rest -= value * size;
    }
  }
  return parts.join(' ');
}

function formatClock(date, now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const today = now;
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  return sameDay ? time : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}

module.exports = {
  UNIT_SECONDS,
  parseDuration,
  parseAt,
  secondsUntil,
  formatDuration,
  formatClock,
};
