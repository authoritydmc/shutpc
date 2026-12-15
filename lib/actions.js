'use strict';

const ACTION_ALIASES = {
  shutdown: 'shutdown',
  off: 'shutdown',
  poweroff: 'shutdown',
  'power-off': 'shutdown',
  power_off: 'shutdown',
  reboot: 'reboot',
  restart: 'reboot',
  halt: 'halt',
  suspend: 'suspend',
  sleep: 'suspend',
  standby: 'suspend',
  hibernate: 'hibernate',
  'hybrid-sleep': 'hybrid-sleep',
  hybrid_sleep: 'hybrid-sleep',
  hybridsleep: 'hybrid-sleep',
  logoff: 'logoff',
  logout: 'logoff',
  'log-out': 'logoff',
  signout: 'logoff',
  'sign-out': 'logoff',
  lock: 'lock',
  awake: 'awake',
  caffeine: 'awake',
  'keep-awake': 'awake',
  keepawake: 'awake',
  'stay-awake': 'awake',
  abort: 'abort',
  cancel: 'abort',
  stop: 'abort',
  status: 'status',
  timer: 'status',
  timers: 'status',
  check: 'status',
};

const CANONICAL_ACTIONS = [
  'shutdown',
  'reboot',
  'halt',
  'suspend',
  'hibernate',
  'hybrid-sleep',
  'logoff',
  'lock',
  'awake',
  'abort',
  'status',
];

function normalizeAction(input) {
  if (typeof input !== 'string') {
    throw new TypeError(`Unknown action "${input}". Use one of: ${CANONICAL_ACTIONS.join(', ')}`);
  }
  const canonical = ACTION_ALIASES[input.trim().toLowerCase()];
  if (!canonical) {
    throw new Error(
      `Unknown action "${input}". Use one of: ${CANONICAL_ACTIONS.join(', ')} (aliases: off, poweroff, restart, sleep, logout, cancel, timer)`
    );
  }
  return canonical;
}

module.exports = { ACTION_ALIASES, CANONICAL_ACTIONS, normalizeAction };
