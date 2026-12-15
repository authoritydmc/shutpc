'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHECK_EVERY_RUNS = 10;
const CHECK_MIN_INTERVAL_SEC = 12 * 3600;
const REGISTRY_URL = 'https://registry.npmjs.org/shutpc/latest';
const UPDATE_HINT = 'npm install -g shutpc@latest';

function parseVersion(v) {
  return String(v || '')
    .split('.')
    .map((part) => {
      const n = parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

function versionIsNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

function statePath(env = process.env, home = os.homedir()) {
  const base = env.XDG_CACHE_HOME || path.join(home, '.cache');
  return path.join(base, 'shutpc', 'update-check.json');
}

function loadState(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      runs: Number.isFinite(data.runs) ? data.runs : 0,
      lastCheck: Number.isFinite(data.lastCheck) ? data.lastCheck : 0,
      latest: typeof data.latest === 'string' ? data.latest : null,
    };
  } catch {
    return { runs: 0, lastCheck: 0, latest: null };
  }
}

function saveState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(state)}\n`);
  } catch { /* cache is best-effort only */ }
}

function shouldCheck(state, nowSec) {
  return (
    state.runs >= CHECK_EVERY_RUNS &&
    state.runs % CHECK_EVERY_RUNS === 0 &&
    nowSec - state.lastCheck >= CHECK_MIN_INTERVAL_SEC
  );
}

function envDisabled(env = process.env) {
  return /^(1|true|yes)$/i.test(String(env.SHUTPC_NO_UPDATE_CHECK || '').trim());
}

/**
 * Count this run; every CHECK_EVERY_RUNS runs (throttled to 12h) refresh
 * the cached latest version from the npm registry. Returns a one-line
 * notice when a newer version is known, else null. Never throws.
 */
async function checkForUpdate({
  currentVersion,
  fetchImpl = (...a) => fetch(...a),
  env = process.env,
  nowSec = Math.floor(Date.now() / 1000),
  file = statePath(env),
} = {}) {
  if (envDisabled(env) || !currentVersion) return null;
  const state = loadState(file);
  state.runs += 1;

  let notice = null;
  const makeNotice = () =>
    state.latest && versionIsNewer(state.latest, currentVersion)
      ? `💡 shutpc ${state.latest} is available — update with: ${UPDATE_HINT} (or set SHUTPC_NO_UPDATE_CHECK=1 to silence)`
      : null;
  notice = makeNotice();

  if (shouldCheck(state, nowSec)) {
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(2500)
        : undefined;
      const res = await fetchImpl(REGISTRY_URL, { signal });
      if (res && res.ok !== false) {
        const data = await res.json();
        if (data && typeof data.version === 'string') {
          state.latest = data.version;
          state.lastCheck = nowSec;
          notice = makeNotice();
        }
      }
    } catch { /* offline / timeout: keep the cached state */ }
  }

  saveState(file, state);
  return notice;
}

module.exports = {
  checkForUpdate,
  versionIsNewer,
  parseVersion,
  statePath,
  loadState,
  shouldCheck,
  CHECK_EVERY_RUNS,
};
