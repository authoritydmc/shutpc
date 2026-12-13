#!/usr/bin/env node
'use strict';

const readline = require('node:readline/promises');

const pcnap = require('../lib');
const { version } = require('../package.json');

class UsageError extends Error {}

const CONFIRM_ACTIONS = new Set(['shutdown', 'reboot', 'halt', 'suspend', 'hibernate', 'hybrid-sleep', 'logoff']);

const HELP = `
pcnap ${version} — shutdown, reboot, sleep & more from the terminal (Linux, macOS, Windows)

Usage:
  pcnap <action> [time] [options]
  pcnap [time]                      (shortcut for: pcnap shutdown [time])
  pcnap --in <time>                 (shortcut for: pcnap shutdown --in <time>)
  pcnap                             (interactive menu, in a terminal)

Actions:
  shutdown | off | poweroff        power off              (--in 90m)
  reboot | restart                 restart
  halt                             halt (power off as well on macOS/Windows)
  suspend | sleep                  suspend / sleep
  hibernate                        hibernate
  hybrid-sleep                     hybrid sleep
  logoff | logout                  log off current session
  lock                             lock screen
  abort | cancel                   cancel a scheduled shutdown
  status                           show scheduled jobs where the OS exposes them

Time (smart conversion — every form means the same thing):
  --in 90m          --in 90            --in 1.5h       --in "1h 30m"
  --in 1h30m        --in 3400s         --in 2h30m      --in "1 hour 30 minutes"
  --in PT1H30M      --in 1:30          (90m / 1.5h / 1h30m all display as "1h 30m")
  --at 23:30        --at tomorrow 07:00   --at 2026-12-25T07:00
  --delay 5400      (bare --delay numbers are seconds; bare --in numbers are minutes)
  Units: s sec m min h hr d w   ·   A bare action with "now" or no time runs immediately.

Countdown & format:
  --countdown                       pcnap stays open, shows a live countdown,
                                      then runs the action at zero (closing the
                                      terminal or Ctrl-C cancels). Default mode
                                      hands the timer to the OS and exits at once.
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
  npx pcnap shutdown --in 90m                       # off in 1.5 hours
  npx pcnap off 1h30m
  npx pcnap 90m                                     # same thing
  npx pcnap reboot --at 23:30
  pcnap sleep --in 30m --countdown --format clock   # watch 00:30:00 … 00:00:00, then sleep
  pcnap shutdown --in 3400s --dry-run               # preview the exact OS command
  pcnap abort                                       # cancel a scheduled shutdown

Safety: without --yes pcnap asks before power actions. --dry-run runs nothing.
Cancel native schedules with: pcnap abort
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
  ['abort', 'Cancel scheduled shutdown'],
  ['status', 'Status'],
];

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
    countdown: false,
    format: undefined,
    sudoMode: 'auto',
    quiet: false,
    verbose: false,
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
          throw new UsageError(`Unknown flag "${token}". Run "pcnap --help" for all options.`);
        }
        args.positional.push(token);
      }
    }
  }
  return args;
}

/**
 * Router: turn positionals into { action, in/at/delayValue }.
 *   pcnap shutdown 90m   pcnap 90m   pcnap 23:30   pcnap shutdown 23:30
 *   pcnap --in 90m       pcnap --at 23:30
 */
function route(args) {
  const specified = ['--in', '--at', '--delay'].filter(
    (_, idx) =>
      [args.inValue, args.atValue, args.delayValue][idx] !== undefined
  );
  if (specified.length > 1) {
    throw new UsageError('Give only one of --in, --at or --delay');
  }

  let action = null;
  let rest = [...args.positional];

  const applyTimePositional = (value) => {
    if (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined) {
      throw new UsageError(`Unexpected extra time "${value}" — you already gave --in/--at/--delay`);
    }
    if (isClockTime(value)) args.atValue = value;
    else args.inValue = value;
  };

  if (rest.length > 0) {
    let canonical = null;
    try {
      canonical = pcnap.normalizeAction(rest[0]);
    } catch {
      canonical = null;
    }
    if (canonical) {
      action = canonical;
      rest = rest.slice(1);
    } else if (isClockTime(rest[0])) {
      action = 'shutdown';
      applyTimePositional(rest[0]);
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
        applyTimePositional(rest[0]);
        rest = rest.slice(1);
      } else {
        // Re-throw as the friendly unknown-action error.
        pcnap.normalizeAction(rest[0]);
      }
    }
  }

  if (rest.length > 0) {
    if (!action) throw new UsageError(`Unexpected argument "${rest[0]}"`);
    applyTimePositional(rest[0]);
    rest = rest.slice(1);
  }
  if (rest.length > 0) {
    throw new UsageError(`Unexpected extra arguments: ${rest.join(' ')}`);
  }

  if (!action && (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined || args.countdown)) {
    action = 'shutdown';
  }
  return action;
}

async function interactive(rl, args) {
  console.log('pcnap — what do you want to do?');
  MENU.forEach(([name, desc], idx) => console.log(`  ${idx + 1}) ${name.padEnd(14)} ${desc}`));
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
    const when = (await rl.question('When? e.g. 90m, 1h30m, 3400s, 23:30, now [now]: ')).trim();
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
    console.log(`pcnap ${version}`);
    return 0;
  }

  let rl = null;
  const ensureRl = () =>
    (rl ??= readline.createInterface({ input: process.stdin, output: process.stdout }));

  try {
    let action;
    try {
      action = route(args);
      if (!action && process.stdin.isTTY) {
        action = await interactive(ensureRl(), args);
      }
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 2;
    }

    if (!action) {
      console.error('Error: no action given. Run "pcnap --help", e.g. "pcnap shutdown --in 90m".\n');
      console.error(HELP);
      return 2;
    }

    if ((action === 'abort' || action === 'status') && (args.inValue !== undefined || args.atValue !== undefined || args.delayValue !== undefined)) {
      console.error(`Error: "${action}" does not take a time (--in/--at/--delay).`);
      return 2;
    }
    if (args.countdown && (action === 'abort' || action === 'status')) {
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

    const rawInput = args.inValue ?? args.atValue ?? args.delayValue;
    const formattedDelay = pcnap.formatCountdown(delaySec, target, format);
    const countdownNow = pcnap.formatCountdown(delaySec, target, format);

    const buildOpts = { delaySec, message: args.message, force: args.force, sudoMode: args.sudoMode };
    let plan;
    let immediatePlan = null;
    try {
      plan = args.countdown ? pcnap.buildPlan(action, { ...buildOpts, delaySec: 0 }) : pcnap.buildPlan(action, buildOpts);
      if (args.countdown) immediatePlan = plan;
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 2;
    }

    if (!args.quiet) {
      if (args.dryRun) console.log('🧪 Dry run — nothing will be executed.');
      const when =
        delaySec > 0
          ? ` — in ${formattedDelay}` + (rawInput !== undefined ? ` (from "${rawInput}")` : '') + ` · at ${pcnap.formatClock(target)}`
          : '';
      console.log(`${action === 'shutdown' ? '🛑' : '▶'} ${action}${when}`);
      if (args.countdown) {
        console.log(`⏳ Countdown: pcnap stays running (${countdownNow} left), then executes at zero.`);
        console.log(`   Command: ${immediatePlan && immediatePlan.displayCommand ? immediatePlan.displayCommand : '(informational — see note)'}`);
      } else if (plan.displayCommand) {
        console.log(`   Command: ${plan.displayCommand}`);
      }
      if (args.verbose) {
        console.log(
          `   platform=${plan.platform} delay=${delaySec}s needsSudo=${plan.needsSudo} usedSudo=${plan.usedSudo} format=${format}`
        );
      }
      if (plan.note) console.log(`   Note: ${plan.note}`);
      if (!args.countdown && delaySec > 0 && ['shutdown', 'reboot', 'halt'].includes(action) && !args.dryRun) {
        console.log('   Cancel anytime with: pcnap abort');
      }
    }

    if (args.countdown && args.dryRun) {
      if (!args.quiet) {
        console.log(`   First tick would show: ${countdownNow}`);
        console.log('Dry run only — nothing was executed. Remove --dry-run to run it for real.');
      }
      return 0;
    }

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
    }

    if (args.countdown) {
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
          format,
          intervalMs: 200,
          isCancelled: () => cancelled,
          onTick: (remaining, rendered) => {
            if (args.quiet || remaining === lastShown) return;
            lastShown = remaining;
            if (process.stdout.isTTY) {
              process.stdout.write(`\r\x1b[K⏳ ${rendered} left — ${action} at ${pcnap.formatClock(target)} (Ctrl-C cancels)`);
            } else {
              console.log(`⏳ ${rendered} left — ${action} at ${pcnap.formatClock(target)}`);
            }
          },
        });
      } catch (err) {
        process.removeListener('SIGINT', onSigint);
        if (process.stdout.isTTY) process.stdout.write('\n');
        if (err && err.code === 'PCNAP_COUNTDOWN_CANCELLED') {
          console.error('Countdown cancelled — nothing was executed.');
          return 130;
        }
        throw err;
      }
      process.removeListener('SIGINT', onSigint);
      if (process.stdout.isTTY && !args.quiet) process.stdout.write('\n');
    }

    try {
      const result = pcnap.runPlan(plan, { dryRun: args.dryRun });
      if (result.status !== 0) {
        console.error(`Command failed with exit code ${result.status}: ${plan.displayCommand}`);
        return result.status || 1;
      }
    } catch (err) {
      console.error(`Error: ${err.message}`);
      return 1;
    }

    if (!args.quiet) {
      if (args.dryRun) {
        console.log('Dry run only — nothing was executed. Remove --dry-run to run it for real.');
      } else if (action === 'abort') {
        console.log('Abort requested.');
      } else if (action === 'status') {
        console.log('Done.');
      } else if (args.countdown) {
        console.log(`Done — executed: ${plan.displayCommand}`);
      } else if (delaySec > 0) {
        console.log(`Done — ${action} scheduled in ${formattedDelay} (at ${pcnap.formatClock(target)}). Cancel with: pcnap abort`);
      } else {
        console.log(`Done — executed: ${plan.displayCommand}`);
      }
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

module.exports = { main, parseArgs, route, HELP };
