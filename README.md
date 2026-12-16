<p align="center">
  <img src="https://raw.githubusercontent.com/authoritydmc/shutpc/main/assets/shutpc-logo.svg" width="96" height="96" alt="shutpc logo">
</p>

<h1 align="center">shutpc</h1>

<p align="center">
  <strong>Shut down, reboot, sleep — or keep your PC awake — on a timer, from your terminal.</strong><br>
  Linux · macOS · Windows &nbsp;·&nbsp; Human-friendly times &nbsp;·&nbsp; Zero dependencies
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/shutpc"><img src="https://img.shields.io/npm/v/shutpc.svg" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/shutpc"><img src="https://img.shields.io/npm/dm/shutpc.svg" alt="npm downloads"></a>
  <a href="https://github.com/authoritydmc/shutpc/actions/workflows/ci.yml"><img src="https://github.com/authoritydmc/shutpc/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node >= 22">
  <img src="https://img.shields.io/badge/dependencies-zero-brightgreen" alt="Zero dependencies">
</p>

## ⚡ Copy-paste quick start

```sh
# Shut down in 90 minutes — just give a time (shutdown is the default)
npx shutpc 90m

# Say it explicitly — same result
npx shutpc shutdown --in 90m

# Reboot tonight at 23:30
npx shutpc reboot --at 23:30

# Sleep in 30 minutes, with a live countdown
npx shutpc sleep --in 30m --countdown --format clock

# Keep this PC awake while it downloads (2 hours, then release)
npx shutpc awake --in 2h

# Changed your mind? Cancel the scheduled shutdown
npx shutpc abort

# Preview exactly what would run — without running it
npx shutpc shutdown --in 90m --dry-run
```

No install needed for one-offs (`npx`). Handy everywhere:

```sh
npm install -g shutpc     # or: pnpm add -g shutpc · bun add -g shutpc
shutpc 90m                # after installing, drop the npx
```

> After a global install, these names all run the same tool — use whichever
> your fingers remember: `shutpc` · `nap` · `napnow` · `pcnap` · `shtudown` · `byeputer` · `shutdown-cli` · `poweroff-cli`
> (only `npx shutpc` fetches the package in one step).

## 🐍🦀 Also in Python & Rust

Same CLI, your choice of ecosystem — every build is zero-dependency:

```sh
pipx install shutpc        # Python (stdlib only)
cargo install shutpc       # Rust (std-only single binary)
npx shutpc 90m             # Node (above, nothing to install)
```

## 🔄 Updating

shutpc checks for a newer release every 10 runs (cached, at most once every
12 hours, terminal only) and prints a one-line hint with the right update
command for how you installed it. Silence it forever with
`--no-update-check` or `SHUTPC_NO_UPDATE_CHECK=1`.

| You installed with | Update command |
|---|---|
| npm (`npm install -g shutpc`) | `npm install -g shutpc@latest` (or just `npx shutpc@latest`) |
| pipx | `pipx upgrade shutpc` |
| pip | `pip install -U shutpc` |
| uv tool | `uv tool upgrade shutpc` |
| cargo | `cargo install shutpc --force` |
| Homebrew | `brew upgrade shutpc` |
| from source (git clone) | `git pull`, then reinstall (`npm ci` · `pipx install --force ./python` · `cargo install --path rust --force`) |

After `cargo install`, open a new shell (or run `rehash` in zsh) so the new
binary is picked up.

## Why shutpc?

- 🕐 **Type time like you think** — `90m`, `1.5h`, `1h 30m`, `3400s`, `at 23:30` — it converts and shows the real clock time (`in 1h 30m · at 23:30`)
- 🖥️ **One syntax, every OS** — same command on Linux, macOS and Windows; shutpc translates to each system's native tool
- 🛡️ **Safe by default** — asks before power actions, `--dry-run` previews the exact OS command, and commands never run through a shell
- 🔑 **No sudo guessing** — on Linux it checks what your session may do (many desktops need no sudo at all); macOS uses sudo; shutpc tells you which, every time
- ⏳ **Watch it count down** — opt-in live ticking-clock countdown (`--countdown`); by default the timer is handed to the OS and shutpc exits
- 🪶 **Zero dependencies** — just Node ≥ 22 and tools your OS already has

