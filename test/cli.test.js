'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'pcnap.js');

function run(args) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', input: '' });
}

function expectedShutdown90() {
  return process.platform === 'win32' ? '/s /t 5400' : 'shutdown -h +90';
}

test('--help and --version', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /shutpc.*shutdown/s);
  assert.match(help.stdout, /--countdown/);
  assert.match(help.stdout, /caffeine/);
  const ver = run(['--version']);
  assert.equal(ver.status, 0);
  const { version } = require('../package.json');
  assert.match(ver.stdout, new RegExp(`^shutpc ${version.replace(/\./g, '\\.')}`));
});

test('dry-run shutdown --in 90m shows canonical 1h 30m and the OS command', () => {
  const r = run(['shutdown', '--in', '90m', '--dry-run', '--no-sudo']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /in 1h 30m \(from "90m"\)/);
  assert.ok(r.stdout.includes(expectedShutdown90()), r.stdout);
  assert.match(r.stdout, /Dry run/);
});

test('smart routing: bare duration and compound inputs', () => {
  for (const args of [['90m'], ['1.5h'], ['--in', '90'], ['shutdown', '1h 30m'], ['--in', 'PT1H30M']]) {
    const r = run([...args, '--dry-run', '--no-sudo']);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stdout} ${r.stderr}`);
    assert.match(r.stdout, /in 1h 30m/);
    assert.ok(r.stdout.includes(expectedShutdown90()), args.join(' '));
  }
  const secs = run(['shutdown', '--in', '3400s', '--dry-run', '--no-sudo']);
  assert.equal(secs.status, 0);
  assert.match(secs.stdout, /in 56m 40s/);
  // Shortest form: bare seconds, no action word and no --in at all.
  const bareSecs = run(['3400s', '--dry-run', '--no-sudo']);
  assert.equal(bareSecs.status, 0, bareSecs.stderr);
  assert.match(bareSecs.stdout, /shutdown — in 56m 40s/);
  assert.ok(secs.stdout.includes(process.platform === 'win32' ? '/t 3400' : '+57'), secs.stdout);
});

test('countdown dry-run with a user format shows the rendered countdown', () => {
  const r = run(['sleep', '--in', '30m', '--countdown', '--format', 'clock', '--dry-run', '--no-sudo']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Countdown.*00:30:00/);
  assert.match(r.stdout, /First tick would show: 00:30:00/);
});

test('countdown is tri-state: auto by default, --no-countdown/--detach opt out', () => {
  const { parseArgs } = require('../bin/pcnap');
  assert.equal(parseArgs([]).countdown, undefined);
  assert.equal(parseArgs(['--countdown']).countdown, true);
  assert.equal(parseArgs(['--no-countdown']).countdown, false);
  assert.equal(parseArgs(['--detach']).countdown, false);
  assert.equal(parseArgs(['--no-color']).noColor, true);
  // status --countdown is a watch mode now (not a usage error); dry-run proves routing
  const watch = run(['status', '--countdown', '--dry-run', '--no-sudo']);
  assert.equal(watch.status, 0, watch.stderr);
});

test('Ctrl-C keeps shutdown timers running but cancels other countdowns', { skip: process.platform === 'win32' }, () => {
  const { DETACH_ON_INTERRUPT } = require('../bin/pcnap');
  assert.deepEqual([...DETACH_ON_INTERRUPT].sort(), ['halt', 'reboot', 'shutdown']);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, 'lock', '--in', '60s', '--countdown', '--yes']);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killer = setTimeout(() => child.kill('SIGINT'), 700);
    const bail = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`timed out: ${out}`)); }, 8000);
    child.on('exit', (code) => {
      clearTimeout(killer);
      clearTimeout(bail);
      try {
        assert.equal(code, 130);
        assert.match(out, /Countdown cancelled/);
        resolve();
      } catch (e) { reject(e); }
    });
  });
});

test('custom template format is applied to the plan', () => {
  const r = run(['shutdown', '--in', '1.5h', '--dry-run', '--no-sudo', '--format', 'T-minus %h:%M:%S fires %t']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /in T-minus 1:30:00 fires \d\d:\d\d/);
});

test('abort and status dry-runs', () => {
  const abort = run(['abort', '--dry-run', '--no-sudo']);
  assert.equal(abort.status, 0);
  const frag = process.platform === 'win32' ? '/a' : process.platform === 'darwin' ? 'killall' : 'shutdown -c';
  assert.ok(abort.stdout.includes(frag), abort.stdout);
  const status = run(['status', '--dry-run', '--no-sudo']);
  assert.equal(status.status, 0, status.stderr);
  // "timer" is an alias for status (regression: `napnow timer` used to error).
  const timer = run(['timer', '--dry-run', '--no-sudo']);
  assert.equal(timer.status, 0, timer.stderr);
  assert.match(timer.stdout, /▶ status/);
  const check = run(['check', '--dry-run', '--no-sudo']);
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /▶ status/);
  // `timer <time>` sets a shutdown timer instead of showing status.
  const timerSet = run(['timer', '90m', '--dry-run', '--no-sudo']);
  assert.equal(timerSet.status, 0, timerSet.stderr);
  assert.match(timerSet.stdout, /🛑 shutdown — in 1h 30m/);
});

test('usage errors exit 2', () => {
  // Bare invocation errors only when no timer is active; with an active
  // timer it defaults to printing status (0.3.4 behaviour).
  const { getStatus, hasActiveTimer } = require('../lib/status');
  assert.equal(run([]).status, hasActiveTimer(getStatus()) ? 0 : 2);
  assert.equal(run(['explode']).status, 2);
  assert.equal(run(['shutdown', '--in', '90m', '--at', '23:30']).status, 2);
  assert.equal(run(['shutdown', '--in', '90m', '--dry-run', '--format', '%Q']).status, 2);
  assert.equal(run(['--in']).status, 2);
});

test('a real power action without --yes is refused in a non-terminal', () => {
  const r = run(['shutdown', '--in', '90m', '--no-sudo']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /refusing to run a power action without confirmation/);
});
