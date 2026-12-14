# shutpc

[![npm version](https://img.shields.io/npm/v/shutpc.svg)](https://www.npmjs.com/package/shutpc)
[![CI](https://github.com/authoritydmc/shutpc/actions/workflows/ci.yml/badge.svg)](https://github.com/authoritydmc/shutpc/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Shut down, reboot, sleep, hibernate — or keep your PC awake — from the terminal, on Linux, macOS and Windows. One friendly command, smart time parsing, live countdowns, zero dependencies.**

```sh
npx shutpc 90m        # shutdown in 90 minutes — shutdown is the default
                      # action and --in is optional, so the time is enough
# explicit form, identical result:
npx shutpc shutdown --in 90m
```

shutpc converts your time, shows the plan in plain words (`in 1h 30m · at 04:00`
→ `shutdown -h +90`), tells you exactly which privilege path it will use
(no sudo on Fedora desktops where logind allows it; sudo where required),
asks you to confirm, and hands the timer to your operating system.

### Every name works

The published package is **`shutpc`**, but after installing it, *all* of these
commands run the same tool — pick whichever your fingers remember:

| Command | How to get it |
|---|---|
| `shutpc` | `npx shutpc …` or global install |
| `nap` · `napnow` · `pcnap` · `shtudown` · `byeputer` · `shutdown-cli` · `poweroff-cli` | after `npm install -g shutpc` (all are installed as commands) |

Only `npx shutpc` fetches the package in one step; the other names exist as
post-install aliases (npm only resolves the actual package name).

## Man page & help

```sh
man shutpc            # after a global install (the package ships man/shutpc.1)
shutpc --help         # condensed help in the terminal
```

From a clone (no install): `man -l man/shutpc.1`, or install it yourself:

```sh
mkdir -p ~/.local/share/man/man1 && cp man/shutpc.1 ~/.local/share/man/man1/
man shutpc            # macOS: use ~/share/man/man1 or `man -l man/shutpc.1`
```

## Install

```sh
npx shutpc shutdown --in 90m        # one-off, nothing installed
npm install -g shutpc               # or: pnpm add -g shutpc · bun add -g shutpc
shutpc shutdown --in 90m
```

Requires Node.js ≥ 22 (current LTS). No dependencies — shutpc only shells out to the tools
your OS already ships (`shutdown`, `systemctl`, `pmset`, `caffeinate`, …).

Shell completions: `shutpc completions bash|zsh|fish|powershell` (see below).

## The 1.5-hour shutdown

| You type | shutpc shows | Linux runs | macOS runs | Windows runs |
|---|---|---|---|---|
| `shutpc 90m` | `in 1h 30m · at 04:00` | `shutdown -h +90` (via sudo or logind — see *Privilege*) | `sudo shutdown -h +90` | `shutdown /s /t 5400` |
| `shutpc shutdown --in 90m` | same (explicit form) | same | same | same |
| `npx shutpc off 1h30m` | same | same | same | same |
| `shutpc in 90m` / `shutpc 90m` | same | same | same | same |

Cancel it any time: `shutpc abort`.

## Smart time input

Type time the way you think; shutpc converts everything to one canonical
duration **and** the wall-clock time it will fire:

| Input | Means | Canonical display |
|---|---|---|
| `--in 90m` · `--in 90` · `--in 1.5h` · `--in 1h30m` · `--in "1h 30m"` · `--in "1 hour 30 minutes"` · `--in PT1H30M` · `--in 1:30` | 1.5 hours | `1h 30m` |
| `--in 3400s` | 56m 40s | `56m 40s` (exact on Windows; Linux/macOS round **up** to whole minutes and say so) |
| `--in 2d` | 2 days | `2d` |
| `--at 23:30` · `shutpc at 23:30` | tonight 23:30 (tomorrow if already past) | computed from now |
| `--at tomorrow 07:00` · `--at 2026-12-25T07:00` | absolute | computed from now |
| `--delay 5400` | seconds (bare `--delay` numbers are **seconds**; bare `--in` numbers are **minutes**, like `shutdown +90`) | `1h 30m` |

Units: `s sec m min h hr d w`, decimals allowed (`1.5h`). Verbal routes work
everywhere: `shutpc in 90m`, `shutpc at 23:30`, `shutpc shutdown in 90m`.
A missing time means **now**.

## Awake mode (caffeine) — keep the PC awake

For long downloads, renders, builds or presentations:

```sh
shutpc awake --in 2h         # stay awake 2 hours (live countdown ticks in a
                             # terminal; add --countdown to force ticks in scripts)
shutpc awake                 # stay awake until you press Ctrl-C
# `caffeine` and `keep-awake` are aliases for `awake`
```

| OS | How it works |
|---|---|
| Linux | `systemd-inhibit --what=idle --mode=block … sleep <secs>` — a logind idle inhibitor, no sudo |
| macOS | `caffeinate -d -i -t <secs>` |
| Windows | PowerShell `SetThreadExecutionState` for the duration (your `powercfg` settings are **not** changed) |

Ctrl-C releases early on every OS.

## Countdown + your own format

By default shutpc hands the timer to the OS and exits immediately. Add
`--countdown` when you want to *watch* it count — shutpc stays open, ticks in
your format, and runs the action at zero (close the terminal or press Ctrl-C
to cancel; the action never runs):

```sh
shutpc sleep --in 30m --countdown --format clock
# ⏳ 00:29:41 left — suspend at 03:00 (Ctrl-C cancels)
```

`--format` (aliases `--fmt`, `--countdown-format`) controls every duration shown:

| Format | Output for 5400s left, firing 03:57:09 |
|---|---|
| `human` *(default)* | `1h 30m` |
| `clock` | `01:30:00` |
| `seconds` | `5400` |
| `iso8601` | `PT1H30M` |
| `verbose` | `1 hour 30 minutes` |
| `target` | `03:57` |
| template, e.g. `"T-minus %h:%M:%S — fires %t"` | `T-minus 1:30:00 — fires 03:57` |

Template tokens: `%d %H %M %S` = days/hours/min/sec remaining (components),
`%h %m %s` = total hours/min/sec, `%T %t %D` = target `HH:MM:SS` / `HH:MM` /
`YYYY-MM-DD`, `%%` = `%`. Any other text is literal. Unknown `%`-tokens are
rejected with a helpful error instead of silently misprinting your countdown.

## Every action, every OS

Actions (with aliases): `shutdown`/`off`/`poweroff`, `reboot`/`restart`,
`halt`, `suspend`/`sleep`, `hibernate`, `hybrid-sleep`, `logoff`/`logout`,
`lock`, `awake`/`caffeine`/`keep-awake`, `abort`/`cancel`, `status`. Run `shutpc`
with no arguments in a terminal for an interactive menu.

| Action | Linux (systemd) | macOS | Windows |
|---|---|---|---|
| shutdown | `shutdown -h +90` | `sudo shutdown -h +90` | `shutdown /s /t 5400` |
| reboot | `shutdown -r +90` | `sudo shutdown -r +90` | `shutdown /r /t 5400` |
| halt | `shutdown -H +90` | powers off (no separate halt) | powers off (`/s`) |
| sleep / suspend | `systemctl suspend` · delayed: `systemd-run` timer | `pmset sleepnow` · delayed: `shutdown -s +30` | `SetSuspendState` · delayed: Task Scheduler (`schtasks`) |
| hibernate | `systemctl hibernate` (needs swap) · delayed via `systemd-run` | same as sleep (`pmset hibernatemode` decides) | `shutdown /h` · delayed: Task Scheduler |
| hybrid-sleep | `systemctl hybrid-sleep` | same as sleep | `SetSuspendState` (if enabled) · delayed: Task Scheduler |
| logoff | `loginctl terminate-session $XDG_SESSION_ID` (immediate) | `osascript` log out (immediate) | `shutdown /l` · delayed: Task Scheduler |
| lock | `loginctl lock-session` | starts screensaver¹ | `LockWorkStation` · delayed: Task Scheduler |
| awake (caffeine) | `systemd-inhibit --what=idle … sleep <secs>` | `caffeinate -d -i -t <secs>` | PowerShell `SetThreadExecutionState` |
| abort | `shutdown -c` | `killall shutdown` | `shutdown /a` (+ remove `\PCNap\ShutPC*` tasks) |
| status | `systemctl list-jobs` | `pmset -g sched` | not queryable — shutpc explains; cancel works |

¹ Locks only if “require password after sleep/screensaver” is enabled — that's
a macOS setting, not something shutpc changes for you.

Delays the OS cannot schedule natively are handled by shutpc itself
(Windows: Task Scheduler; Linux/macOS logoff/lock: use `--countdown` or
`caffeine`-style waiting) — never silently ignored. Every plan prints a
`Note:` when reality differs from the ideal.

## Privilege (sudo) — checked per machine, per action

shutpc never blindly assumes sudo. On Linux it probes logind first
(`loginctl show-session … -p CanPowerOff` etc. — read-only) and every plan
prints a `Privilege:` line:

| Situation | shutpc does |
|---|---|
| Linux desktop where logind allows it (`CanPowerOff=yes` — typical Fedora/GNOME/KDE) | runs **without sudo**, directly |
| Linux where logind wants a password (`=challenge`) | asks in a terminal: **sudo**, or without sudo + answer the system (polkit) prompt. Non-interactive runs use sudo. |
| Linux where logind denies it (`=na`), SSH/no session, or probe fails | uses **sudo** and says why |
| macOS | **sudo** always for shutdown-class actions (there is no unprivileged path) |
| Windows | no elevation concept — runs in your session |

Run `shutpc doctor` to see your machine's actual answers (platform, tools on
PATH, logind `Can*` values, root/sudo status) before trusting a timer.

## Scripting: `--json`, `doctor`, completions

```sh
shutpc shutdown --in 90m --dry-run --json
# {"tool":"shutpc","action":"shutdown","delaySec":5400,"formattedDelay":"1h 30m",
#  "target":"2026-12-14T05:23:35.000Z","command":"shutdown -h +90","argv":[...],...}

shutpc doctor            # human-readable machine diagnosis (exit 1 if tools missing)
shutpc doctor --json     # same, machine-readable

shutpc completions bash > ~/.local/share/bash-completion/completions/shutpc   # or source it
shutpc completions zsh  > "${fpath[1]}/_shutpc"
shutpc completions fish > ~/.config/fish/completions/shutpc.fish
shutpc completions powershell   # paste into $PROFILE
```

## Safety

- **Confirmation by default** — power actions ask `[y/N]` and refuse to run
  unattended without `--yes` in a non-terminal.
- **`--dry-run` first** — `shutpc shutdown --in 90m --dry-run` prints the exact
  command and runs nothing. Try this before trusting any timer.
- **No shell, ever** — commands are spawned as argument arrays, so messages
  like `-m "rm -rf …"` can't inject into a shell.
- **Message**: `-m "Bedtime in 90m"` is broadcast by `shutdown` on Linux and
  passed as `/c` on Windows (macOS has no message argument — shutpc says so).
- **`--force`/`-f`**: forces apps closed on Windows (`/f`); ignored with a
  note elsewhere (there is no safe Linux/macOS equivalent to pass blindly).

## Security & secrets

- shutpc itself needs no credentials and stores nothing.
- The npm publish token lives **only** in GitHub Actions secrets
  (`NPM_TOKEN`, encrypted) and, on the maintainer's machine, in `~/npm.token`
  (mode 600, outside the repo). `.gitignore` blocks `*.token`, `.npmrc`,
  `.env*`, keys and `credentials*` so a token can never be committed by
  accident. Releases are published by CI — see [RELEASING.md](RELEASING.md).
- npm may *stage* a CI publish (public `0.0.0-stage` placeholder, real
  version pending) until a maintainer approves it with 2FA — a deliberate
  npm security step, documented in [RELEASING.md](RELEASING.md).

## Troubleshooting

- **`loginctl … does not belong to any known session`** — you're in plain
  SSH/tmux without a logind session. shutpc falls back to sudo automatically;
  graphical logoff needs a real desktop session (`$XDG_SESSION_ID`).
- **`sudo: shutdown: command not found`** (some distros) — `sudo` uses a
  secure PATH without `/usr/sbin`. shutpc still prints the exact command;
  run it with `sudo /usr/sbin/shutdown …` or fix sudoers' secure_path.
- **Windows hibernate does nothing** — enable it: `powercfg /hibernate on`
  (admin), then `shutpc hibernate`.
- **macOS `lock` only shows the screensaver** — enable “Require password
  immediately after sleep or screen saver begins” in macOS settings.
- **Windows scheduled sleep didn't fire** — check Task Scheduler for the
  `\PCNap\ShutPC*` tasks; group policy can block `schtasks`, in which case
  use `--countdown` (shutpc waits in-process, then sleeps).

## Programmatic use

```js
const { schedule, diagnose } = require('shutpc');

await schedule('shutdown', { in: '90m', dryRun: true });   // preview
await schedule('shutdown', { in: '90m' });                  // native OS timer
await schedule('awake', { in: '2h', countdown: true,
  onTick: (s, text) => process.stdout.write(`\r${text}`) }); // keep awake 2h, ticking
await schedule('sleep', { in: '30m', countdown: true, format: 'clock',
                           onTick: (s, text) => process.stdout.write(`\r${text}`) });
await schedule('abort');
console.log(diagnose());                                    // tools + capabilities
```

## Development

```sh
git clone https://github.com/authoritydmc/shutpc.git
cd shutpc
npm test                                   # node:test, zero install
node bin/pcnap.js shutdown --in 90m --dry-run
node bin/pcnap.js doctor
```

Tests cover time parsing (`90m` = `1.5h` = `1h 30m` = `PT1H30M` = 5400s),
every platform's command table, formats, the countdown engine (fake clock),
logind capability probing (injected spawn), and CLI routing — all without
ever powering anything off (dry-run + injected platforms). CI runs the suite
on Linux, macOS and Windows, plus dry-run smoke tests including `doctor`.

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Release steps (for maintainers): [RELEASING.md](RELEASING.md).

## Roadmap

- Richer Linux `status` (parse the scheduled shutdown time from systemd)
- DE-aware Linux logoff fallbacks
- Optional daily/repeating schedules

## License

MIT — see [LICENSE](LICENSE).
