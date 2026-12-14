# shutpc (Rust)

<p align="center">
  <img src="https://raw.githubusercontent.com/authoritydmc/shutpc/main/assets/shutpc-logo.svg" width="96" height="96" alt="shutpc logo">
</p>

<h1 align="center">shutpc</h1>

<p align="center">
  <strong>Shut down, reboot, sleep — or keep your PC awake — on a timer, from your terminal.</strong><br>
  Linux · macOS · Windows &nbsp;·&nbsp; Human-friendly times &nbsp;·&nbsp; Zero dependencies (std-only, single binary)
</p>

```sh
cargo install shutpc        # after publishing to crates.io
# or build from this repo:
git clone https://github.com/authoritydmc/shutpc.git && cd shutpc/rust && cargo build --release
```

This is the Rust implementation of [shutpc](https://github.com/authoritydmc/shutpc) — the same CLI as the Node (`npm`) and Python (`pip`) builds, with **no crates.io dependencies** (std library only).

## Copy-paste quick start

```sh
shutpc 90m                                   # shutdown in 90 minutes (shutdown is the default)
shutpc shutdown --in 90m                     # explicit form, same result
shutpc reboot --at 23:30                     # reboot tonight at 23:30
shutpc sleep --in 30m --countdown --format clock
shutpc awake --in 2h                         # stay awake 2h with a live countdown (alias: caffeine)
shutpc abort                                 # cancel a scheduled shutdown
shutpc shutdown --in 90m --dry-run           # preview the exact OS command
shutpc doctor                                # can this machine do everything?
shutpc --help                                # full help
```

Times: `90m`, `1.5h`, `1h 30m`, `3400s`, `PT1H30M`, `at 23:30`, `--delay 5400` — always shown canonically with the firing clock time. Aliases installed alongside `shutpc`: `nap`, `napnow`, `pcnap`, `shtudown`, `byeputer`, `shutdown-cli`, `poweroff-cli`.

Parity notes (std-only build): Ctrl-C during a countdown terminates the process (the OS also delivers SIGINT to the awake holder, releasing it); local-time/DST handling uses the UTC offset probed at startup. MIT licensed.
