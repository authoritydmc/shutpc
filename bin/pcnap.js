#!/usr/bin/env node
'use strict';

const readline = require('node:readline/promises');

const pcnap = require('../lib');
const { version } = require('../package.json');

class UsageError extends Error {}

const CONFIRM_ACTIONS = new Set(['shutdown', 'reboot', 'halt', 'suspend', 'hibernate', 'hybrid-sleep', 'logoff']);

// Ctrl-C during an explicit --countdown for these actions does not cancel
// the timer: the remaining time is handed to the OS scheduler and shutpc
// exits, so the timer still fires (cancel later with `shutpc abort`).
const DETACH_ON_INTERRUPT = new Set(['shutdown', 'reboot', 'halt']);

const ANSI = { reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m' };
function paint(text, code, enabled) {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}
function colorEnabled(args, isTty) {
  return !(args && args.noColor) && !process.env.NO_COLOR && Boolean(isTty);
}

const HELP = `
shutpc ${version} — shutdown, reboot, sleep & more from the terminal (Linux, macOS, Windows)

Aliases (same tool, after install): shutpc  nap  napnow  pcnap  shtudown  byeputer  shutdown-cli  poweroff-cli
Note: only "npx shutpc …" fetches this package in one go; the other names are
commands you get after installing it once (npm install -g shutpc).

Usage:
  shutpc 90m                        shutdown in 90m — time alone is enough:
                                      the action defaults to shutdown and
                                      --in is optional (same for 1.5h, 3400s, ...)
  shutpc shutdown --in 90m          explicit form, identical result
  shutpc <action> [time] [options]
  shutpc in <time>  ·  shutpc at <HH:MM>
  shutpc --in <time>  ·  shutpc --at <HH:MM>   (shutdown is the default action)
  shutpc                            (interactive menu in a terminal; prints
                                       status instead when a timer is already active)
  shutpc doctor                     (check this machine can run every action)
  shutpc completions <shell>        (bash | zsh | fish | powershell)

Actions:
  shutdown | off | poweroff        power off              (--in 90m)
  reboot | restart                 restart
  halt                             halt (power off as well on macOS/Windows)
  suspend | sleep                  suspend / sleep
  hibernate                        hibernate
  hybrid-sleep                     hybrid sleep
  logoff | logout                  log off current session
  lock                             lock screen
  awake | caffeine | keep-awake    keep the machine awake (--in 2h, or until Ctrl-C;
                                      shows a live countdown while holding)
  abort | cancel                   cancel a scheduled shutdown
  status | timer                   show the scheduled shutdown/reboot the OS
                                       knows about (bare "shutpc" does this too
                                       when a timer is already active);
                                       --countdown watches it tick down live

Time (smart conversion — every form means the same thing):
  --in 90m          --in 90            --in 1.5h       --in "1h 30m"
  --in 1h30m        --in 3400s         --in 2h30m      --in "1 hour 30 minutes"
  --in PT1H30M      --in 1:30          (90m / 1.5h / 1h30m all display as "1h 30m")
  --at 23:30        --at tomorrow 07:00   --at 2026-12-25T07:00
  --delay 5400      (bare --delay numbers are seconds; bare --in numbers are minutes)
  Units: s sec m min h hr d w   ·   A bare action with "now" or no time runs immediately.

Countdown & format:
  --countdown                       opt-in foreground mode: stay open with a
                                      live ticking-clock countdown, then act
                                      at zero (closing the terminal cancels).
                                      By default shutpc hands the timer to
                                      the OS and exits at once — like running
                                      a normal command. Ctrl-C during a
                                      shutdown/reboot/halt countdown keeps the
                                      timer: it hands it to the OS and exits
                                      (cancel later with: shutpc abort). For
                                      other actions Ctrl-C cancels. Ticking
                                      displays default to clock (see --format).
                                      --no-countdown/--detach selects the
                                      default mode explicitly.
  --format <fmt> | --fmt <fmt>      how durations are shown, e.g.:
                                      human (default)  1h 30m
                                      clock            01:30:00 (remaining)
                                      seconds          5400
                                      iso8601          PT1H30M
                                      verbose          1 hour 30 minutes
                                      target           03:57 (clock time it fires)
                                      template         "T-minus %h:%M:%S — fires %t"
                                      Tokens: %d %H %M %S = days/hours/min/sec left,
                                      %h %m %s = total hours/min/sec, %T/%t/%D =
                                      target time/date, %% = literal %.

Options:
  -y, --yes                         skip the confirmation prompt
  -n, --dry-run                     show the exact OS command, run nothing
  --json                            machine-readable JSON output (for scripts)
      --no-update-check             never check for a newer shutpc release
                                      (also: SHUTPC_NO_UPDATE_CHECK=1)
      --no-color                    disable ANSI colors (auto-off when piped
                                      or $NO_COLOR is set)
  -m, --message <text>              message shown by the OS at shutdown
  -f, --force                       force apps closed (Windows /f)
      --after <time>                alias for --in
      --timeout <time>              alias for --delay
      --no-sudo / --sudo            never / always prefix sudo (Linux/macOS)
  -q, --quiet                       suppress the plan, countdown and status chatter
  -v, --verbose                     extra detail (platform, raw seconds, sudo)
  -h, --help                        this help
  -V, --version                     print version

Examples:
  npx shutpc 90m                                    # off in 1.5 hours (shortest form)
  npx shutpc shutdown --in 90m                      # explicit form, same thing
  npx shutpc off 1h30m
  npx shutpc in 90m                                 # same thing
  npx shutpc at 23:30                               # shutdown tonight 23:30
  npx shutpc reboot --at 23:30
  shutpc sleep --in 30m --countdown --format clock  # watch 00:30:00 … 00:00:00, then sleep
  shutpc awake --in 2h                              # stay awake 2h (download/render) with countdown, then release
  shutpc awake                                      # stay awake until Ctrl-C (alias: caffeine)
  shutpc shutdown --in 3400s --dry-run              # preview the exact OS command
  shutpc shutdown --in 90m --dry-run --json         # same, machine-readable
  shutpc doctor                                     # can this machine do everything?
  shutpc abort                                      # cancel a scheduled shutdown
  shutpc timer                                      # is anything scheduled? (alias: status)
  shutpc timer --countdown                          # watch the active timer tick live (Ctrl-C stops watching only)
  shutpc timer 45m                                  # set a shutdown timer (same as: shutpc 45m)

Safety: without --yes shutpc asks before power actions. --dry-run runs nothing.
Privilege: on Linux shutpc probes logind first — if your session may shut down
without sudo (CanPowerOff=yes, common on Fedora/desktop) it runs directly; if
logind would ask for a password it offers sudo or the system prompt; macOS
always uses sudo. Run "shutpc doctor" to see your machine's answers.
Cancel native schedules with: shutpc abort
Man page: shutpc(1) — run "man shutpc" (bundled as man/shutpc.1; global
installs ship it automatically on Linux/macOS).
Native equivalents:  Linux: sudo shutdown -h +90 · sudo shutdown -c
                     macOS: sudo shutdown -h +90 · sudo killall shutdown
                     Windows: shutdown /s /t 5400 · shutdown /a
`.trim();

const MENU = [
  ['shutdown', 'Power off'],
  ['reboot', 'Restart'],
  ['halt', 'Halt'],
  ['suspend', 'Sleep / suspend'],
  ['hibernate', 'Hibernate'],
  ['hybrid-sleep', 'Hybrid sleep'],
  ['logoff', 'Log off'],
  ['lock', 'Lock screen'],
  ['awake', 'Keep awake (caffeine mode)'],
  ['abort', 'Cancel scheduled shutdown'],
  ['status', 'Status'],
];

const SHELLS = ['bash', 'zsh', 'fish', 'powershell'];

function isClockTime(str) {
  if (typeof str !== 'string') return false;
  const m = str.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59 && Number((m[3] || '0')) <= 59;
}

function parseArgs(argv) {
  const args = {
    positional: [],
    inValue: undefined,
    atValue: undefined,
    delayValue: undefined,
    message: '',
    force: false,
    yes: false,
    dryRun: false,
    countdown: undefined, // tri-state: undefined = auto (ticking clock in a TTY)
    format: undefined,
    sudoMode: 'auto',
    quiet: false,
    verbose: false,
    json: false,
    noUpdateCheck: false,
    noColor: false,
    help: false,
    version: false,
  };

  const needValue = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`Flag ${flag} needs a value (e.g. ${flag} 90m)`);
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    let token = argv[i];
    let inlineValue;
    if (token.startsWith('--') && token.includes('=')) {
      const eq = token.indexOf('=');
      inlineValue = token.slice(eq + 1);
      token = token.slice(0, eq);
    }

    const takeValue = (flag) => {
      if (inlineValue !== undefined) return inlineValue;
      const value = needValue(i, flag);
      i++;
      return value;
    };

    switch (token) {
      case '--':
        args.positional.push(...argv.slice(i + 1));
        i = argv.length;
        break;
      case '-h':
      case '--help':
        args.help = true;
        break;
      case '-V':
      case '--version':
        args.version = true;
        break;
      case '-y':
      case '--yes':
        args.yes = true;
        break;
      case '-f':
      case '--force':
        args.force = true;
        break;
      case '-n':
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--countdown':
        args.countdown = true;
        break;
      case '--no-countdown':
      case '--detach':
        args.countdown = false;
        break;
      case '--json':
        args.json = true;
        break;
      case '--no-update-check':
        args.noUpdateCheck = true;
        break;
      case '--no-color':
        args.noColor = true;
        break;
      case '-q':
      case '--quiet':
        args.quiet = true;
        break;
      case '-v':
      case '--verbose':
        args.verbose = true;
        break;
      case '--no-sudo':
        args.sudoMode = 'never';
        break;
      case '--sudo':
        args.sudoMode = 'always';
        break;
      case '--in':
      case '--after':
        args.inValue = takeValue(token);
        break;
      case '--at':
        args.atValue = takeValue(token);
        break;
      case '--delay':
      case '--timeout':
        args.delayValue = takeValue(token);
        break;
      case '-m':
      case '--message':
        args.message = takeValue(token);
        break;
      case '--format':
      case '--fmt':
      case '--countdown-format':
        args.format = takeValue(token);
        break;
      default: {
        if (/^-[yfvnq]+$/.test(token)) {
          for (const ch of token.slice(1)) {
            if (ch === 'y') args.yes = true;
            if (ch === 'f') args.force = true;
            if (ch === 'n') args.dryRun = true;
            if (ch === 'v') args.verbose = true;
            if (ch === 'q') args.quiet = true;
          }
          break;
        }
        if (token.startsWith('-m') && token.length > 2) {
          args.message = token.slice(2).replace(/^=/, '');
          break;
        }
        if (token.startsWith('-') && token !== '-') {
          throw new UsageError(`Unknown flag "${token}". Run "shutpc --help" for all options.`);
        }
        args.positional.push(token);
      }
    }
  }
  return args;
}

