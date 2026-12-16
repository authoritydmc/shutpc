"""shutpc CLI — mirrors bin/pcnap.js in the Node build.

Shortest forms first: `shutpc 90m` (shutdown is the default action and
--in is optional), `shutpc in 90m`, `shutpc at 23:30`.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from datetime import datetime, timedelta
from types import SimpleNamespace

from . import __version__ as VERSION
from .actions import normalize_action
from .capability import probe_capability, describe_privilege
from .countdown import run_countdown, CountdownCancelled
from .execute import run_plan, spawn_plan
from .formats import resolve_format, format_countdown
from .platforms import build_plan
from .times import parse_duration, parse_at, seconds_until, format_clock, format_duration
from .doctor import diagnose
from .completions import generate_completions
from .status import get_status, has_active_timer
from .update import check_for_update

CONFIRM_ACTIONS = {"shutdown", "reboot", "halt", "suspend", "hibernate", "hybrid-sleep", "logoff"}
# Ctrl-C during an explicit --countdown for these actions does not cancel
# the timer: the remaining time is handed to the OS scheduler and shutpc
# exits, so the timer still fires (cancel later with `shutpc abort`).
DETACH_ON_INTERRUPT_ACTIONS = {"shutdown", "reboot", "halt"}

ANSI = {"reset": "\x1b[0m", "bold": "\x1b[1m", "dim": "\x1b[2m", "red": "\x1b[31m",
        "green": "\x1b[32m", "yellow": "\x1b[33m", "cyan": "\x1b[36m"}


def _paint(text, code, enabled):
    return f"{code}{text}{ANSI['reset']}" if enabled else text


def _color_enabled(args, is_tty):
    return not getattr(args, "no_color", False) and not os.environ.get("NO_COLOR") and bool(is_tty)
SHELLS = ["bash", "zsh", "fish", "powershell"]

MENU = [
    ("shutdown", "Power off"), ("reboot", "Restart"), ("halt", "Halt"),
    ("suspend", "Sleep / suspend"), ("hibernate", "Hibernate"),
    ("hybrid-sleep", "Hybrid sleep"), ("logoff", "Log off"), ("lock", "Lock screen"),
    ("awake", "Keep awake (caffeine mode)"), ("abort", "Cancel scheduled shutdown"),
    ("status", "Status"),
]

HELP = f"""
shutpc {VERSION} — shutdown, reboot, sleep & more from the terminal (Linux, macOS, Windows)

Aliases (same tool, after install): shutpc  nap  napnow  pcnap  shtudown  byeputer  shutdown-cli  poweroff-cli
Note: only "npx shutpc …" / "pipx install shutpc" fetches this package in one go; the other names are
commands you get after installing it once.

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
                                      default mode explicitly. With a timed
                                      awake hold, the countdown ticks alongside
                                      the hold instead.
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
  pipx run shutpc 90m                               # same via Python/pipx
  shutpc shutdown --in 90m                          # explicit form, same thing
  shutpc off 1h30m
  shutpc in 90m                                     # same thing
  shutpc at 23:30                                   # shutdown tonight 23:30
  shutpc reboot --at 23:30
  shutpc sleep --in 30m --countdown --format clock  # watch 00:30:00 … 00:00:00, then sleep
  shutpc awake --in 2h                              # stay awake 2h (download/render), then release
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
Man page: shutpc(1) — run "man shutpc" (bundled as man/shutpc.1; global
installs ship it automatically on Linux/macOS).
Native equivalents:  Linux: sudo shutdown -h +90 · sudo shutdown -c
                     macOS: sudo shutdown -h +90 · sudo killall shutdown
                     Windows: shutdown /s /t 5400 · shutdown /a
