'use strict';

const { normalizeAction } = require('../actions');
const { linuxCommand } = require('./linux');
const { macosCommand } = require('./macos');
const { windowsCommand } = require('./windows');

const BUILDERS = {
  linux: linuxCommand,
  darwin: macosCommand,
  win32: windowsCommand,
};

function quoteArg(arg) {
  const s = String(arg);
  if (/^[A-Za-z0-9_@%+=:,.\/-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function formatCommand(argv) {
  return argv.map(quoteArg).join(' ');
}

/**
 * Build a full execution plan for an action on a platform.
 * opts: { platform, delaySec, message, force, sudoMode: 'auto'|'always'|'never',
 *         isRoot, env }
 * sudoMode 'auto' prefixes `sudo` only when the command needs root and
 * the current user is not root (never on Windows).
 */
function buildPlan(actionInput, opts = {}) {
  const action = normalizeAction(actionInput);
  const platform = opts.platform || process.platform;
  const builder = BUILDERS[platform];
  if (!builder) {
    throw new Error(
      `Unsupported platform "${platform}". shutpc supports Linux, macOS and Windows; on other systems run your OS shutdown command directly.`
    );
  }
  const delaySec = Math.max(0, Math.round(opts.delaySec || 0));
  const now = opts.now ? new Date(opts.now) : new Date();
  const targetDate = new Date(now.getTime() + delaySec * 1000);
  const built = builder(action, {
    delaySec,
    message: opts.message || '',
    force: Boolean(opts.force),
    env: opts.env || process.env,
    now,
    targetDate,
  });

  const sudoMode = opts.sudoMode || 'auto';
  const isRoot =
    opts.isRoot !== undefined
      ? Boolean(opts.isRoot)
      : typeof process.getuid === 'function'
        ? process.getuid() === 0
        : false;

  let argv = built.argv;
  let usedSudo = false;
  if (argv && platform !== 'win32' && !isRoot) {
    if (sudoMode === 'always' || (sudoMode === 'auto' && built.sudo)) {
      argv = ['sudo', ...argv];
      usedSudo = true;
    }
  }

  return {
    action,
    platform,
    delaySec,
    message: opts.message || '',
    force: Boolean(opts.force),
    needsSudo: Boolean(built.sudo),
    usedSudo,
    argv,
    displayCommand: argv ? formatCommand(argv) : null,
    note: built.note || '',
  };
}

module.exports = { BUILDERS, buildPlan, quoteArg, formatCommand };
