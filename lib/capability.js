'use strict';

const { spawnSync } = require('node:child_process');

const PROP_BY_ACTION = {
  shutdown: 'CanPowerOff',
  halt: 'CanPowerOff',
  reboot: 'CanReboot',
  suspend: 'CanSuspend',
  hibernate: 'CanHibernate',
  'hybrid-sleep': 'CanHybridSleep',
};

const ALL_PROPS = ['CanPowerOff', 'CanReboot', 'CanSuspend', 'CanHibernate', 'CanHybridSleep'];

function parseSessionProps(stdout) {
  const props = Object.create(null);
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq > 0) props[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return props;
}

function runLoginctl(props, { env, spawnImpl }) {
  const session = env.XDG_SESSION_ID || 'self';
  const args = ['show-session', session];
  for (const prop of props) args.push('-p', prop);
  const result = spawnImpl('loginctl', args, { encoding: 'utf8', timeout: 3000, shell: false });
  if (!result || result.status !== 0) return null;
  return parseSessionProps(result.stdout);
}

/**
 * Probe whether the current Linux/logind session may perform `action`
 * WITHOUT sudo. logind answers per-action capabilities:
 *   yes       allowed unprivileged (e.g. many desktop sessions)
 *   challenge allowed after polkit authentication (password prompt)
 *   na        not allowed unprivileged — root/sudo required
 *   unknown   could not probe (no session, ssh/tmux outside a session…)
 * macOS has no such path: shutdown/pmset always require root.
 * Windows needs no elevation for shutdown.
 * Read-only: spawns only `loginctl show-session -p …`.
 */
function probeCapability(action, { platform = process.platform, env = process.env, spawnImpl = spawnSync } = {}) {
  if (platform === 'win32') {
    return { platform, action, property: null, level: 'none', detail: 'No elevation needed in a Windows session.' };
  }
  if (platform === 'darwin') {
    return { platform, action, property: null, level: 'root-required', detail: 'macOS shutdown always requires root (sudo).' };
  }
  if (platform !== 'linux') {
    return { platform, action, property: null, level: 'unknown', detail: `Unsupported platform "${platform}".` };
  }
  const property = PROP_BY_ACTION[action] || null;
  if (!property) {
    return { platform, action, property: null, level: 'none', detail: 'This action needs no privilege beyond your own session.' };
  }
  let props = null;
  try {
    props = runLoginctl([property], { env, spawnImpl });
  } catch {
    props = null;
  }
  const level = props && ALL_PROPS.includes(property) && props[property] ? props[property] : 'unknown';
  const details = {
    yes: `logind allows it without sudo (${property}=yes).`,
    challenge: `logind requires authentication (${property}=challenge) — sudo or a polkit password prompt.`,
    na: `logind denies it unprivileged (${property}=na) — sudo required.`,
    unknown: 'Could not probe logind (no session here?) — defaulting to sudo.',
  };
  return { platform, action, property, level, detail: details[level] || details.unknown };
}

/** All logind Can* capabilities for the current session (Linux only). */
function probeSessionCapabilities({ platform = process.platform, env = process.env, spawnImpl = spawnSync } = {}) {
  if (platform !== 'linux') return null;
  let props = null;
  try {
    props = runLoginctl(ALL_PROPS, { env, spawnImpl });
  } catch {
    props = null;
  }
  const out = {};
  for (const prop of ALL_PROPS) out[prop] = props && props[prop] ? props[prop] : 'unknown';
  return out;
}

/** Human one-liner explaining the privilege path a plan will take. */
function describePrivilege(plan, capability) {
  if (!plan || plan.platform === 'win32') return 'none (your Windows session)';
  if (!plan.needsSudo) return 'none needed';
  if (plan.usedSudo) {
    if (plan.platform === 'darwin') return 'sudo (required on macOS)';
    if (capability && capability.level === 'na') return 'sudo (logind denies this unprivileged)';
    if (capability && capability.level === 'challenge') return 'sudo (logind would ask for a password)';
    return 'sudo';
  }
  if (capability && capability.level === 'yes') return `none — logind allows it (${capability.property}=yes)`;
  if (capability && capability.level === 'challenge') return 'none — logind/polkit authentication';
  return 'none';
}

module.exports = { PROP_BY_ACTION, ALL_PROPS, parseSessionProps, probeCapability, probeSessionCapabilities, describePrivilege };
