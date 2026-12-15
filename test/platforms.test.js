'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPlan } = require('../lib/platforms');

const root = { isRoot: true };

test('Linux (systemd) commands', () => {
  assert.deepEqual(buildPlan('shutdown', { platform: 'linux', delaySec: 5400, message: 'bye', ...root }).argv, ['shutdown', '-h', '+90', 'bye']);
  assert.deepEqual(buildPlan('shutdown', { platform: 'linux', delaySec: 0, ...root }).argv, ['shutdown', '-h', 'now']);
  assert.deepEqual(buildPlan('reboot', { platform: 'linux', delaySec: 600, ...root }).argv, ['shutdown', '-r', '+10']);
  assert.deepEqual(buildPlan('halt', { platform: 'linux', delaySec: 0, ...root }).argv, ['shutdown', '-H', 'now']);
  assert.deepEqual(buildPlan('suspend', { platform: 'linux', delaySec: 1800, ...root }).argv, ['systemd-run', '--on-active=1800s', 'systemctl', 'suspend']);
  assert.deepEqual(buildPlan('hibernate', { platform: 'linux', delaySec: 0, ...root }).argv, ['systemctl', 'hibernate']);
  assert.deepEqual(buildPlan('hybrid-sleep', { platform: 'linux', delaySec: 0, ...root }).argv, ['systemctl', 'hybrid-sleep']);
  assert.deepEqual(buildPlan('lock', { platform: 'linux', ...root }).argv, ['loginctl', 'lock-session']);
  assert.deepEqual(buildPlan('abort', { platform: 'linux', ...root }).argv, ['shutdown', '-c']);
  assert.deepEqual(
    buildPlan('logoff', { platform: 'linux', env: { XDG_SESSION_ID: '3' }, ...root }).argv,
    ['loginctl', 'terminate-session', '3']
  );
  assert.throws(() => buildPlan('logoff', { platform: 'linux', env: {}, ...root }), /XDG_SESSION_ID/);
  // Regression (0.3.3): `systemctl list-jobs` never shows a `shutdown +N`
  // schedule — status must ask logind via `shutdown --show`.
  assert.deepEqual(buildPlan('status', { platform: 'linux', ...root }).argv, ['shutdown', '--show']);
});

test('macOS commands', () => {
  assert.deepEqual(buildPlan('shutdown', { platform: 'darwin', delaySec: 5400, ...root }).argv, ['shutdown', '-h', '+90']);
  assert.deepEqual(buildPlan('reboot', { platform: 'darwin', delaySec: 0, ...root }).argv, ['shutdown', '-r', 'now']);
  assert.deepEqual(buildPlan('sleep', { platform: 'darwin', delaySec: 1800, ...root }).argv, ['shutdown', '-s', '+30']);
  assert.deepEqual(buildPlan('sleep', { platform: 'darwin', delaySec: 0, ...root }).argv, ['pmset', 'sleepnow']);
  assert.deepEqual(buildPlan('logoff', { platform: 'darwin', ...root }).argv, ['osascript', '-e', 'tell application "System Events" to log out']);
  assert.deepEqual(buildPlan('lock', { platform: 'darwin', ...root }).argv, ['open', '-a', 'ScreenSaverEngine']);
  assert.deepEqual(buildPlan('abort', { platform: 'darwin', ...root }).argv, ['killall', 'shutdown']);
  assert.deepEqual(buildPlan('status', { platform: 'darwin', ...root }).argv, ['pmset', '-g', 'sched']);
});

test('Windows commands use exact seconds', () => {
  assert.deepEqual(buildPlan('shutdown', { platform: 'win32', delaySec: 5400, message: 'bye', force: true }).argv, ['shutdown', '/s', '/t', '5400', '/f', '/c', 'bye']);
  assert.deepEqual(buildPlan('reboot', { platform: 'win32', delaySec: 3400 }).argv, ['shutdown', '/r', '/t', '3400']);
  assert.deepEqual(buildPlan('hibernate', { platform: 'win32', delaySec: 0 }).argv, ['shutdown', '/h']);
  assert.deepEqual(buildPlan('sleep', { platform: 'win32', delaySec: 0 }).argv, ['rundll32.exe', 'powrprof.dll,SetSuspendState', '0,1,0']);
  assert.deepEqual(buildPlan('logoff', { platform: 'win32' }).argv, ['shutdown', '/l']);
  assert.deepEqual(buildPlan('lock', { platform: 'win32' }).argv, ['rundll32.exe', 'user32.dll,LockWorkStation']);
  assert.deepEqual(buildPlan('abort', { platform: 'win32' }).argv, ['shutdown', '/a']);
  assert.equal(buildPlan('status', { platform: 'win32' }).argv, null);
});

