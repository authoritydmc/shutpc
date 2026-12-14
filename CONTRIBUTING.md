# Contributing

Thanks for helping make `shutpc` better. Zero-dependency is a design rule:
the package must run with nothing but Node ≥ 18 and the OS's own tools.

## Setup

```sh
git clone https://github.com/authoritydmc/shutpc.git
cd shutpc
npm test                                  # must pass before anything else
node bin/pcnap.js shutdown --in 90m --dry-run
```

## Rules that keep everyone safe

1. **Never add a test (or example) that really powers anything off.** Use
   `--dry-run`, injected platforms (`buildPlan(action, { platform })`), or the
   countdown engine's fake clock.
2. **Every platform gets a row (or an honest "not supported") in the README
   matrix.** If an OS can't schedule something, throw a clear error — never
   silently drop the user's delay.
3. **No shell strings.** Commands are argv arrays spawned with `shell: false`.
4. **Update `CHANGELOG.md`** under `[Unreleased]` for user-visible changes.

## Where things live

| Path | What |
|---|---|
| `bin/pcnap.js` | CLI router, flags, prompts, interactive menu |
| `lib/parseTime.js` | `--in` / `--at` / `--delay` parsing + canonical display |
| `lib/format.js` | `--format` presets and `%`-templates, countdown rendering |
| `lib/countdown.js` | live countdown engine (injectable clock) |
| `lib/capability.js` | logind `Can*` probing (sudo or not?) + privilege descriptions |
| `lib/doctor.js` | `shutpc doctor` machine diagnostics |
| `lib/completions.js` | shell completion generators (aliases included) |
| `lib/platforms/{linux,macos,windows}.js` | per-OS command builders |
| `lib/platforms/index.js` | platform router + sudo handling |
| `lib/execute.js` | no-shell `spawn` execution |
| `lib/index.js` | programmatic `schedule()` API |

Platform-specific reviewers: a Windows change needs a Windows CI pass (the
matrix in `.github/workflows/ci.yml` covers this); a good PR description says
which OS you actually tested on and shows `--dry-run` output.
