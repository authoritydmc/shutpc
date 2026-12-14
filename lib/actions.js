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
  caffeine: 'caffeine',
  'keep-awake': 'caffeine',
  keepawake: 'caffeine',
  awake: 'caffeine',
  'stay-awake': 'caffeine',
  abort: 'abort',
  cancel: 'abort',
  stop: 'abort',
  status: 'status',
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
  'caffeine',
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
      `Unknown action "${input}". Use one of: ${CANONICAL_ACTIONS.join(', ')} (aliases: off, poweroff, restart, sleep, logout, cancel)`
    );
  }
  return canonical;
}

module.exports = { ACTION_ALIASES, CANONICAL_ACTIONS, normalizeAction };
