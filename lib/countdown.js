'use strict';

const { formatCountdown } = require('./format');

class CountdownCancelledError extends Error {
  constructor() {
    super('Countdown cancelled');
    this.name = 'CountdownCancelledError';
    this.code = 'PCNAP_COUNTDOWN_CANCELLED';
  }
}

/**
 * Tick until `target` is reached. Calls onTick(remainingSeconds,
 * formatted) immediately, then on every interval, then once with 0.
 * `now`, `wait` and `isCancelled` are injectable for tests.
 * Rejects with CountdownCancelledError if isCancelled() turns true
 * while waiting (the CLI wires this to Ctrl-C / SIGINT).
 */
async function runCountdown({
  target,
  format = 'human',
  intervalMs = 1000,
  onTick = () => {},
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  isCancelled = () => false,
} = {}) {
  if (!(target instanceof Date) || Number.isNaN(target.getTime())) {
    throw new TypeError('runCountdown needs a valid target Date');
  }
  for (;;) {
    if (isCancelled()) throw new CountdownCancelledError();
    const remaining = Math.max(0, Math.round((target.getTime() - now()) / 1000));
    onTick(remaining, formatCountdown(remaining, target, format));
    if (remaining === 0) return;
    if (isCancelled()) throw new CountdownCancelledError();
    await wait(Math.min(intervalMs, remaining * 1000));
  }
}

module.exports = { runCountdown, CountdownCancelledError };
