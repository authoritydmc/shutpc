'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkForUpdate, versionIsNewer, loadState } = require('../lib/update-check');

test('versionIsNewer compares dotted versions', () => {
  assert.equal(versionIsNewer('0.3.5', '0.3.4'), true);
  assert.equal(versionIsNewer('0.4.0', '0.3.9'), true);
  assert.equal(versionIsNewer('1.0.0', '0.9.9'), true);
  assert.equal(versionIsNewer('0.3.4', '0.3.4'), false);
  assert.equal(versionIsNewer('0.3.3', '0.3.4'), false);
  assert.equal(versionIsNewer(null, '0.3.4'), false);
});

test('update check counts runs and fetches on the 10th', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shutpc-update-'));
  const file = path.join(dir, 'state.json');
  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return { ok: true, json: async () => ({ version: '9.9.9' }) };
  };
  const nowSec = 1_700_000_000;
  for (let i = 0; i < 9; i++) {
    const notice = await checkForUpdate({ currentVersion: '0.3.4', fetchImpl, nowSec, env: {}, file });
    assert.equal(notice, null);
  }
  assert.equal(fetches, 0);
  const notice10 = await checkForUpdate({ currentVersion: '0.3.4', fetchImpl, nowSec, env: {}, file });
  assert.equal(fetches, 1);
  assert.match(notice10, /9\.9\.9 is available/);
  assert.match(notice10, /npm install -g shutpc@latest/);
  assert.equal(loadState(file).runs, 10);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SHUTPC_NO_UPDATE_CHECK disables the check entirely', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shutpc-update-off-'));
  const file = path.join(dir, 'state.json');
  const notice = await checkForUpdate({
    currentVersion: '0.3.4',
    env: { SHUTPC_NO_UPDATE_CHECK: '1' },
    file,
    fetchImpl: async () => { throw new Error('must not be called'); },
  });
  assert.equal(notice, null);
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