## 🕐 Times, your way

`shutdown` is the default action and `--in` is optional — a bare time is enough.

| You type | Meaning | Requires `--in`? |
|---|---|---|
| `shutpc 90m` · `shutpc in 90m` · `shutpc --in 90m` | in 90 minutes | no |
| `shutpc 1.5h` · `shutpc 1h30m` · `shutpc "1h 30m"` | in 1.5 hours | no |
| `shutpc 3400s` | in 56m 40s | no |
| `shutpc at 23:30` · `shutpc --at 23:30` | tonight at 23:30 | no |
| `shutpc 2d` | in 2 days | no |
| `shutpc sleep 30m` | sleep in 30 minutes | no |
| `shutpc reboot --at tomorrow 07:00` | reboot tomorrow morning | — |

Units: `s`, `m`, `h`, `d` (decimals ok: `1.5h`). No time = now.

## ⏳ Countdown, in your format

```sh
# Watch it count down (Ctrl-C cancels, nothing runs)
shutpc sleep --in 30m --countdown

# Your clock, your format:
shutpc sleep --in 30m --countdown --format clock
# ⏳ 00:29:41 left — suspend at 03:00 (Ctrl-C cancels)

shutpc shutdown --in 90m --countdown --format "T-minus %h:%M:%S — fires %t"
```

| `--format` | Shows (for 1h 30m left) |
|---|---|
| `human` *(default)* | `1h 30m` |
| `clock` | `01:30:00` |
| `seconds` | `5400` |
| `iso8601` | `PT1H30M` |
| `target` | `23:30` (when it fires) |
| `"T-minus %h:%M:%S"` | your own template — `%h %m %s` totals, `%H %M %S` parts, `%t` target time |

By default shutpc hands the timer to your OS and exits at once — like running
a normal command. Add `--countdown` for the opt-in foreground mode: shutpc
stays open ticking a live clock (`⏳ 00:29:41 left — …`), then acts at zero.
Ticking displays use the `clock` format unless you pass `--format`; the plan
header still shows human time (`in 1h 30m`). Pressing Ctrl-C during a
shutdown/reboot countdown does **not** cancel it — the remaining timer is
handed to the OS and still fires (`shutpc abort` cancels it later); for other
actions Ctrl-C cancels the countdown as before.

Checking what's scheduled is one word: `shutpc timer` (alias `status`) prints
a single line — `⏰ shutdown scheduled for 02:38 (in 40m) — cancel with: shutpc abort`.
Bare `shutpc` does the same whenever a timer is already active, and
`shutpc timer 45m` sets a new shutdown timer instead of showing one.
Want to watch it count down? `shutpc timer --countdown` ticks live until it
fires (Ctrl-C stops watching only — the timer itself is unaffected).

## ☕ Awake mode — keep the PC awake

```sh
shutpc awake --in 2h     # stay awake 2 hours, countdown ticking, then release
shutpc awake             # stay awake until Ctrl-C
```

Works on every OS (logind inhibitor on Linux, `caffeinate` on macOS,
`SetThreadExecutionState` on Windows) and never changes your power settings.
`caffeine` is an alias: `shutpc caffeine --in 2h` works too.

## 🖥️ Every action, every OS