/**
 * Router: turn positionals into { action, in/at/delayValue }.
 *   shutpc shutdown 90m    shutpc 90m        shutpc 23:30
 *   shutpc in 90m          shutpc at 23:30   shutpc shutdown in 90m
 *   shutpc --in 90m        shutpc --at 23:30
 */
function route(args) {
  const specified = ['--in', '--at', '--delay'].filter(
    (_, idx) => [args.inValue, args.atValue, args.delayValue][idx] !== undefined
  );
  if (specified.length > 1) {
    throw new UsageError('Give only one of --in, --at or --delay');
  }

  let action = null;
  let rest = [...args.positional];

  const setTime = (value, mode = 'auto') => {
    if (typeof value === 'string' && value.trim().toLowerCase() === 'now' && mode === 'auto') return;
    if (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined) {
      throw new UsageError(`Unexpected extra time "${value}" — you already gave --in/--at/--delay`);
    }
    if (mode === 'in') args.inValue = value;
    else if (mode === 'at') args.atValue = value;
    else if (isClockTime(value)) args.atValue = value;
    else args.inValue = value;
  };

  // Consume a leading "in <time>" / "after <time>" / "at <time>" keyword pair.
  const takeKeywordTime = (arr) => {
    const kw = String(arr[0]).toLowerCase();
    if (kw !== 'in' && kw !== 'after' && kw !== 'at') return 0;
    if (arr.length < 2) throw new UsageError(`"${arr[0]}" needs a time after it (e.g. shutpc ${arr[0]} 90m)`);
    setTime(arr[1], kw === 'at' ? 'at' : 'in');
    return 2;
  };

  if (rest.length > 0) {
    const firstLower = String(rest[0]).toLowerCase();
    let canonical = null;
    try {
      canonical = pcnap.normalizeAction(rest[0]);
    } catch {
      canonical = null;
    }
    if ((firstLower === 'in' || firstLower === 'after' || firstLower === 'at') && rest.length >= 2) {
      action = 'shutdown';
      rest = rest.slice(takeKeywordTime(rest));
    } else if ((firstLower === 'timer' || firstLower === 'timers') && rest.length >= 2) {
      // `shutpc timer 45m` sets a shutdown timer; bare `shutpc timer` shows status.
      action = 'shutdown';
      const afterTimer = rest.slice(1);
      const consumed = takeKeywordTime(afterTimer);
      if (consumed > 0) rest = rest.slice(1 + consumed);
      else {
        setTime(afterTimer[0]);
        rest = rest.slice(2);
      }
    } else if (canonical) {
      action = canonical;
      rest = rest.slice(1);
    } else if (isClockTime(rest[0])) {
      action = 'shutdown';
      setTime(rest[0]);
      rest = rest.slice(1);
    } else {
      // Bare duration like "90m" / "3400s" / "90" → shutdown in that time.
      let parsed = null;
      try {
        parsed = pcnap.parseDuration(rest[0], 'm');
      } catch {
        parsed = null;
      }
      if (parsed !== null) {
        action = 'shutdown';
        setTime(rest[0]);
        rest = rest.slice(1);
      } else {
        // Re-throw as the friendly unknown-action error.
        pcnap.normalizeAction(rest[0]);
      }
    }
  }

  if (rest.length > 0) {
    if (!action) throw new UsageError(`Unexpected argument "${rest[0]}"`);
    const consumed = takeKeywordTime(rest);
    if (consumed > 0) {
      rest = rest.slice(consumed);
    } else {
      setTime(rest[0]);
      rest = rest.slice(1);
    }
  }
  if (rest.length > 0) {
    throw new UsageError(`Unexpected extra arguments: ${rest.join(' ')}`);
  }

  if (!action && (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined || args.countdown)) {
    action = 'shutdown';
  }
  return action;
}

