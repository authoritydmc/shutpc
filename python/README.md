# shutpc (Python)

<p align="center">
  <img src="https://raw.githubusercontent.com/authoritydmc/shutpc/main/assets/shutpc-logo.svg" width="96" height="96" alt="shutpc logo">
</p>

<h1 align="center">shutpc</h1>

<p align="center">
  <strong>Shut down, reboot, sleep — or keep your PC awake — on a timer, from your terminal.</strong><br>
  Linux · macOS · Windows &nbsp;·&nbsp; Human-friendly times &nbsp;·&nbsp; Zero dependencies
</p>

```sh
pipx install shutpc        # recommended (or: pip install shutpc)
shutpc 90m                 # shutdown in 90 minutes — just give a time
```

This is the Python implementation of [shutpc](https://github.com/authoritydmc/shutpc), using only the Python standard library. The Node (`npm`) and Rust (crates.io) builds provide the identical CLI.

## Copy-paste quick start

```sh
shutpc 90m                                   # shutdown in 90 minutes
shutpc reboot --at 23:30                     # reboot tonight at 23:30
shutpc sleep --in 30m --countdown --format clock
shutpc awake --in 2h                         # stay awake 2h (caffeine mode), ticks down
shutpc abort                                 # cancel a scheduled shutdown
shutpc shutdown --in 90m --dry-run           # preview the exact OS command
shutpc doctor                                # can this machine do everything?
shutpc --help                                # full help
```

`shutdown` is the default action and `--in` is optional: `shutpc 90m`, `shutpc in 90m` and `shutpc shutdown --in 90m` are the same command. Times like `1.5h`, `1h 30m`, `3400s`, `PT1H30M`, `at 07:00 tomorrow` all work and are shown canonically with the firing clock time.

Aliases installed alongside `shutpc`: `nap`, `napnow`, `pcnap`, `shtudown`, `byeputer`, `shutdown-cli`, `poweroff-cli`.

Requires Python ≥ 3.10. MIT licensed.
