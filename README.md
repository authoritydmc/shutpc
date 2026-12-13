# pcnap

[![npm version](https://img.shields.io/npm/v/pcnap.svg)](https://www.npmjs.com/package/pcnap)
[![CI](https://github.com/authoritydmc/pcnap/actions/workflows/ci.yml/badge.svg)](https://github.com/authoritydmc/pcnap/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Shut down, reboot, sleep or hibernate your PC from the terminal — on Linux, macOS and Windows — in one friendly command. Zero dependencies.**

```sh
npx pcnap shutdown --in 90m
```

That's it: pcnap converts your time, shows you the exact OS command in plain
words (`in 1h 30m · at 04:00` → `sudo shutdown -h +90`), asks you to confirm,
and hands the timer to your operating system. No install needed for a one-off.

Also works as the typo-friendly alias: `npx shtudown …` (after install, both
`pcnap` and `shtudown` binaries are provided).

## Install

```sh
npx pcnap shutdown --in 90m        # one-off, nothing installed
npm install -g pcnap              # or: pnpm add -g pcnap · bun add -g pcnap
pcnap shutdown --in 90m
```

Requires Node.js ≥ 18. No dependencies — it only shells out to the shutdown
tools your OS already ships.

## The 1.5-hour shutdown

| You type | pcnap shows | Linux runs | macOS runs | Windows runs |
|---|---|---|---|---|
| `pcnap shutdown --in 90m` | `in 1h 30m · at 04:00` | `sudo shutdown -h +90` | `sudo shutdown -h +90` | `shutdown /s /t 5400` |
| `npx pcnap off 1h30m` | same | same | same | same |
| `pcnap 90m` | same (bare time ⇒ shutdown) | same | same | same |

Cancel it any time: `pcnap abort` — on Linux `sudo shutdown -c`, macOS
`sudo killall shutdown`, Windows `shutdown /a`.

## Smart time input

Type time the way you think; pcnap converts everything to one canonical
duration **and** the wall-clock time it will fire:

| Input | Means | Canonical display |
|---|---|---|
| `--in 90m` · `--in 90` · `--in 1.5h` · `--in 1h30m` · `--in "1h 30m"` · `--in "1 hour 30 minutes"` · `--in PT1H30M` · `--in 1:30` | 1.5 hours | `1h 30m` |
| `--in 3400s` | 56m 40s | `56m 40s` (exact on Windows; Linux/macOS round **up** to whole minutes and say so) |
| `--in 2d` | 2 days | `2d` |
| `--at 23:30` | tonight 23:30 (tomorrow if already past) | computed from now |
| `--at tomorrow 07:00` · `--at 2026-12-25T07:00` | absolute | computed from now |
| `--delay 5400` | seconds (bare `--delay` numbers are **seconds**; bare `--in` numbers are **minutes**, like `shutdown +90`) | `1h 30m` |

Units: `s sec m min h hr d w`, decimals allowed (`1.5h`). A missing time means **now**.

## Countdown + your own format

By default pcnap hands the timer to the OS and exits immediately. Add
`--countdown` when you want to *watch* it count — pcnap stays open, ticks in
your format, and runs the action at zero (close the terminal or press Ctrl-C
to cancel; the action never runs):

```sh
pcnap sleep --in 30m --countdown --format clock
# ⏳ 00:29:41 left — suspend at 03:00 (Ctrl-C cancels)
```

`--format` (alias `--fmt`, `--countdown-format`) controls every duration shown:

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
`lock`, `abort`/`cancel`, `status`. Run `pcnap` with no arguments in a
terminal for an interactive menu.

| Action | Linux (systemd) | macOS | Windows |
|---|---|---|---|
| shutdown | `shutdown -h +90` | `shutdown -h +90` | `shutdown /s /t 5400` |
| reboot | `shutdown -r +90` | `shutdown -r +90` | `shutdown /r /t 5400` |
| halt | `shutdown -H +90` | powers off (no separate halt) | powers off (`/s`) |
| sleep / suspend | `systemctl suspend` · delayed: `systemd-run --on-active=…s systemctl suspend` | `pmset sleepnow` · delayed: `shutdown -s +30` | `rundll32 …SetSuspendState` · delayed: use `--countdown` |
| hibernate | `systemctl hibernate` (needs swap) · delayed via `systemd-run` | same as sleep (`pmset hibernatemode` decides) | `shutdown /h` · delayed: use `--countdown` |
| hybrid-sleep | `systemctl hybrid-sleep` | same as sleep | `SetSuspendState` (if enabled) |
| logoff | `loginctl terminate-session $XDG_SESSION_ID` (immediate) | `osascript` log out (immediate) | `shutdown /l` (immediate) |
| lock | `loginctl lock-session` | starts screensaver¹ | `LockWorkStation` |
| abort | `shutdown -c` | `killall shutdown` | `shutdown /a` |
| status | `systemctl list-jobs` | `pmset -g sched` | not queryable — pcnap explains; cancel works |

¹ Locks only if “require password after sleep/screensaver” is enabled — that's
a macOS setting, not something pcnap changes for you.

Delays that the OS genuinely cannot schedule (Windows sleep/hibernate/logoff,
Linux/macOS logoff/lock) fail loudly or are flagged in a `Note:` line — pcnap
never silently ignores your `--in`. Use `--countdown` for those: pcnap waits,
then runs the immediate form.

## Safety

- **Confirmation by default** — power actions ask `[y/N]` and refuse to run
  unattended without `--yes` in a non-terminal.
- **`--dry-run` first** — `pcnap shutdown --in 90m --dry-run` prints the exact
  command and runs nothing. Try this before trusting any timer.
- **No shell, ever** — commands are spawned as argument arrays, so messages
  like `-m "rm -rf …"` can't inject into a shell.
- **`sudo` handling** — on Linux/macOS pcnap prefixes `sudo` only when the
  command needs root and you aren't root (`--no-sudo` / `--sudo` to override).
  It will prompt for your password like any `sudo` command.
- **Message**: `-m "Bedtime in 90m"` is broadcast by `shutdown` on Linux and
  passed as `/c` on Windows (macOS has no message argument — pcnap says so).
- **`--force`/`-f`**: forces apps closed on Windows (`/f`); ignored with a
  note elsewhere (there is no safe Linux/macOS equivalent to pass blindly).

## Programmatic use

```js
const { schedule } = require('pcnap');

await schedule('shutdown', { in: '90m', dryRun: true });   // preview
await schedule('shutdown', { in: '90m' });                  // native OS timer
await schedule('sleep', { in: '30m', countdown: true, format: 'clock',
                           onTick: (s, text) => process.stdout.write(`\r${text}`) });
await schedule('abort');
```

## Development

```sh
git clone https://github.com/authoritydmc/pcnap.git
cd pcnap
npm test                                   # node:test, zero install
node bin/pcnap.js shutdown --in 90m --dry-run
```

Tests cover time parsing (`90m` = `1.5h` = `1h 30m` = `PT1H30M` = 5400s),
every platform's command table, formats, the countdown engine (fake-clock),
and CLI routing — all without ever powering anything off (dry-run + injected
platforms). CI runs the suite on Linux, macOS and Windows.

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Release steps (for maintainers): [RELEASING.md](RELEASING.md).

## Roadmap

- Windows delayed sleep/hibernate via Task Scheduler (`schtasks`)
- Richer Linux `status` (parse the scheduled shutdown time from systemd)
- DE-aware Linux logoff fallbacks

## License

MIT — see [LICENSE](LICENSE).