function runDoctor(args) {
  const col = colorEnabled(args, process.stdout.isTTY);
  const report = pcnap.diagnose();
  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }
  console.log(paint(`shutpc doctor — ${report.platform}/${report.arch}, Node ${report.node}, shutpc ${report.version}`, ANSI.bold, col));
  if (!report.supported) {
    console.error(`✗ Unsupported platform "${report.platform}". shutpc supports Linux, macOS and Windows.`);
    return 1;
  }
  console.log(`  running as root: ${report.isRoot === null ? 'n/a (Windows)' : report.isRoot ? 'yes' : 'no (sudo will be used where needed)'}`);
  if (report.capabilities) {
    console.log('  logind capabilities (yes = no sudo needed · challenge = password prompt · na = sudo required):');
    for (const [prop, level] of Object.entries(report.capabilities)) {
      console.log(`    ${prop}=${level}`);
    }
  } else if (report.platform === 'darwin') {
    console.log('  macOS: shutdown-class actions always require sudo.');
  }
  for (const tool of report.tools) {
    console.log(`  ${paint(tool.found ? '✓' : '✗', tool.found ? ANSI.green : ANSI.red, col)} ${tool.name.padEnd(12)} ${tool.found ? tool.path : 'NOT FOUND — ' + tool.purpose}`);
  }
  console.log(paint(report.ok ? '✓ This machine can run shutpc actions.' : '✗ Some tools are missing (see above) — affected actions will fail with a clear error.', report.ok ? ANSI.green : ANSI.red, col));
  return report.ok ? 0 : 1;
}

