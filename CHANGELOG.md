# Changelog

All notable changes to pcnap are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Date-dependent `formatCountdown(..., 'target')` test that only passed when
  run on the target's calendar day (`formatClock` now takes an injectable
  `now`).

### Added

- npm auto-publish workflow (release / `v*` tag / manual dispatch) using the
  `NPM_TOKEN` repository secret, with an already-published version guard.

## [0.1.0] - 2026-12-15

Initial release.

- Cross-platform shutdown, reboot, halt, suspend/sleep, hibernate,
  hybrid-sleep, logoff, lock, abort/cancel and status on Linux (systemd),
  macOS and Windows.
- Smart time parsing: `90m`, `1.5h`, `1h30m`, `3400s`, `1 hour 30 minutes`,
  `PT1H30M`, `1:30`, bare numbers, `--at HH:MM`, `--delay <seconds>` —
  always displayed canonically with the firing clock time.
- `--countdown` live ticking mode with `--format` presets (`human`, `clock`,
  `seconds`, `iso8601`, `verbose`, `target`) and `%`-token templates.
- Confirmation prompts, `--dry-run` previews, no-shell command execution,
  automatic `sudo` handling, interactive menu, zero dependencies.
- `pcnap` and `shtudown` binaries.