Actions: `shutdown`, `reboot`, `halt`, `sleep`, `hibernate`, `hybrid-sleep`,
`logoff`, `lock`, `awake`, plus `abort` (cancel) and `status`/`timer`
(what's scheduled? — also what bare `shutpc` prints when a timer is active).
Run `shutpc` with no arguments in a terminal for a friendly menu.

| Action | Linux | macOS | Windows |
|---|---|---|---|
| shutdown | schedules via `shutdown -h` | `shutdown -h` | exact-second countdown |
| reboot | `shutdown -r` | `shutdown -r` | exact-second countdown |
| sleep | delayed via systemd timer | delayed sleep | delayed via Task Scheduler |
| hibernate | via systemd (needs swap) | = sleep | via Task Scheduler (enable: `powercfg /hibernate on`) |
| logoff / lock | your session | immediate / screensaver¹ | delayed via Task Scheduler |
| awake | idle inhibitor | `caffeinate` | keep-awake API |
| cancel | **`shutpc abort`** on every OS | | |

¹ macOS lock needs “require password after sleep/screensaver” enabled in system settings.

## 🔑 Sudo, handled

Every plan prints a `Privilege:` line so there are no surprises:

- **Linux desktop (e.g. Fedora/GNOME/KDE):** if your session may shut down without sudo, shutpc just does it — no password prompt from shutpc
- **Linux asking for a password:** shutpc offers sudo *or* the system password prompt
- **macOS:** sudo (macOS requires it)
- **Windows:** nothing extra

Not sure what your machine allows? `shutpc doctor` shows it:

```sh
shutpc doctor
```

## 📋 More copy-paste examples

```sh
# 🌙 Before bed / movie night
shutpc 2h                                   # goodbye in 2 hours
shutpc shutdown --in 90m -m "Good night!"   # with an on-screen message

# ⬇️ While it downloads / renders / builds
shutpc awake --in 3h                        # don't let it sleep mid-flight

# 🌅 Morning maintenance reboot
shutpc reboot --at 07:00

# 🧪 Try before you trust
shutpc reboot --at 07:00 --dry-run          # shows the exact OS command
shutpc shutdown --in 1h --dry-run --json    # same plan, machine-readable

# 🤖 In a script (no prompts)
shutpc shutdown --in 2h --yes -m "Done for today"
shutpc abort --yes
```

## 🐚 Shell shortcuts & scripting

```sh
# Tab-completion for shutpc and all its aliases
shutpc completions bash     > ~/.local/share/bash-completion/completions/shutpc
shutpc completions zsh      > "${fpath[1]}/_shutpc"
shutpc completions fish     > ~/.config/fish/completions/shutpc.fish
shutpc completions powershell >> $PROFILE

# Machine-readable diagnosis
shutpc doctor --json

# Just the plan as JSON (great in scripts)
shutpc shutdown --in 90m --dry-run --json
```

Programmatic use:

```js
const { schedule } = require('shutpc');
await schedule('shutdown', { in: '90m' });
await schedule('awake', { in: '2h', countdown: true, format: 'clock' });
await schedule('abort');
```

## 🛡️ Safety

- Power actions **ask first** (`[y/N]`) and refuse to run unattended without `--yes`
- `--dry-run` runs nothing — always safe to try
- Commands run directly (never through a shell), so messages can't inject commands
- Ctrl-C during any countdown cancels cleanly, and `shutpc abort` cancels OS-scheduled actions

## ❓ Troubleshooting

- **“does not belong to any known session” (Linux)** — you're in plain SSH/tmux without a desktop session; shutpc falls back to sudo automatically
- **`sudo: shutdown: command not found`** — some distros keep `shutdown` in `/usr/sbin`, outside sudo's PATH; run `sudo /usr/sbin/shutdown …` (shutpc's `--dry-run` shows the exact command)
- **Hibernate does nothing (Windows)** — enable it once in an admin terminal: `powercfg /hibernate on`
- **macOS `lock` only shows the screensaver** — enable “Require password immediately after sleep or screen saver begins” in macOS settings

## 📖 Help & man page

```sh
shutpc --help     # condensed help
man shutpc        # full man page (ships with a global install)
```

From a clone: `man -l man/shutpc.1`.

---

Made with Node — no dependencies, MIT licensed.
Found a bug or an OS quirk? [Open an issue](https://github.com/authoritydmc/shutpc/issues).