async function interactive(rl, args) {
  const col = colorEnabled(args, process.stdout.isTTY);
  console.log(paint('shutpc — what do you want to do?', ANSI.bold, col));
  MENU.forEach(([name, desc], idx) => console.log(`  ${paint(`${idx + 1})`, ANSI.cyan, col)} ${name.padEnd(14)} ${desc}`));
  const choice = (await rl.question('Choose a number or type an action: ')).trim();
  let action;
  if (/^\d+$/.test(choice)) {
    const picked = MENU[Number(choice) - 1];
    if (!picked) throw new UsageError(`Menu choice "${choice}" is out of range`);
    action = picked[0];
  } else {
    action = pcnap.normalizeAction(choice);
  }

  args.message = '';
  if (action !== 'abort' && action !== 'status') {
    const whenPrompt =
      action === 'awake'
        ? 'Keep awake for how long? e.g. 2h, 30m [until Ctrl-C]: '
        : 'When? e.g. 90m, 1h30m, 3400s, 23:30, now [now]: ';
    const when = (await rl.question(whenPrompt)).trim();
    if (when && when !== 'now') {
      if (isClockTime(when)) args.atValue = when;
      else args.inValue = when;
    }
    args.message = (await rl.question('Message to display (optional, blank for none): ')).trim();
  }
  return action;
}

