'use strict';

const { spawnSync } = require('node:child_process');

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

module.exports = { runPlan };
