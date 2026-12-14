'use strict';

const { spawnSync, spawn } = require('node:child_process');

/**
 * Execute a plan built by buildPlan(). Never uses a shell, so messages
 * and arguments cannot inject commands. Returns the child exit status.
 */
function runPlan(plan, { dryRun = false } = {}) {
  if (!plan.argv) return { status: 0, executed: false, informational: true };
  if (dryRun) return { status: 0, executed: false, dryRun: true };

  const result = spawnSync(plan.argv[0], plan.argv.slice(1), {
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) {
    throw new Error(`Could not run "${plan.displayCommand}": ${result.error.message}`);
  }
  return {
    status: typeof result.status === 'number' ? result.status : 1,
    executed: true,
    signal: result.signal || null,
  };
}

/**
 * Start a plan's command asynchronously (used by timed `awake` holds,
 * which must keep the inhibitor/caffeinate process alive while shutpc
 * shows its countdown). Still no shell: argv array only.
 */
function spawnPlan(plan) {
  if (!plan.argv) throw new Error('This plan has no command to run (informational only).');
  return spawn(plan.argv[0], plan.argv.slice(1), { stdio: 'inherit', shell: false });
}

module.exports = { runPlan, spawnPlan };