async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 2;
  }

  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    console.log(`shutpc ${version}`);
    return 0;
  }

  // Special commands that are not power actions.
  const firstPositional = args.positional[0] ? String(args.positional[0]).toLowerCase() : null;
  if (firstPositional === 'doctor') {
    if (args.positional.length > 1) {
      console.error(`Error: unexpected extra arguments: ${args.positional.slice(1).join(' ')}`);
      return 2;
    }
    return runDoctor(args);
  }
  if (firstPositional === 'completions') {
    const shell = args.positional[1] ? String(args.positional[1]).toLowerCase() : null;
    if (!shell || !SHELLS.includes(shell) || args.positional.length > 2) {
      console.error(`Error: usage: shutpc completions <${SHELLS.join('|')}>`);
      return 2;
    }
    console.log(pcnap.generateCompletions(shell));
    return 0;
  }

  // Periodic update check: every few runs, TTY only, notice on stderr so
  // --json/stdout consumers are never disturbed (opt out: --no-update-check).
  if (!args.noUpdateCheck && !args.json && !args.quiet && process.stdout.isTTY) {
    try {
      const notice = await pcnap.checkForUpdate({ currentVersion: version });
      if (notice) console.error(notice);
    } catch { /* update check is best-effort only */ }
  }

  let rl = null;
  const ensureRl = () =>
    (rl ??= readline.createInterface({ input: process.stdin, output: process.stdout }));

  try {
    let action;
    try {
      action = route(args);
      if (!action) {
        // Bare "shutpc": when a timer is already active, showing its status
        // is the useful default — ahead of the interactive menu/no-action error.
        let active = false;
        try {
          active = pcnap.hasActiveTimer(pcnap.getStatus());
        } catch { /* probe failure keeps the old menu/error behaviour */ }
        if (active) action = 'status';
      }
      if (!action && process.stdin.isTTY) {
        action = await interactive(ensureRl(), args);
      }
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 2;
    }

    if (!action) {
      console.error('Error: no action given. Run "shutpc --help", e.g. "shutpc shutdown --in 90m".\n');
      console.error(HELP);
      return 2;
    }

    if ((action === 'abort' || action === 'status') && (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined)) {
      console.error(`Error: "${action}" does not take a time (--in/--at/--delay).`);
      return 2;
    }
    if (args.countdown && action === 'abort') {
      console.error(`Error: --countdown does not apply to "${action}".`);
      return 2;
    }

    let delaySec = 0;
    let target = new Date();
    let format = 'human';
    try {
      format = pcnap.resolveFormat(args.format);
      ({ delaySec, target } = pcnap.resolveDelay({
        ...(args.inValue !== undefined ? { in: args.inValue } : {}),
        ...(args.atValue !== undefined ? { at: args.atValue } : {}),
        ...(args.delayValue !== undefined ? { delay: args.delayValue } : {}),
      }));
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 2;
    }

    // Countdown mode is opt-in (--countdown only). By default the timer is
    // handed to the OS scheduler and shutpc exits like a normal command.
    // args.countdown is tri-state so --no-countdown/--detach stay accepted.
    // Ticking displays default to the clock format; the plan header and
    // --json report keep the canonical format the user asked for (human).
    const tickFormat = args.format !== undefined ? format : 'clock';

    const rawInput = args.inValue ?? args.atValue ?? args.delayValue;
    const formattedDelay = pcnap.formatCountdown(delaySec, target, format);
    const countdownNow = pcnap.formatCountdown(delaySec, target, tickFormat);

    const buildOpts = { delaySec, message: args.message, force: args.force, sudoMode: args.sudoMode };
    let plan;
    let immediatePlan = null;
    try {
      const effectiveDelay = args.countdown && action !== 'awake' ? 0 : delaySec;
      plan = pcnap.buildPlan(action, { ...buildOpts, delaySec: effectiveDelay });
      if (args.countdown) immediatePlan = plan;
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 2;
    }

    // Linux/logind capability: run without sudo when logind allows it
    // (CanPowerOff=yes); note the challenge/na cases. macOS always needs
    // sudo for shutdown-class actions; Windows never does.
    let capability = null;
    const isRootNow = typeof process.getuid === 'function' && process.getuid() === 0;
    if (plan.platform === 'linux' && plan.needsSudo && !isRootNow) {
      capability = pcnap.probeCapability(action, { platform: plan.platform });
      if (capability.level === 'yes' && args.sudoMode === 'auto') {
        plan = pcnap.buildPlan(action, { ...buildOpts, delaySec: effectiveDelay, sudoMode: 'never' });
        if (args.countdown) immediatePlan = plan;
        plan.note = [plan.note, capability.detail].filter(Boolean).join(' ');
      } else if (capability.level === 'challenge' && args.sudoMode === 'auto') {
        plan.note = [plan.note, `${capability.detail} In a terminal shutpc will ask: sudo, or the logind password prompt.`].filter(Boolean).join(' ');
      } else if (capability.level === 'na') {
        plan.note = [plan.note, capability.detail].filter(Boolean).join(' ');
      }
    }

    const makeReport = (extra = {}) => ({
      tool: 'shutpc',
      version,
      action,
      platform: plan.platform,
      delaySec,
      target: target.toISOString(),
      formattedDelay,
      input: rawInput !== undefined ? String(rawInput) : null,
      message: args.message,
      force: args.force,
      countdown: args.countdown,
      dryRun: args.dryRun,
      format,
      command: plan.displayCommand,
      argv: plan.argv,
      needsSudo: plan.needsSudo,
      usedSudo: plan.usedSudo,
      note: plan.note || '',
      capability: capability ? capability.level : null,
      ...extra,
    });
    const printJson = (extra) => console.log(JSON.stringify(makeReport(extra)));

    const colOut = colorEnabled(args, process.stdout.isTTY);

    // Real status/timer reports are one-liners — skip the plan header
    // (command/note chatter) unless --dry-run previews it or --verbose asks.
    if (!args.quiet && !args.json && !(action === 'status' && !args.dryRun && !args.verbose)) {
      if (args.dryRun) console.log(paint('🧪 Dry run — nothing will be executed.', ANSI.yellow, colOut));
      const when =
        action === 'awake'
          ? delaySec > 0
            ? ` — keep awake for ${formattedDelay}` + (rawInput !== undefined ? ` (from "${rawInput}")` : '') + ` · until ${pcnap.formatClock(target)}`
            : ' — keep awake until Ctrl-C'
          : delaySec > 0
            ? ` — in ${formattedDelay}` + (rawInput !== undefined ? ` (from "${rawInput}")` : '') + ` · at ${pcnap.formatClock(target)}`
            : '';
      console.log(paint(`${action === 'shutdown' ? '🛑' : '▶'} ${action}${when}`, ANSI.bold, colOut));
      if (args.countdown || (action === 'awake' && delaySec > 0 && process.stdout.isTTY)) {
        console.log(paint(
          action === 'awake'
            ? `⏳ Countdown: shutpc stays running (${countdownNow} left), keeping this machine awake until then.`
            : `⏳ Countdown: shutpc stays running (${countdownNow} left), then executes at zero.`,
          ANSI.cyan, colOut
        ));
        console.log(`   Command: ${immediatePlan && immediatePlan.displayCommand ? immediatePlan.displayCommand : plan.displayCommand || '(informational — see note)'}`);
      } else if (plan.displayCommand) {
        console.log(`   Command: ${plan.displayCommand}`);
      }
      if (plan.needsSudo || capability) {
        console.log(`   Privilege: ${pcnap.describePrivilege(plan, capability)}`);
      }
      if (args.verbose) {
        console.log(
          `   platform=${plan.platform} delay=${delaySec}s needsSudo=${plan.needsSudo} usedSudo=${plan.usedSudo} format=${format}`
        );
      }
      if (plan.note) console.log(`   Note: ${plan.note}`);
      if (!args.countdown && delaySec > 0 && !args.dryRun) {
        console.log(paint(
          ['shutdown', 'reboot', 'halt'].includes(action)
            ? '   Check anytime with: shutpc timer · Cancel anytime with: shutpc abort'
            : '   Check anytime with: shutpc timer',
          ANSI.dim, colOut
        ));
      }
    }

    if (args.countdown && args.dryRun) {
      if (args.json) {
        printJson({ executed: false });
      } else if (!args.quiet) {
        console.log(`   First tick would show: ${countdownNow}`);
        console.log('Dry run only — nothing was executed. Remove --dry-run to run it for real.');
      }
      return 0;
    }

    if (action === 'status' && !args.dryRun) {
      const info = pcnap.getStatus({ platform: plan.platform });
      if (args.countdown && info.scheduled && info.scheduled.target && !args.json && !args.quiet) {
        // Live watch of an already-scheduled timer: observe only — Ctrl-C
        // stops watching, the scheduled timer itself is unaffected.
        const targetMs = info.scheduled.targetEpochSec * 1000;
        let stopped = false;
        const onStop = () => { stopped = true; };
        process.on('SIGINT', onStop);
        let lastRemaining = null;
        try {
          while (!stopped) {
            const remaining = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
            if (remaining !== lastRemaining) {
              lastRemaining = remaining;
              const rendered = pcnap.formatCountdown(remaining, new Date(targetMs), tickFormat);
              const line = `⏳ ${rendered} left — ${info.scheduled.action} at ${pcnap.formatClock(new Date(targetMs))} (Ctrl-C stops watching; timer unaffected)`;
              if (process.stdout.isTTY) process.stdout.write(`\r\x1b[K${paint(line, ANSI.cyan, colOut)}`);
              else console.log(line);
            }
            if (remaining === 0) break;
            await new Promise((r) => setTimeout(r, 200));
          }
        } finally {
          process.removeListener('SIGINT', onStop);
        }
        if (process.stdout.isTTY) process.stdout.write('\n');
        if (stopped) {
          console.log('Watching stopped — the scheduled timer is unaffected. Cancel anytime with: shutpc abort');
          return 130;
        }
        console.log(paint(`⏰ ${info.scheduled.action} time reached.`, ANSI.bold + ANSI.yellow, colOut));
        return 0;
      }
      if (args.json) {
        printJson({
          executed: true,
          status: info.available ? 0 : 1,
          scheduled: info.scheduled,
          timers: info.timers,
        });
      } else if (!args.quiet) {
        for (const line of info.lines) {
          if (line.startsWith('⏰')) console.log(paint(line, ANSI.bold + ANSI.yellow, colOut));
          else if (line.startsWith('   ')) console.log(paint(line, ANSI.dim, colOut));
          else if (line.startsWith('No shutdown')) console.log(paint(line, ANSI.green, colOut));
          else console.log(line);
        }
        if (!info.available) {
          console.error(`Error: could not determine the scheduled shutdown state on ${plan.platform}.`);
        }
      }
      return info.available ? 0 : 1;
    }

    let userChoseNoSudo = false;
    const needsConfirm =
      CONFIRM_ACTIONS.has(action) && !args.yes && !args.dryRun && Boolean(plan.argv);
    if (needsConfirm) {
      if (!process.stdin.isTTY) {
        console.error(
          'Error: refusing to run a power action without confirmation in a non-terminal. ' +
            'Re-run with --yes, or preview first with --dry-run.'
        );
        return 2;
      }
      const answer = (await ensureRl().question('Proceed? [y/N] ')).trim();
      if (!/^y(es)?$/i.test(answer)) {
        console.log('Cancelled — nothing was executed.');
        return 130;
      }
      if (capability && capability.level === 'challenge' && args.sudoMode === 'auto') {
        const choice = (
          await ensureRl().question('logind needs a password for this. Use sudo, or run without sudo and answer the system prompt? [sudo|user] [sudo]: ')
        )
          .trim()
          .toLowerCase();
        if (choice === 'user' || choice === 'no' || choice === 'n') {
          userChoseNoSudo = true;
          plan = pcnap.buildPlan(action, { ...buildOpts, delaySec: effectiveDelay, sudoMode: 'never' });
          if (args.countdown) immediatePlan = plan;
          console.log('Running without sudo — watch for the system authentication prompt.');
        }
      }
    }

    if (args.countdown && action !== 'awake') {
      if (rl) {
        rl.close();
        rl = null;
      }
      let cancelled = false;
      const onSigint = () => {
        cancelled = true;
      };
      process.on('SIGINT', onSigint);
      let lastShown = null;
      try {
        await pcnap.runCountdown({
          target,
          format: tickFormat,
          intervalMs: 200,
          isCancelled: () => cancelled,
          onTick: (remaining, rendered) => {
            if (args.quiet || args.json || remaining === lastShown) return;
            lastShown = remaining;
            if (process.stdout.isTTY) {
              const hint = DETACH_ON_INTERRUPT.has(action) ? 'Ctrl-C keeps timer running' : 'Ctrl-C cancels';
              process.stdout.write(`\r\x1b[K⏳ ${rendered} left — ${action} at ${pcnap.formatClock(target)} (${hint})`);
            } else {
              console.log(`⏳ ${rendered} left — ${action} at ${pcnap.formatClock(target)}`);
            }
          },
        });
      } catch (err) {
        process.removeListener('SIGINT', onSigint);
        if (process.stdout.isTTY && !args.json) process.stdout.write('\n');
        if (err && err.code === 'PCNAP_COUNTDOWN_CANCELLED') {
          if (DETACH_ON_INTERRUPT.has(action)) {
            // Ctrl-C keeps the timer: hand the remaining time to the OS
            // scheduler and exit — the shutdown/reboot still fires.
            try {
              const nativeDelay = Math.max(1, lastShown ?? delaySec);
              const nativePlan = pcnap.buildPlan(action, {
                ...buildOpts,
                delaySec: nativeDelay,
                sudoMode: userChoseNoSudo || (capability && capability.level === 'yes') ? 'never' : args.sudoMode,
              });
              const result = pcnap.runPlan(nativePlan);
              if (result.status !== 0) {
                console.error(`Command failed with exit code ${result.status}: ${nativePlan.displayCommand}`);
                return result.status || 1;
              }
              if (!args.quiet && !args.json) {
                console.log(`⏳ Timer continues in background — ${action} in ${pcnap.formatDuration(nativeDelay)} (at ${pcnap.formatClock(new Date(Date.now() + nativeDelay * 1000))}). Check with: shutpc timer · Cancel with: shutpc abort`);
              }
              return 0;
            } catch (nativeErr) {
              console.error(`Error: could not keep the timer running in the background (${nativeErr.message}). Countdown cancelled — nothing was executed.`);
              return 130;
            }
          }
          console.error('Countdown cancelled — nothing was executed.');
          return 130;
        }
        throw err;
      }
      process.removeListener('SIGINT', onSigint);
      if (process.stdout.isTTY && !args.quiet && !args.json) process.stdout.write('\n');
    }

    // Timed awake hold: spawn the holder (systemd-inhibit / caffeinate /
    // PowerShell) and tick a visible countdown alongside it. Runs when
    // --countdown is given, or by default in a terminal; in scripts
    // (non-TTY without --countdown) the holder simply blocks silently.
    let awakeExecuted = false;
    if (action === 'awake' && delaySec > 0 && !args.dryRun && (args.countdown || process.stdout.isTTY)) {
      const child = pcnap.spawnPlan(plan);
      let holderFailure = null;
      let cancelReason = null;
      const childExit = new Promise((resolve) => {
        child.on('error', (error) => {
          holderFailure = { code: 1, signal: null, error };
          cancelReason = 'holder';
          resolve({ code: 1, signal: null });
        });
        child.on('exit', (code, signal) => {
          if (Date.now() < target.getTime() - 1000) {
            holderFailure = { code, signal };
            cancelReason = 'holder';
          }
          resolve({ code, signal });
        });
      });
      let cancelled = false;
      const onSigintAwake = () => {
        cancelled = true;
        cancelReason = 'user';
      };
      process.on('SIGINT', onSigintAwake);
      let lastShown = null;
      try {
        await pcnap.runCountdown({
          target,
          format: tickFormat,
          intervalMs: 200,
          isCancelled: () => cancelled,
          onTick: (remaining, rendered) => {
            if (args.quiet || args.json || remaining === lastShown) return;
            lastShown = remaining;
            if (process.stdout.isTTY) {
              process.stdout.write(`\r\x1b[K⏳ ${rendered} left — awake until ${pcnap.formatClock(target)} (Ctrl-C releases)`);
            } else {
              console.log(`⏳ ${rendered} left — awake until ${pcnap.formatClock(target)}`);
            }
          },
        });
      } catch (err) {
        process.removeListener('SIGINT', onSigintAwake);
        try {
          child.kill('SIGINT');
        } catch { /* already gone */ }
        await Promise.race([childExit, new Promise((r) => setTimeout(r, 3000))]);
        try {
          child.kill('SIGKILL');
        } catch { /* already gone */ }
        if (process.stdout.isTTY && !args.json) process.stdout.write('\n');
        if (cancelReason === 'holder') {
          console.error(
            `Error: the keep-awake helper exited early (${holderFailure && holderFailure.error ? holderFailure.error.message : `code ${holderFailure && holderFailure.code}`}). Run "shutpc doctor" to check the required tools.`
          );
          return 1;
        }
        console.error('Awake hold cancelled — released.');
        return 130;
      }
      process.removeListener('SIGINT', onSigintAwake);
      const exitInfo = await childExit;
      awakeExecuted = true;
      if (process.stdout.isTTY && !args.quiet && !args.json) process.stdout.write('\n');
      if (exitInfo.code !== 0 && exitInfo.code !== null) {
        console.error(`Keep-awake helper exited with code ${exitInfo.code}.`);
        return exitInfo.code || 1;
      }
    }

    if (!awakeExecuted) {
    try {
      const result = pcnap.runPlan(plan, { dryRun: args.dryRun });
      if (result.status !== 0) {
        if (args.json) printJson({ executed: false, status: result.status });
        console.error(`Command failed with exit code ${result.status}: ${plan.displayCommand}`);
        return result.status || 1;
      }
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 1;
    }
    }

    if (args.json) {
      printJson({ executed: !args.dryRun, status: 0 });
    } else if (!args.quiet) {
      let doneLine;
      if (args.dryRun) {
        doneLine = 'Dry run only — nothing was executed. Remove --dry-run to run it for real.';
      } else if (action === 'abort') {
        doneLine = 'Abort requested.';
      } else if (action === 'status') {
        doneLine = 'Done.';
      } else if (action === 'awake') {
        doneLine = delaySec > 0 ? `Done — awake hold finished (${formattedDelay}).` : 'Done — awake released.';
      } else if (args.countdown) {
        doneLine = `Done — executed: ${plan.displayCommand}`;
      } else if (delaySec > 0) {
        const suffix = ['shutdown', 'reboot', 'halt'].includes(action)
          ? ' Check with: shutpc timer · Cancel with: shutpc abort'
          : ' Check with: shutpc timer';
        doneLine = `Done — ${action} scheduled in ${formattedDelay} (at ${pcnap.formatClock(target)}).${suffix}`;
      } else {
        doneLine = `Done — executed: ${plan.displayCommand}`;
      }
      console.log(paint(doneLine, ANSI.green, colOut));
    }
    return 0;
  } finally {
    if (rl) rl.close();
  }
}

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(`Error: ${err && err.message ? err.message : err}`);
      process.exitCode = 1;
    });
}

module.exports = { main, parseArgs, route, HELP, DETACH_ON_INTERRUPT };
