'use strict';

const { formatDuration, formatClock } = require('./parseTime');

const PRESETS = ['human', 'clock', 'seconds', 'iso8601', 'target', 'verbose'];
const TEMPLATE_TOKENS = ['d', 'H', 'M', 'S', 'h', 'm', 's', 'T', 't', 'D', '%'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatVerbose(totalSeconds) {
  let rest = Math.max(0, Math.round(totalSeconds));
  if (rest === 0) return 'now';
  const parts = [];
  for (const [size, one, many] of [
    [86400, 'day', 'days'],
    [3600, 'hour', 'hours'],
    [60, 'minute', 'minutes'],
    [1, 'second', 'seconds'],
  ]) {
    const value = Math.floor(rest / size);
    if (value > 0) {
      parts.push(`${value} ${value === 1 ? one : many}`);
      rest -= value * size;
    }
  }
  return parts.join(' ');
}

function formatIso8601(totalSeconds) {
  let rest = Math.max(0, Math.round(totalSeconds));
  if (rest === 0) return 'PT0S';
  const days = Math.floor(rest / 86400);
  rest -= days * 86400;
  const hours = Math.floor(rest / 3600);
  rest -= hours * 3600;
  const minutes = Math.floor(rest / 60);
  const seconds = rest - minutes * 60;
  let out = 'P';
  if (days) out += `${days}D`;
  out += 'T';
  if (hours) out += `${hours}H`;
  if (minutes) out += `${minutes}M`;
  if (seconds || (!hours && !minutes)) out += `${seconds}S`;
  return out;
}

function formatClockRemaining(totalSeconds) {
  const rest = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(rest / 3600);
  const minutes = Math.floor((rest % 3600) / 60);
  const seconds = rest % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

/**
 * Validate a user format. Accepts a preset name ('human', 'clock',
 * 'seconds', 'iso8601', 'target', 'verbose') or a template containing
 * %-tokens: %d days %H hours %M minutes %S seconds (components),
 * %h total hours %m total minutes %s total seconds,
 * %T target HH:MM:SS, %t target HH:MM, %D target YYYY-MM-DD, %% %.
 * Any other text is printed literally, so "T-minus %M:%S left" works.
 */
function resolveFormat(fmt) {
  if (fmt === undefined || fmt === null || fmt === '') return 'human';
  if (typeof fmt !== 'string') throw new TypeError('--format must be a string');
  const value = fmt.trim();
  if (PRESETS.includes(value.toLowerCase())) return value.toLowerCase();
  // Validate template tokens.
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '%') {
      const token = value[i + 1];
      if (token === undefined || !TEMPLATE_TOKENS.includes(token)) {
        throw new Error(
          `Unknown format token "%${token || ''}" in "${fmt}". ` +
            `Tokens: ${TEMPLATE_TOKENS.map((t) => '%' + t).join(' ')}. ` +
            `Presets: ${PRESETS.join(', ')}`
        );
      }
      i++;
    }
  }
  return value;
}

function isPreset(fmt) {
  return PRESETS.includes(String(fmt).toLowerCase());
}

/**
 * Render a remaining-seconds value (+ its target Date) in the given
 * preset or template. `fmt` is passed through resolveFormat first by
 * callers that accept raw user input; already-resolved values pass too.
 */
function formatCountdown(totalSeconds, targetDate, fmt = 'human', now = undefined) {
  const resolved = resolveFormat(fmt);
  const total = Math.max(0, Math.round(totalSeconds));
  const target = targetDate instanceof Date ? targetDate : new Date();

  switch (resolved) {
    case 'human':
      return formatDuration(total);
    case 'clock':
      return formatClockRemaining(total);
    case 'seconds':
      return String(total);
    case 'iso8601':
      return formatIso8601(total);
    case 'verbose':
      return formatVerbose(total);
    case 'target':
      return formatClock(target, now);
    default:
      break;
  }

  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const values = {
    d: String(days),
    H: pad2(hours),
    M: pad2(minutes),
    S: pad2(seconds),
    h: String(Math.floor(total / 3600)),
    m: String(Math.floor(total / 60)),
    s: String(total),
    T: `${pad2(target.getHours())}:${pad2(target.getMinutes())}:${pad2(target.getSeconds())}`,
    t: `${pad2(target.getHours())}:${pad2(target.getMinutes())}`,
    D: `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}`,
    '%': '%',
  };
  return resolved.replace(/%([dHMShmsTtD%])/g, (_, token) => values[token]);
}

module.exports = {
  PRESETS,
  TEMPLATE_TOKENS,
  resolveFormat,
  isPreset,
  formatCountdown,
  formatVerbose,
  formatIso8601,
  formatClockRemaining,
};