test('Windows delayed sleep/hibernate/logoff/lock use Task Scheduler (schtasks)', () => {
  const now = new Date(2026, 11, 14, 2, 0, 0);
  assert.deepEqual(buildPlan('sleep', { platform: 'win32', delaySec: 1800, now }).argv, [
    'schtasks', '/create', '/tn', '\\PCNap\\ShutPCSleep',
    '/tr', 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0',
    '/sc', 'once', '/sd', '12/14/2026', '/st', '02:30', '/f',
  ]);
  const hib = buildPlan('hibernate', { platform: 'win32', delaySec: 1800, now }).argv;
  assert.equal(hib[0], 'schtasks');
  assert.ok(hib.includes('shutdown.exe /h'), hib.join(' '));
  const lock = buildPlan('lock', { platform: 'win32', delaySec: 60, now }).argv;
  assert.equal(lock[0], 'schtasks');
  assert.ok(lock.includes('rundll32.exe user32.dll,LockWorkStation'), lock.join(' '));
  const logoff = buildPlan('logoff', { platform: 'win32', delaySec: 60, now }).argv;
  assert.equal(logoff[0], 'schtasks');
  assert.ok(logoff.includes('shutdown.exe /l'), logoff.join(' '));
});

test('awake (caffeine) mode per OS — awake is canonical, caffeine is an alias', () => {
  assert.deepEqual(buildPlan('caffeine', { platform: 'linux', delaySec: 7200, ...root }).argv, [
    'systemd-inhibit', '--what=idle', '--mode=block', '--who=shutpc', '--why=shutpc caffeine mode', 'sleep', '7200',
  ]);
  assert.deepEqual(buildPlan('caffeine', { platform: 'linux', delaySec: 0, ...root }).argv.at(-1), 'infinity');
  assert.deepEqual(buildPlan('caffeine', { platform: 'darwin', delaySec: 7200, ...root }).argv, ['caffeinate', '-d', '-i', '-t', '7200']);
  assert.deepEqual(buildPlan('caffeine', { platform: 'darwin', delaySec: 0, ...root }).argv, ['caffeinate', '-d', '-i']);
  const win = buildPlan('caffeine', { platform: 'win32', delaySec: 7200 }).argv;
  assert.equal(win[0], 'powershell.exe');
  assert.match(win.at(-1), /SetThreadExecutionState/);
  assert.match(win.at(-1), /Start-Sleep -Seconds 7200/);
  // Regression: hex 0x80000000 parses as signed Int32 in PowerShell and
  // throws on UInt32 conversion; decimal [uint32] casts are required.
  assert.match(win.at(-1), /\[uint32\]2147483651/);
  assert.match(win.at(-1), /\[uint32\]2147483648/);
  assert.doesNotMatch(win.at(-1), /0x80000000/);
  assert.equal(buildPlan('keep-awake', { platform: 'linux', delaySec: 60, ...root }).action, 'awake');
  assert.equal(buildPlan('caffeine', { platform: 'linux', delaySec: 60, ...root }).action, 'awake');
  assert.equal(buildPlan('awake', { platform: 'linux', delaySec: 60, ...root }).action, 'awake');
});

test('sudo prefixing: auto / never / always, never on Windows', () => {
  assert.equal(buildPlan('shutdown', { platform: 'linux', isRoot: false }).argv[0], 'sudo');
  assert.equal(buildPlan('shutdown', { platform: 'linux', isRoot: false, sudoMode: 'never' }).argv[0], 'shutdown');
  assert.equal(buildPlan('lock', { platform: 'linux', isRoot: false, sudoMode: 'always' }).argv[0], 'sudo');
  assert.equal(buildPlan('lock', { platform: 'linux', isRoot: false }).argv[0], 'loginctl');
  assert.equal(buildPlan('shutdown', { platform: 'linux', isRoot: true }).argv[0], 'shutdown');
  assert.equal(buildPlan('shutdown', { platform: 'win32', sudoMode: 'always' }).argv[0], 'shutdown');
});

test('aliases normalize via the router', () => {
  assert.equal(buildPlan('off', { platform: 'linux', ...root }).action, 'shutdown');
  assert.equal(buildPlan('poweroff', { platform: 'linux', ...root }).action, 'shutdown');
  assert.equal(buildPlan('restart', { platform: 'linux', ...root }).action, 'reboot');
  assert.equal(buildPlan('cancel', { platform: 'linux', ...root }).action, 'abort');
  assert.equal(buildPlan('timer', { platform: 'linux', ...root }).action, 'status');
  assert.equal(buildPlan('timers', { platform: 'linux', ...root }).action, 'status');
  assert.throws(() => buildPlan('explode', { platform: 'linux' }), /Unknown action/);
  assert.throws(() => buildPlan('shutdown', { platform: 'aix' }), /Unsupported platform/);
});
