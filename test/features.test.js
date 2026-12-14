'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { parseSessionProps, probeCapability, describePrivilege } = require('../lib/capability');

const BIN = path.join(__dirname, '..', 'bin', 'pcnap.js');

function run(args) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', input: '' });
}

test('verbal routes: in <time> and at <time>', () => {
  const inn = run(['in', '90m', '--dry-run', '--no-sudo']);
  assert.equal(inn.status, 0, inn.stderr);
  assert.match(inn.stdout, /in 1h 30m/);
  const at = run(['at', '23:30', '--dry-run', '--no-sudo']);
  assert.equal(at.status, 0, at.stderr);
  assert.match(at.stdout, /shutdown — in /);
  assert.match(at.stdout, /23:30/);
  const afterAction = run(['shutdown', 'in', '90m', '--dry-run', '--no-sudo']);
  assert.equal(afterAction.status, 0, afterAction.stderr);
  assert.match(afterAction.stdout, /in 1h 30m/);
});

test('--json prints one machine-readable plan', () => {
  const r = run(['shutdown', '--in', '90m', '--dry-run', '--no-sudo', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const plan = JSON.parse(r.stdout);
  assert.equal(plan.tool, 'shutpc');
  assert.equal(plan.action, 'shutdown');
  assert.equal(plan.delaySec, 5400);
  assert.equal(plan.formattedDelay, '1h 30m');
  assert.equal(plan.dryRun, true);
  assert.equal(plan.executed, false);
  assert.ok(Array.isArray(plan.argv) && plan.argv.length > 0);
  assert.match(plan.target, /^\d{4}-\d{2}-\d{2}T/);
});

test('awake dry-run shows the OS keep-awake command (caffeine is an alias)', () => {
  const r = run(['awake', '--in', '2h', '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /awake — keep awake for 2h/);
  const alias = run(['caffeine', '--in', '2h', '--dry-run']);
  assert.equal(alias.status, 0, alias.stderr);
  assert.match(alias.stdout, /awake — keep awake for 2h/);
  const frag =
    process.platform === 'win32' ? 'SetThreadExecutionState' : process.platform === 'darwin' ? 'caffeinate -d -i -t 7200' : 'systemd-inhibit';
  assert.ok(r.stdout.includes(frag), r.stdout);
});

test('timed awake hold runs a visible countdown and releases (real, 1s)', () => {
  // Safe on every OS: holds the machine awake for ~1s, then releases.
  // --countdown forces the ticking path even when stdout is a pipe.
  const r = run(['awake', '--in', '1s', '--countdown']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /left — awake until/);
  assert.match(r.stdout, /awake hold finished/);
});

test('doctor --json reports platform, tools and capabilities', () => {
  const r = run(['doctor', '--json']);
  assert.ok(r.status === 0 || r.status === 1, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.tool, 'shutpc');
  assert.equal(report.platform, process.platform);
  assert.ok(Array.isArray(report.tools) && report.tools.length > 0);
  for (const tool of report.tools) {
    assert.equal(typeof tool.found, 'boolean');
    assert.ok(tool.name);
  }
  if (process.platform === 'linux') assert.ok(report.capabilities && 'CanPowerOff' in report.capabilities);
});

test('completions for every shell', () => {
  const markers = {
    bash: 'complete -F _shutpc',
    zsh: '#compdef shutpc',
    fish: 'complete -c $cmd',
    powershell: 'Register-ArgumentCompleter',
  };
  for (const [shell, marker] of Object.entries(markers)) {
    const r = run(['completions', shell]);
    assert.equal(r.status, 0, `${shell}: ${r.stderr}`);
    assert.ok(r.stdout.includes(marker), `${shell} marker missing`);
    assert.match(r.stdout, /shutdown/);
    assert.match(r.stdout, /countdown/);
  }
  assert.equal(run(['completions', 'tcsh']).status, 2);
  assert.equal(run(['completions']).status, 2);
});

test('man page is bundled and covers the essentials', () => {
  const man = fs.readFileSync(path.join(__dirname, '..', 'man', 'shutpc.1'), 'utf8');
  assert.match(man, /^\.TH SHUTPC 1 /m);
  for (const section of ['NAME', 'SYNOPSIS', 'DESCRIPTION', 'ACTIONS', 'TIME ARGUMENTS', 'OPTIONS', 'EXAMPLES', 'EXIT STATUS', 'PRIVILEGE', 'SEE ALSO']) {
    assert.ok(man.includes(`.SH ${section}`), `${section} section missing`);
  }
  assert.match(man, /caffeine/);
  assert.match(man, /countdown/);
  assert.match(man, /doctor/);
});

test('logind capability parsing and probing (injected spawn)', () => {
  assert.deepEqual({ ...parseSessionProps('CanPowerOff=yes\nCanReboot=challenge\n') }, {
    CanPowerOff: 'yes',
    CanReboot: 'challenge',
  });
  const fakeSpawn = (stdout) => () => ({ status: 0, stdout });
  assert.equal(probeCapability('shutdown', { platform: 'linux', spawnImpl: fakeSpawn('CanPowerOff=yes\n') }).level, 'yes');
  assert.equal(probeCapability('shutdown', { platform: 'linux', spawnImpl: fakeSpawn('CanPowerOff=challenge\n') }).level, 'challenge');
  assert.equal(probeCapability('reboot', { platform: 'linux', spawnImpl: fakeSpawn('CanReboot=na\n') }).level, 'na');
  assert.equal(
    probeCapability('shutdown', { platform: 'linux', spawnImpl: () => ({ status: 1, stdout: '' }) }).level,
    'unknown'
  );
  assert.equal(probeCapability('shutdown', { platform: 'darwin' }).level, 'root-required');
  assert.equal(probeCapability('lock', { platform: 'linux', spawnImpl: fakeSpawn('') }).level, 'none');
});

test('describePrivilege explains the sudo story per OS', () => {
  assert.match(
    describePrivilege({ platform: 'linux', needsSudo: true, usedSudo: false }, { level: 'yes', property: 'CanPowerOff' }),
    /logind allows/
  );
  assert.match(describePrivilege({ platform: 'linux', needsSudo: true, usedSudo: true }, { level: 'challenge' }), /sudo/);
  assert.match(describePrivilege({ platform: 'darwin', needsSudo: true, usedSudo: true }, null), /macOS/);
  assert.match(describePrivilege({ platform: 'win32', needsSudo: false, usedSudo: false }, null), /Windows/);
});
