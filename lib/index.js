'use strict';

const { normalizeAction, ACTION_ALIASES, CANONICAL_ACTIONS } = require('./actions');
const { parseDuration, parseAt, secondsUntil, formatDuration, formatClock } = require('./parseTime');
const { resolveFormat, formatCountdown } = require('./format');
const { buildPlan } = require('./platforms');
const { runPlan } = require('./execute');
const { runCountdown } = require('./countdown');
const { diagnose } = require('./doctor');
const { probeCapability, probeSessionCapabilities, describePrivilege } = require('./capability');
const { generateCompletions } = require('./completions');

function resolveDelay(opts = {}) {
  const specified = ['in', 'at', 'delaySec', 'delay'].filter((k) => opts[k] !== undefined);
  if (specified.length > 1) {
    throw new Error('Give only one of --in, --at or --delay');
  }
  const now = opts.now ? new Date(opts.now) : new Date();
  if (opts.at !== undefined) {
    const target = parseAt(opts.at, now);
    return { delaySec: secondsUntil(target, now), target };
  }
  if (opts.in !== undefined) {
    const delaySec = parseDuration(opts.in, 'm');
    return { delaySec, target: new Date(now.getTime() + delaySec * 1000) };
  }
  if (opts.delay !== undefined) {
    const delaySec = parseDuration(opts.delay, 's');
    return { delaySec, target: new Date(now.getTime() + delaySec * 1000) };
  }
  if (opts.delaySec !== undefined) {
    const delaySec = parseDuration(opts.delaySec, 's');
    return { delaySec, target: new Date(now.getTime() + delaySec * 1000) };
  }
  return { delaySec: 0, target: now };
}

/**
 * Programmatic API:
 *   const { schedule } = require('shutpc');
 *   schedule('shutdown', { in: '90m', dryRun: true });
 *   await schedule('sleep', { in: '30m', countdown: true, format: 'clock', onTick });
 * With countdown:true shutpc itself waits (keeping the terminal open)
 * and runs the immediate form of the command at zero.
 */
async function schedule(actionInput, opts = {}) {
  const action = normalizeAction(actionInput);
  const { delaySec, target } = resolveDelay(opts);
  const format = resolveFormat(opts.format);

  if (opts.countdown && (action === 'abort' || action === 'status')) {
    throw new Error(`--countdown does not apply to "${action}"`);
  }

  if (opts.countdown && !opts.dryRun) {
    const immediate = buildPlan(action, { ...opts, delaySec: 0 });
    await runCountdown({
      target,
      format,
      onTick: opts.onTick,
      isCancelled: opts.isCancelled,
    });
    const result = runPlan(immediate);
    return { plan: immediate, scheduledPlan: null, delaySec, target, format, countdown: true, ...result };
  }

  const plan = buildPlan(action, { ...opts, delaySec });
  const result = runPlan(plan, { dryRun: Boolean(opts.dryRun) });
  return { plan, delaySec, target, format, countdown: Boolean(opts.countdown), ...result };
}

async function abort(opts = {}) {
  return schedule('abort', { ...opts, delaySec: 0 });
}

module.exports = {
  // actions
  normalizeAction,
  ACTION_ALIASES,
  CANONICAL_ACTIONS,
  // time
  parseDuration,
  parseAt,
  secondsUntil,
  formatDuration,
  formatClock,
  resolveDelay,
  // format / countdown
  resolveFormat,
  formatCountdown,
  runCountdown,
  // plans
  buildPlan,
  runPlan,
  schedule,
  abort,
  // diagnostics & shell completions
  diagnose,
  probeCapability,
  probeSessionCapabilities,
  describePrivilege,
  generateCompletions,
};
