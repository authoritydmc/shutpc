# Changelog

All notable changes to shutpc are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.6] - 2026-12-16

### Added

- `shutpc timer --countdown` watches an already-scheduled timer tick
  down live until it fires; Ctrl-C stops watching only and never affects
  the timer itself.
- Colored terminal UI across all three builds (bold plan header, cyan
  countdowns, green confirmations, dim hints, colored doctor/menu) with
  `--no-color` opt-out and automatic disabling when piped or when
  `$NO_COLOR` is set.

### Changed

- Status output now also shows the source (logind) and the live-watch
  hint (`Watch live: shutpc timer --countdown`).

## [0.3.5] - 2026-12-16

### Changed

- Countdown mode is opt-in again (`--countdown` only): by default shutpc
  hands the timer to the OS and exits at once, like running a normal
  command (reverses the 0.3.4 terminal-default countdown). Ticking
  displays still default to the `clock` format.
- Ctrl-C during a shutdown/reboot/halt `--countdown` no longer cancels
  the timer: the remaining time is handed to the OS scheduler and shutpc
  exits with the timer still running in the background (cancel it later
  with `shutpc abort`). For other actions Ctrl-C still cancels.

## [0.3.4] - 2026-12-16

### Added

- `timer` / `timers` / `check` aliases for `status`; `shutpc timer 45m`
  sets a shutdown timer (bare `shutpc timer` shows what's scheduled).
- Bare `shutpc` prints status by default when a timer is already active,
  instead of the interactive menu / no-action error.
- Periodic update check: every 10 runs (cached, at most once every 12
  hours, terminal only) a one-line hint names the update command for your
  install channel (npm/PyPI/crates.io). Opt out with `--no-update-check`
  or `SHUTPC_NO_UPDATE_CHECK=1`.

### Changed

- Countdown is now the default in a terminal for delayed actions, with a
  live ticking-clock display (the `clock` format is the default for
  ticking renders; the plan header and `--json` keep the requested/human
  format). `--no-countdown` / `--detach` restores handing the timer to
  the OS and exiting at once; scripts, non-TTY, `--json` and `--quiet`
  never block either way.
- Status output simplified to one line
  (`⏰ shutdown scheduled for 02:38 (in 40m) — cancel with: shutpc abort`);
  scheduling output now hints `Check with: shutpc timer`.

### Fixed

- Linux `status` ran `systemctl list-jobs`, which never shows a
  `shutdown +N` schedule ("No jobs running" while a shutdown was
  pending). It now asks logind via `shutdown --show` (systemd ≥ 250)
  with a `busctl` fallback, and also lists transient systemd-run
  sleep/hibernate timers.

## [0.3.3] - 2026-12-14

### Added

- Python port (`python/`, PyPI `shutpc`, stdlib-only) and Rust port
  (`rust/`, crates.io `shutpc`, std-only) — the same CLI as the Node build,
  each with its own test suite and CI workflow. All three ecosystems
  publish as shutpc with zero dependencies.

### Fixed

- Python build crashed on Windows consoles (cp1252 cannot encode the plan
  glyphs): stdout/stderr are now reconfigured to UTF-8 at startup.

## [0.3.2] - 2026-12-14

### Fixed

- Windows `awake` (caffeine) mode never actually ran: PowerShell parses
  `0x80000000` as signed Int32 `-2147483648`, which fails conversion to
  the `UInt32` parameter of `SetThreadExecutionState`. The script now
  uses decimal `[uint32]` casts (2147483651 / 2147483648). Caught by the
  Windows CI job executing a real 1-second awake hold — dry-runs and
  unit-shape assertions could not see it.

## [0.3.1] - 2026-12-14

### Documentation

- README rewritten from an end-user perspective for npmjs.org/GitHub:
  logo, copy-paste quick-start and examples gallery, install options,
  countdown/awake sections, plain-English sudo notes, troubleshooting.
  Maintainer/token/CI details moved out (they live in `RELEASING.md`, which
  is not published to npm).

## [0.3.0] - 2026-12-14

### Added

- Timed `awake` holds now run a visible countdown timer alongside the
  hold (default in a terminal; `--countdown` forces it anywhere, scripts
  stay silent without it). Ctrl-C releases the hold early (exit 130);
  a holder exiting early is reported instead of ticking pointlessly.

### Changed

- `awake` is now the canonical keep-awake action name; `caffeine`,
  `keep-awake`, `keepawake` and `stay-awake` are aliases (existing
  scripts keep working). Plans/JSON now report action `awake`.

## [0.2.0] - 2026-12-14

### Added

- Man page (`man/shutpc.1`, shipped via npm's `man` field) and reordered
  `--help` leading with the shortest forms.
- Shortest-form routing is now front-and-center in docs/help:
  `shutpc 90m` (shutdown is the default action; `--in` optional).

### Changed

- Requires Node ≥ 22; CI tests Node 22 + 24 (Node 18/20 dropped, both EOL).

### Security

- GitHub Actions updated to latest (checkout v7.0.1, setup-node v7.2.0),
  pinned by full commit SHA, with Dependabot keeping them current —
  removes the Node 20 actions-runtime deprecation.
- Workflows run with least-privilege `contents: read` (publish keeps
  `id-token: write` for provenance) and `persist-credentials: false`.
- `parseSessionProps` builds a null-prototype map from logind output.
- `npm audit` clean (zero dependencies).

## [0.1.0] - 2026-12-14

Initial release.

- Cross-platform shutdown, reboot, halt, suspend/sleep, hibernate,
  hybrid-sleep, logoff, lock, abort/cancel and status on Linux (systemd),
  macOS and Windows — including Windows delayed sleep/hibernate/logoff/lock
  via Task Scheduler (`schtasks`).
- **Caffeine mode** (`caffeine`/`keep-awake`): keep the machine awake with a
  time argument (`--in 2h`) or until Ctrl-C (logind inhibitor on Linux,
  `caffeinate` on macOS, `SetThreadExecutionState` on Windows).
- Smart time parsing: `90m`, `1.5h`, `1h30m`, `3400s`, `1 hour 30 minutes`,
  `PT1H30M`, `1:30`, bare numbers, `--at HH:MM`, `--delay <seconds>`, plus
  verbal routes (`shutpc in 90m`, `shutpc at 23:30`) — always displayed
  canonically with the firing clock time.
- `--countdown` live ticking mode with `--format` presets (`human`, `clock`,
  `seconds`, `iso8601`, `verbose`, `target`) and `%`-token templates.
- Linux privilege detection: probes logind `Can*` capabilities and runs
  without sudo when the session allows it; asks “sudo or logind prompt?” when
  logind would challenge; macOS always uses sudo. `shutpc doctor` reports
  tools, capabilities and privilege path for the machine.
- `--json` machine-readable plans, `doctor` diagnostics, shell completions
  (`bash|zsh|fish|powershell`), confirmation prompts, `--dry-run` previews,
  no-shell command execution, interactive menu. Zero dependencies.
- Published as `shutpc`; `nap`, `napnow`, `pcnap`, `shtudown`, `byeputer`,
  `shutdown-cli` and `poweroff-cli` ship as alias commands.
- npm auto-publish workflow (release / `v*` tag / manual dispatch) using the
  `NPM_TOKEN` repository secret, with an already-published version guard.