""".strip()


class UsageError(Exception):
    pass


def is_clock_time(value) -> bool:
    if not isinstance(value, str):
        return False
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", value.strip())
    return bool(m) and int(m[1]) <= 23 and int(m[2]) <= 59 and int(m[3] or 0) <= 59


def parse_args(argv):
    args = SimpleNamespace(
        positional=[], in_value=None, at_value=None, delay_value=None, message="",
        force=False, yes=False, dry_run=False, countdown=None, format=None,  # countdown: None = auto
        sudo_mode="auto", quiet=False, verbose=False, json=False, help=False, version=False,
        no_update_check=False, no_color=False,
    )
    i = 0
    argv = list(argv)
    while i < len(argv):
        token = argv[i]
        inline = None
        if token.startswith("--") and "=" in token:
            token, inline = token.split("=", 1)

        def take_value(flag, i=i, inline=inline):
            if inline is not None:
                return inline, i
            if i + 1 >= len(argv):
                raise UsageError(f"Flag {flag} needs a value (e.g. {flag} 90m)")
            return argv[i + 1], i + 1

        if token == "--":
            args.positional.extend(argv[i + 1:])
            break
        elif token in ("-h", "--help"):
            args.help = True
        elif token in ("-V", "--version"):
            args.version = True
        elif token in ("-y", "--yes"):
            args.yes = True
        elif token in ("-f", "--force"):
            args.force = True
        elif token in ("-n", "--dry-run"):
            args.dry_run = True
        elif token == "--countdown":
            args.countdown = True
        elif token in ("--no-countdown", "--detach"):
            args.countdown = False
        elif token == "--json":
            args.json = True
        elif token == "--no-update-check":
            args.no_update_check = True
        elif token == "--no-color":
            args.no_color = True
        elif token in ("-q", "--quiet"):
            args.quiet = True
        elif token in ("-v", "--verbose"):
            args.verbose = True
        elif token == "--no-sudo":
            args.sudo_mode = "never"
        elif token == "--sudo":
            args.sudo_mode = "always"
        elif token in ("--in", "--after"):
            args.in_value, i = take_value(token)
        elif token == "--at":
            args.at_value, i = take_value(token)
        elif token in ("--delay", "--timeout"):
            args.delay_value, i = take_value(token)
        elif token in ("-m", "--message"):
            args.message, i = take_value(token)
        elif token in ("--format", "--fmt", "--countdown-format"):
            args.format, i = take_value(token)
        elif re.fullmatch(r"-[yfvnq]+", token):
            for ch in token[1:]:
                if ch == "y":
                    args.yes = True
                elif ch == "f":
                    args.force = True
                elif ch == "n":
                    args.dry_run = True
                elif ch == "v":
                    args.verbose = True
                elif ch == "q":
                    args.quiet = True
        elif token.startswith("-m") and len(token) > 2:
            args.message = token[2:].lstrip("=")
        elif token.startswith("-") and token != "-":
            raise UsageError(f'Unknown flag "{token}". Run "shutpc --help" for all options.')
        else:
            args.positional.append(token)
        i += 1
    return args


def route(args):
    specified = [v for v in (args.in_value, args.at_value, args.delay_value) if v is not None]
    if len(specified) > 1:
        raise UsageError("Give only one of --in, --at or --delay")

    action = None
    rest = list(args.positional)

    def set_time(value, mode="auto"):
        if mode == "auto" and isinstance(value, str) and value.strip().lower() == "now":
            return
        if args.in_value is not None or args.at_value is not None or args.delay_value is not None:
            raise UsageError(f'Unexpected extra time "{value}" — you already gave --in/--at/--delay')
        if mode == "in":
            args.in_value = value
        elif mode == "at":
            args.at_value = value
        elif is_clock_time(value):
            args.at_value = value
        else:
            args.in_value = value

    def take_keyword_time(arr):
        kw = str(arr[0]).lower()
        if kw not in ("in", "after", "at"):
            return 0
        if len(arr) < 2:
            raise UsageError(f'"{arr[0]}" needs a time after it (e.g. shutpc {arr[0]} 90m)')
        set_time(arr[1], "at" if kw == "at" else "in")
        return 2

    if rest:
        first_lower = str(rest[0]).lower()
        canonical = None
        try:
            canonical = normalize_action(rest[0])
        except Exception:
            canonical = None
        if first_lower in ("in", "after", "at") and len(rest) >= 2:
            action = "shutdown"
            rest = rest[take_keyword_time(rest):]
        elif first_lower in ("timer", "timers") and len(rest) >= 2:
            # `shutpc timer 45m` sets a shutdown timer; bare `shutpc timer` shows status.
            action = "shutdown"
            consumed = take_keyword_time(rest[1:])
            if consumed:
                rest = rest[1 + consumed:]
            else:
                set_time(rest[1])
                rest = rest[2:]
        elif canonical:
            action = canonical
            rest = rest[1:]
        elif is_clock_time(rest[0]):
            action = "shutdown"
            set_time(rest[0])
            rest = rest[1:]
        else:
            try:
                parse_duration(rest[0], "m")
                parsed = True
            except Exception:
                parsed = False
            if parsed:
                action = "shutdown"
                set_time(rest[0])
                rest = rest[1:]
            else:
                normalize_action(rest[0])  # raises the friendly error

    if rest:
        if not action:
            raise UsageError(f'Unexpected argument "{rest[0]}"')
        consumed = take_keyword_time(rest)
        if consumed:
            rest = rest[consumed:]
        else:
            set_time(rest[0])
            rest = rest[1:]
    if rest:
        raise UsageError(f"Unexpected extra arguments: {' '.join(rest)}")
    if not action and (args.in_value is not None or args.at_value is not None
                       or args.delay_value is not None or args.countdown):
        action = "shutdown"
    return action


def resolve_delay(args, now=None):
    now = now or datetime.now()
    if args.at_value is not None:
        target = parse_at(args.at_value, now)
        return seconds_until(target, now), target
    if args.in_value is not None:
        delay = parse_duration(args.in_value, "m")
    elif args.delay_value is not None:
        delay = parse_duration(args.delay_value, "s")
    else:
        delay = 0
    return delay, now + timedelta(seconds=delay)


def run_doctor(args) -> int:
    report = diagnose()
    if args.json:
        print(json.dumps(report, indent=2))
        return 0 if report["ok"] else 1
    col = _color_enabled(args, sys.stdout.isatty())
    print(_paint(f"shutpc doctor — {report['platform']}/{report['arch']}, Python {report['python']}, shutpc {report['version']}", ANSI["bold"], col))
    if not report["supported"]:
        print(f'✗ Unsupported platform "{report["platform"]}". shutpc supports Linux, macOS and Windows.', file=sys.stderr)
        return 1
    root = "n/a (Windows)" if report["is_root"] is None else ("yes" if report["is_root"] else "no (sudo will be used where needed)")
    print(f"  running as root: {root}")
    if report.get("capabilities"):
        print("  logind capabilities (yes = no sudo needed · challenge = password prompt · na = sudo required):")
        for prop, level in report["capabilities"].items():
            print(f"    {prop}={level}")
    elif report["platform"] == "darwin":
        print("  macOS: shutdown-class actions always require sudo.")
    for tool in report["tools"]:
        status = tool["path"] if tool["found"] else f"NOT FOUND — {tool['purpose']}"
        print(f"  {_paint('✓' if tool['found'] else '✗', ANSI['green'] if tool['found'] else ANSI['red'], col)} {tool['name']:<16} {status}")
    print(_paint("✓ This machine can run shutpc actions." if report["ok"]
          else "✗ Some tools are missing (see above) — affected actions will fail with a clear error.",
          ANSI["green"] if report["ok"] else ANSI["red"], col))
    return 0 if report["ok"] else 1


def interactive(args) -> str:
    col = _color_enabled(args, sys.stdout.isatty())
    print(_paint("shutpc — what do you want to do?", ANSI["bold"], col))
    for idx, (name, desc) in enumerate(MENU, 1):
        print(f"  {_paint(f'{idx})', ANSI['cyan'], col)} {name:<14} {desc}")
    try:
        choice = input("Choose a number or type an action: ").strip()
        if choice.isdigit():
            picked = MENU[int(choice) - 1] if 1 <= int(choice) <= len(MENU) else None
            if not picked:
                raise UsageError(f'Menu choice "{choice}" is out of range')
            action = picked[0]
        else:
            action = normalize_action(choice)
        args.message = ""
        if action not in ("abort", "status"):
            prompt = ("Keep awake for how long? e.g. 2h, 30m [until Ctrl-C]: " if action == "awake"
                      else "When? e.g. 90m, 1h30m, 3400s, 23:30, now [now]: ")
            when = input(prompt).strip()
            if when and when.lower() != "now":
                if is_clock_time(when):
                    args.at_value = when
                else:
                    args.in_value = when
            args.message = input("Message to display (optional, blank for none): ").strip()
    except EOFError:
        raise UsageError("Interactive input closed") from None
    return action


def main(argv=None) -> int:
    # Windows consoles may default to cp1252, which cannot encode the
    # emoji/marker glyphs used in plan output (UnicodeEncodeError crash
    # caught by the Windows CI job). Force UTF-8 output everywhere.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        args = parse_args(argv)
    except UsageError as err:
        print(f"Error: {err}", file=sys.stderr)
        return 2
    if args.help:
        print(HELP)
        return 0
    if args.version:
        print(f"shutpc {VERSION}")
        return 0

    first = str(args.positional[0]).lower() if args.positional else None
    if first == "doctor":
        if len(args.positional) > 1:
            print(f"Error: unexpected extra arguments: {' '.join(args.positional[1:])}", file=sys.stderr)
            return 2
        return run_doctor(args)
    if first == "completions":
        shell = str(args.positional[1]).lower() if len(args.positional) > 1 else None
        if not shell or shell not in SHELLS or len(args.positional) > 2:
            print(f"Error: usage: shutpc completions <{'|'.join(SHELLS)}>", file=sys.stderr)
            return 2
        print(generate_completions(shell))
        return 0

    # Periodic update check: every few runs, TTY only, notice on stderr so
    # --json/stdout consumers are never disturbed (opt out: --no-update-check).
    if not args.no_update_check and not args.json and not args.quiet and sys.stdout.isatty():
        try:
            notice = check_for_update(VERSION)
            if notice:
                print(notice, file=sys.stderr)
        except Exception:
            pass

    try:
        action = route(args)
        if not action:
            # Bare "shutpc": when a timer is already active, showing its
            # status is the useful default — ahead of the menu/no-action error.
            try:
                if has_active_timer(get_status()):
                    action = "status"
            except Exception:
                pass
        if not action and sys.stdin.isatty():
            action = interactive(args)
    except (UsageError, ValueError, TypeError) as err:
        print(f"Error: {err}", file=sys.stderr)
        return 2

    if not action:
        print('Error: no action given. Run "shutpc --help", e.g. "shutpc shutdown --in 90m".\n', file=sys.stderr)
        print(HELP, file=sys.stderr)
        return 2
    if action in ("abort", "status") and (args.in_value is not None or args.at_value is not None or args.delay_value is not None):
        print(f'Error: "{action}" does not take a time (--in/--at/--delay).', file=sys.stderr)
        return 2
    if args.countdown and action == "abort":
        print(f'Error: --countdown does not apply to "{action}".', file=sys.stderr)
        return 2

    try:
        fmt = resolve_format(args.format)
        delay_sec, target = resolve_delay(args)
    except (UsageError, ValueError, TypeError) as err:
        print(f"Error: {err}", file=sys.stderr)
        return 2

    # Countdown mode is opt-in (--countdown only). By default the timer is
    # handed to the OS scheduler and shutpc exits like a normal command.
    # args.countdown is tri-state so --no-countdown/--detach stay accepted.
    tick_fmt = fmt if args.format is not None else "clock"

    raw_input = args.in_value if args.in_value is not None else (args.at_value if args.at_value is not None else args.delay_value)
    formatted_delay = format_countdown(delay_sec, target, fmt)
    tick_delay = format_countdown(delay_sec, target, tick_fmt)
    effective_delay = 0 if (args.countdown and action != "awake") else delay_sec
    try:
        plan = build_plan(action, delay_sec=effective_delay, message=args.message,
                          force=args.force, sudo_mode=args.sudo_mode)
    except (UsageError, ValueError, TypeError) as err:
        print(f"Error: {err}", file=sys.stderr)
        return 2
    immediate_plan = plan if args.countdown else None

    # Linux/logind capability (mirrors the Node CLI): no sudo when allowed.
    capability = None
    is_root_now = hasattr(os, "getuid") and os.getuid() == 0
    if plan["platform"] == "linux" and plan["needs_sudo"] and not is_root_now:
        capability = probe_capability(action, platform=plan["platform"])
        if capability["level"] == "yes" and args.sudo_mode == "auto":
            plan = build_plan(action, delay_sec=effective_delay, message=args.message,
                              force=args.force, sudo_mode="never")
            if args.countdown:
                immediate_plan = plan
            plan["note"] = " ".join(p for p in [plan["note"], capability["detail"]] if p)
        elif capability["level"] == "challenge" and args.sudo_mode == "auto":
            plan["note"] = " ".join(p for p in [plan["note"],
                f'{capability["detail"]} In a terminal shutpc will ask: sudo, or the logind password prompt.'] if p)
        elif capability["level"] == "na":
            plan["note"] = " ".join(p for p in [plan["note"], capability["detail"]] if p)

    def make_report(**extra):
        report = {
            "tool": "shutpc", "version": VERSION, "action": action,
            "platform": plan["platform"], "delaySec": delay_sec,
            "target": target.astimezone().isoformat(), "formattedDelay": formatted_delay,
            "input": str(raw_input) if raw_input is not None else None,
            "message": args.message, "force": args.force, "countdown": args.countdown,
            "dryRun": args.dry_run, "format": fmt, "command": plan["display_command"],
            "argv": plan["argv"], "needsSudo": plan["needs_sudo"], "usedSudo": plan["used_sudo"],
            "note": plan["note"] or "", "capability": capability["level"] if capability else None,
        }
        report.update(extra)
        return report

    def print_json(**extra):
        print(json.dumps(make_report(**extra)))

    col_out = _color_enabled(args, sys.stdout.isatty())

    # Real status/timer reports are one-liners — skip the plan header
    # (command/note chatter) unless --dry-run previews it or --verbose asks.
    if not args.quiet and not args.json and not (action == "status" and not args.dry_run and not args.verbose):
        if args.dry_run:
            print(_paint("🧪 Dry run — nothing will be executed.", ANSI["yellow"], col_out))
        if action == "awake":
            when = (f" — keep awake for {formatted_delay}"
                    + (f' (from "{raw_input}")' if raw_input is not None else "")
                    + f" · until {format_clock(target)}") if delay_sec > 0 else " — keep awake until Ctrl-C"
        elif delay_sec > 0:
            when = (f" — in {formatted_delay}"
                    + (f' (from "{raw_input}")' if raw_input is not None else "")
                    + f" · at {format_clock(target)}")
        else:
            when = ""
        print(_paint(f"{'🛑' if action == 'shutdown' else '▶'} {action}{when}", ANSI["bold"], col_out))
        if args.countdown or (action == "awake" and delay_sec > 0 and sys.stdout.isatty()):
            if action == "awake":
                print(_paint(f"⏳ Countdown: shutpc stays running ({tick_delay} left), keeping this machine awake until then.", ANSI["cyan"], col_out))
            else:
                print(_paint(f"⏳ Countdown: shutpc stays running ({tick_delay} left), then executes at zero.", ANSI["cyan"], col_out))
            cmd = (immediate_plan or plan)["display_command"]
            print(f"   Command: {cmd if cmd else '(informational — see note)'}")
        elif plan["display_command"]:
            print(f"   Command: {plan['display_command']}")
        if plan["needs_sudo"] or capability:
            print(f"   Privilege: {describe_privilege(plan, capability)}")
        if args.verbose:
            print(f"   platform={plan['platform']} delay={delay_sec}s needsSudo={plan['needs_sudo']} usedSudo={plan['used_sudo']} format={fmt}")
        if plan["note"]:
            print(f"   Note: {plan['note']}")
        if not args.countdown and delay_sec > 0 and not args.dry_run:
            if action in ("shutdown", "reboot", "halt"):
                print(_paint("   Check anytime with: shutpc timer · Cancel anytime with: shutpc abort", ANSI["dim"], col_out))
            else:
                print(_paint("   Check anytime with: shutpc timer", ANSI["dim"], col_out))

    if args.countdown and args.dry_run:
        if args.json:
            print_json(executed=False)
        elif not args.quiet:
            print(f"   First tick would show: {formatted_delay}")
            print("Dry run only — nothing was executed. Remove --dry-run to run it for real.")
        return 0

    if action == "status" and not args.dry_run:
        info = get_status(platform=plan["platform"])
        if args.countdown and info["scheduled"] and info["scheduled"].get("target") \
                and not args.json and not args.quiet:
            # Live watch of an already-scheduled timer: observe only — Ctrl-C
            # stops watching, the scheduled timer itself is unaffected.
            target_epoch = info["scheduled"]["targetEpochSec"]
            target_dt = datetime.fromtimestamp(target_epoch)
            stopped = False
            last_remaining = None
            try:
                while not stopped:
                    remaining = max(0, int(round(target_epoch - time.time())))
                    if remaining != last_remaining:
                        last_remaining = remaining
                        rendered = format_countdown(remaining, target_dt, tick_fmt)
                        line = (f"⏳ {rendered} left — {info['scheduled']['action']} at "
                                f"{format_clock(target_dt)} (Ctrl-C stops watching; timer unaffected)")
                        if sys.stdout.isatty():
                            sys.stdout.write(f"\r\x1b[K{_paint(line, ANSI['cyan'], col_out)}")
                            sys.stdout.flush()
                        else:
                            print(line)
                    if remaining == 0:
                        break
                    time.sleep(0.2)
            except KeyboardInterrupt:
                stopped = True
            if sys.stdout.isatty() and not args.json:
                print()
            if stopped:
                print("Watching stopped — the scheduled timer is unaffected. Cancel anytime with: shutpc abort")
                return 130
            print(_paint(f"⏰ {info['scheduled']['action']} time reached.", ANSI["bold"] + ANSI["yellow"], col_out))
            return 0
        if args.json:
            print_json(executed=True, status=0 if info["available"] else 1,
                       scheduled=info["scheduled"], timers=info["timers"])
        elif not args.quiet:
            for line in info["lines"]:
                if line.startswith("⏰"):
                    print(_paint(line, ANSI["bold"] + ANSI["yellow"], col_out))
                elif line.startswith("   "):
                    print(_paint(line, ANSI["dim"], col_out))
                elif line.startswith("No shutdown"):
                    print(_paint(line, ANSI["green"], col_out))
                else:
                    print(line)
            if not info["available"]:
                print(f'Error: could not determine the scheduled shutdown state on {plan["platform"]}.', file=sys.stderr)
        return 0 if info["available"] else 1

    user_chose_no_sudo = False
    needs_confirm = action in CONFIRM_ACTIONS and not args.yes and not args.dry_run and bool(plan["argv"])
    if needs_confirm:
        if not sys.stdin.isatty():
            print("Error: refusing to run a power action without confirmation in a non-terminal. "
                  "Re-run with --yes, or preview first with --dry-run.", file=sys.stderr)
            return 2
        try:
            answer = input("Proceed? [y/N] ").strip()
        except EOFError:
            answer = ""
        if not re.fullmatch(r"y(es)?", answer, re.IGNORECASE):
            print("Cancelled — nothing was executed.")
            return 130
        if capability and capability["level"] == "challenge" and args.sudo_mode == "auto":
            try:
                choice = input("logind needs a password for this. Use sudo, or run without sudo and answer the system prompt? [sudo|user] [sudo]: ").strip().lower()
            except EOFError:
                choice = ""
            if choice in ("user", "no", "n"):
                user_chose_no_sudo = True
                plan = build_plan(action, delay_sec=effective_delay, message=args.message,
                                  force=args.force, sudo_mode="never")
                if args.countdown:
                    immediate_plan = plan
                print("Running without sudo — watch for the system authentication prompt.")

    # Generic (--countdown) wait-then-execute path (not for awake holds).
    if args.countdown and action != "awake":
        last_shown = [None]

        def _tick(remaining, rendered):
            if args.quiet or args.json or remaining == last_shown[0]:
                return
            last_shown[0] = remaining
            if sys.stdout.isatty():
                hint = "Ctrl-C keeps timer running" if action in DETACH_ON_INTERRUPT_ACTIONS else "Ctrl-C cancels"
                sys.stdout.write(f"\r\x1b[K⏳ {rendered} left — {action} at {format_clock(target)} ({hint})")
                sys.stdout.flush()
            else:
                print(f"⏳ {rendered} left — {action} at {format_clock(target)}")

        try:
            run_countdown(target, tick_fmt, on_tick=_tick, interval_ms=200)
        except (CountdownCancelled, KeyboardInterrupt):
            if sys.stdout.isatty() and not args.json:
                print()
            if action in DETACH_ON_INTERRUPT_ACTIONS and not args.dry_run:
                # Ctrl-C keeps the timer: hand the remaining time to the OS
                # scheduler and exit — the shutdown/reboot still fires.
                try:
                    native_delay = max(1, last_shown[0] if last_shown[0] is not None else delay_sec)
                    sudo_mode = "never" if (user_chose_no_sudo or (capability and capability["level"] == "yes")) else args.sudo_mode
                    native_plan = build_plan(action, delay_sec=native_delay, message=args.message,
                                             force=args.force, sudo_mode=sudo_mode)
                    result = run_plan(native_plan)
                    if result["status"] != 0:
                        print(f'Command failed with exit code {result["status"]}: {native_plan["display_command"]}', file=sys.stderr)
                        return result["status"] or 1
                    if not args.quiet and not args.json:
                        print(f"⏳ Timer continues in background — {action} in {format_duration(native_delay)} "
                              f"(at {format_clock(datetime.now() + timedelta(seconds=native_delay))}). "
                              "Check with: shutpc timer · Cancel with: shutpc abort")
                    return 0
                except Exception as err:
                    print(f"Error: could not keep the timer running in the background ({err}). "
                          "Countdown cancelled — nothing was executed.", file=sys.stderr)
                    return 130
            print("Countdown cancelled — nothing was executed.", file=sys.stderr)
            return 130
        if sys.stdout.isatty() and not args.quiet and not args.json:
            print()

    # Timed awake hold: holder process runs alongside a visible countdown.
    awake_executed = False
    if action == "awake" and delay_sec > 0 and not args.dry_run and (args.countdown or sys.stdout.isatty()):
        try:
            child = spawn_plan(plan)
        except OSError as err:
            print(f'Error: could not start the keep-awake helper: {err}. Run "shutpc doctor" to check the required tools.', file=sys.stderr)
            return 1
        state = {"cancel_reason": None, "holder_failure": None}
        last_shown = [None]

        def _is_cancelled():
            if state["cancel_reason"]:
                return True
            rc = child.poll()
            if rc is not None and time.time() < target.timestamp() - 1:
                state["holder_failure"] = rc
                state["cancel_reason"] = "holder"
                return True
            return False

        def _tick_awake(remaining, rendered):
            if args.quiet or args.json or remaining == last_shown[0]:
                return
            last_shown[0] = remaining
            if sys.stdout.isatty():
                sys.stdout.write(f"\r\x1b[K⏳ {rendered} left — awake until {format_clock(target)} (Ctrl-C releases)")
                sys.stdout.flush()
            else:
                print(f"⏳ {rendered} left — awake until {format_clock(target)}")

        try:
            run_countdown(target, tick_fmt, on_tick=_tick_awake, interval_ms=200, is_cancelled=_is_cancelled)
        except (CountdownCancelled, KeyboardInterrupt):
            if state["cancel_reason"] != "holder":
                state["cancel_reason"] = "user"
            try:
                child.send_signal(2)  # SIGINT
            except Exception:
                pass
            try:
                child.wait(timeout=3)
            except Exception:
                try:
                    child.kill()
                except Exception:
                    pass
            if sys.stdout.isatty() and not args.json:
                print()
            if state["cancel_reason"] == "holder":
                print(f'Error: the keep-awake helper exited early (code {state["holder_failure"]}). '
                      'Run "shutpc doctor" to check the required tools.', file=sys.stderr)
                return 1
            print("Awake hold cancelled — released.", file=sys.stderr)
            return 130
        rc = child.wait()
        awake_executed = True
        if sys.stdout.isatty() and not args.quiet and not args.json:
            print()
        if rc != 0:
            print(f"Keep-awake helper exited with code {rc}.", file=sys.stderr)
            return rc if rc > 0 else 1

    if not awake_executed:
        try:
            result = run_plan(plan, dry_run=args.dry_run)
        except OSError as err:
            print(f"Error: {err}", file=sys.stderr)
            return 1
        if result["status"] != 0:
            if args.json:
                print_json(executed=False, status=result["status"])
            print(f"Command failed with exit code {result['status']}: {plan['display_command']}", file=sys.stderr)
            return result["status"] or 1

    if args.json:
        print_json(executed=not args.dry_run, status=0)
    elif not args.quiet:
        if args.dry_run:
            done_line = "Dry run only — nothing was executed. Remove --dry-run to run it for real."
        elif action == "abort":
            done_line = "Abort requested."
        elif action == "status":
            done_line = "Done."
        elif action == "awake":
            done_line = f"Done — awake hold finished ({formatted_delay})." if delay_sec > 0 else "Done — awake released."
        elif args.countdown:
            done_line = f"Done — executed: {plan['display_command']}"
        elif delay_sec > 0:
            suffix = (" Check with: shutpc timer · Cancel with: shutpc abort"
                      if action in ("shutdown", "reboot", "halt") else " Check with: shutpc timer")
            done_line = f"Done — {action} scheduled in {formatted_delay} (at {format_clock(target)}).{suffix}"
        else:
            done_line = f"Done — executed: {plan['display_command']}"
        print(_paint(done_line, ANSI["green"], col_out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
