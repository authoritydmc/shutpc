'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getStatus, parseScheduledProperty, hasActiveTimer } = require('../lib/status');

const fakeSpawn = (handlers) => (file, args) => {
  const key = `${file} ${args.join(' ')}`;
  for (const [prefix, result] of Object.entries(handlers)) {
    if (key.startsWith(prefix)) return result;
  }
  return { status: 1, stdout: '', stderr: 'not found' };
};

const NOW = Date.UTC(2026, 11, 15, 20, 0, 0); // fixed "now" for deterministic inSec

test('parseScheduledProperty parses busctl ScheduledShutdown output', () => {
  assert.deepEqual(parseScheduledProperty('(st) "poweroff" 1797368907043608'), {
    kind: 'poweroff',
    epochUsec: 1797368907043608,
  });
  assert.deepEqual(parseScheduledProperty('(st) "" 0'), { kind: '', epochUsec: 0 });
  assert.equal(parseScheduledProperty('garbage'), null);
  assert.equal(parseScheduledProperty(''), null);
});

test('Linux status sees a scheduled shutdown via logind (list-jobs bug regression)', () => {
  const epochUsec = (NOW / 1000 + 2700) * 1e6; // in 45 minutes
  const info = getStatus({
    platform: 'linux',
    nowMs: NOW,
    spawnImpl: fakeSpawn({
      'shutdown --show': { status: 0, stdout: 'Shutdown scheduled for Wed 2026-12-16 02:38:27 IST, use \'shutdown -c\' to cancel.\n', stderr: '' },
      busctl: { status: 0, stdout: `(st) "poweroff" ${epochUsec}\n`, stderr: '' },
      systemctl: { status: 0, stdout: '2 timers listed.\n', stderr: '' },
    }),
  });
  assert.equal(info.available, true);
  assert.equal(info.scheduled.action, 'shutdown');
  assert.equal(info.scheduled.inSec, 2700);
  assert.equal(hasActiveTimer(info), true);
  assert.match(info.lines[0], /shutdown scheduled for/);
  assert.match(info.lines[0], /in 45m/);
  assert.match(info.lines[1], /Source: logind/);
  assert.match(info.lines[1], /Watch live: shutpc timer --countdown/);
});

test('Linux status reports nothing scheduled (shutdown --show ENODATA path)', () => {
  const info = getStatus({
    platform: 'linux',
    nowMs: NOW,
    spawnImpl: fakeSpawn({
      'shutdown --show': { status: 1, stdout: '', stderr: 'No scheduled shutdown.\n' },
      busctl: { status: 0, stdout: '(st) "" 0\n', stderr: '' },
      systemctl: { status: 0, stdout: '', stderr: '' },
    }),
  });
  assert.equal(info.available, true);
  assert.equal(info.scheduled, null);
  assert.equal(hasActiveTimer(info), false);
  assert.match(info.lines[0], /No shutdown\/reboot is currently scheduled/);
});

test('Linux status falls back to shutdown --show text when busctl is missing', () => {
  const info = getStatus({
    platform: 'linux',
    nowMs: NOW,
    spawnImpl: fakeSpawn({
      'shutdown --show': { status: 0, stdout: 'Reboot scheduled for Wed 2026-12-16 03:00:00 IST, use \'shutdown -c\' to cancel.\n', stderr: '' },
      busctl: { status: 127, stdout: '', stderr: 'command not found' },
      systemctl: { status: 1, stdout: '', stderr: '' },
    }),
  });
  assert.equal(info.available, true);
  assert.equal(info.scheduled.action, 'reboot');
  assert.equal(info.scheduled.targetEpochSec, null);
  assert.equal(hasActiveTimer(info), true);
});

test('Linux status lists transient systemd-run timers only', () => {
  const info = getStatus({
    platform: 'linux',
    nowMs: NOW,
    spawnImpl: fakeSpawn({
      'shutdown --show': { status: 1, stdout: '', stderr: 'No scheduled shutdown.\n' },
      busctl: { status: 0, stdout: '(st) "" 0\n', stderr: '' },
      systemctl: {
        status: 0,
        stdout:
          'Wed 2026-12-16 03:35:00 IST 1h 30min - - run-r1234.timer run-r1234.service\n' +
          'Wed 2026-12-16 15:58:56 IST 14h - - systemd-tmpfiles-clean.timer systemd-tmpfiles-clean.service\n',
        stderr: '',
      },
    }),
  });
  assert.equal(info.timers.length, 1);
  assert.match(info.timers[0], /run-r1234\.timer/);
});
