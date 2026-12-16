'use strict';

const { spawnSync } = require('node:child_process');
const { formatDuration, formatClock } = require('./parseTime');

const KIND_TO_ACTION = {
  poweroff: 'shutdown',
  exit: 'shutdown',
  halt: 'halt',
  reboot: 'reboot',
  kexec: 'reboot',
};

/**
 * Parse `busctl get-property org.freedesktop.login1 … ScheduledShutdown`
 * output, e.g. `(st) "poweroff" 1797368907043608`. The timestamp is
 * microseconds since the epoch; an empty kind means nothing is scheduled.
 * Returns { kind, epochUsec } or null when the text does not parse.
 */
function parseScheduledProperty(text) {
  if (!text) return null;
  const m = String(text).match(/\(\s*st\s*\)\s+"([^"]*)"\s+(\d+)/);
  if (!m) return null;
  return { kind: m[1], epochUsec: Number(m[2]) };
}

function capture(spawnImpl, argv) {
  try {
    const r = spawnImpl(argv[0], argv.slice(1), { encoding: 'utf8' });
    if (!r || r.error) return null;
    return {
      status: typeof r.status === 'number' ? r.status : 1,
      stdout: String(r.stdout || ''),
      stderr: String(r.stderr || ''),
    };
  } catch {
    return null;
  }
}

function linuxStatus(run, nowMs) {
  const timers = [];
  const timersRun = run(['systemctl', 'list-timers', '--all', '--no-pager', '--no-legend']);
  if (timersRun && timersRun.status === 0) {
    for (const line of timersRun.stdout.split('\n')) {
      // Delayed sleep/hibernate from `systemd-run --on-active=…` shows up
      // as a transient run-*.timer unit; system timers are not shutpc's.
      if (/(^|\s)run-\S+\.timer(\s|$)/.test(line)) timers.push(line.trim());
    }
  }

  const show = run(['shutdown', '--show']);
  const showText = show ? `${show.stdout}\n${show.stderr}`.trim() : '';
  const showNone = /no scheduled shutdown/i.test(showText);
  const showScheduled = /scheduled for/i.test(showText);

  // Structured answer (kind + exact epoch) from logind, when busctl exists.
  const prop = parseScheduledProperty(
    run([
      'busctl', 'get-property', 'org.freedesktop.login1', '/org/freedesktop/login1',
      'org.freedesktop.login1.Manager', 'ScheduledShutdown',
    ])?.stdout || ''
  );

  let scheduled = null;
  let available = false;
  if (prop) {
    available = true;
    if (prop.kind && prop.epochUsec > 0) {
      const targetEpochSec = Math.floor(prop.epochUsec / 1e6);
      scheduled = {
        action: KIND_TO_ACTION[prop.kind] || prop.kind,
        kind: prop.kind,
        targetEpochSec,
        target: new Date(targetEpochSec * 1000).toISOString(),
        inSec: Math.max(0, Math.round(targetEpochSec - nowMs / 1000)),
        source: 'logind (busctl)',
      };
    }
  } else if (show && show.status === 0 && showScheduled) {
    available = true;
    const first = showText.split('\n').find((l) => /scheduled for/i.test(l)) || showText;
    const pretty = first.split(/\s+scheduled for\b/)[0].trim().toLowerCase();
    scheduled = {
      action: pretty.startsWith('reboot') ? 'reboot' : pretty.startsWith('halt') ? 'halt' : 'shutdown',
      kind: '',
      targetEpochSec: null,
      target: null,
      inSec: null,
      source: 'shutdown --show',
      raw: first.trim(),
    };
  } else if (showNone) {
    available = true;
  }

  const lines = [];
  if (scheduled && scheduled.target) {
    const target = new Date(scheduled.targetEpochSec * 1000);
    lines.push(
      `⏰ ${scheduled.action} scheduled for ${formatClock(target, new Date(nowMs))}` +
        ` (in ${formatDuration(scheduled.inSec)}) — cancel with: shutpc abort`
    );
    lines.push(`   Source: ${scheduled.source} · Watch live: shutpc timer --countdown`);
  } else if (scheduled) {
    lines.push(`⏰ ${scheduled.raw || `${scheduled.action} is scheduled`}`);
  } else if (available) {
    lines.push('No shutdown/reboot is currently scheduled.');
  } else {
    lines.push('Could not query the scheduled shutdown on this machine (no working `shutdown --show` / logind found).');
    lines.push('Try: shutdown --show');
  }
  for (const t of timers) lines.push(`⏰ Delayed sleep/hibernate timer: ${t}`);

  return { platform: 'linux', scheduled, timers, lines, available, output: lines.join('\n') };
}

/**
 * Report what (if anything) is scheduled. Linux `shutdown +N` goes to
 * logind's ScheduledShutdown property — `systemctl list-jobs` never
 * shows it (that was the 0.3.3 status bug: "No jobs running" while a
 * shutdown was pending). This probes `shutdown --show` (systemd ≥ 250)
 * with a `busctl` fallback and also lists transient systemd-run timers.
 */
function getStatus({ platform = process.platform, spawnImpl = spawnSync, nowMs = Date.now(), env = process.env } = {}) {
  const run = (argv) => capture(spawnImpl, argv);
  void env;
  if (platform === 'linux') return linuxStatus(run, nowMs);
  if (platform === 'darwin') {
    const r = run(['pmset', '-g', 'sched']);
    const output = r ? `${r.stdout}${r.stderr}`.trim() : '';
    const lines = output
      ? output.split('\n')
      : ['No pmset-scheduled wake/sleep events reported.'];
    return {
      platform, scheduled: null, timers: [], lines, available: Boolean(r && r.status === 0), output,
      note: 'A `shutdown +N` countdown is not listed here; cancel it with `shutpc abort`.',
    };
  }
  if (platform === 'win32') {
    const note =
      'Windows cannot query a pending `shutdown /t` countdown from the command line. Scheduled shutpc jobs: ' +
      'schtasks /query /fo LIST | findstr ShutPC. Cancel any time with `shutpc abort`.';
    return { platform, scheduled: null, timers: [], lines: [note], available: true, output: note, note };
  }
  return {
    platform, scheduled: null, timers: [],
    lines: [`status is not supported on platform "${platform}".`],
    available: false, output: '',
  };
}

/** True when a status probe found an active scheduled shutdown/reboot/halt. */
function hasActiveTimer(info) {
  return Boolean(info && info.scheduled);
}

module.exports = { getStatus, parseScheduledProperty, hasActiveTimer };
