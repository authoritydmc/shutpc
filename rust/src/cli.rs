//! shutpc CLI — mirrors bin/pcnap.js in the Node build (std-only).

use std::io::{IsTerminal, Write};
use std::process::Command;
use std::time::{Duration, Instant};

use crate::capability::{describe_privilege, probe_capability, Capability};
use crate::completions::generate;
use crate::doctor::{diagnose, json_escape, report_to_json};
use crate::formats::{format_countdown, resolve_format};
use crate::platforms::{build_plan, current_is_root, BuildOpts, Plan};
use crate::times::{
    format_clock, is_clock_time, local_now, parse_at, parse_duration, seconds_until, LocalNow,
};
use crate::VERSION;

const CONFIRM_ACTIONS: &[&str] = &[
    "shutdown",
    "reboot",
    "halt",
    "suspend",
    "hibernate",
    "hybrid-sleep",
    "logoff",
];
const SHELLS: &[&str] = &["bash", "zsh", "fish", "powershell"];
const MENU: &[(&str, &str)] = &[
    ("shutdown", "Power off"),
    ("reboot", "Restart"),
    ("halt", "Halt"),
    ("suspend", "Sleep / suspend"),
    ("hibernate", "Hibernate"),
    ("hybrid-sleep", "Hybrid sleep"),
    ("logoff", "Log off"),
    ("lock", "Lock screen"),
    ("awake", "Keep awake (caffeine mode)"),
    ("abort", "Cancel scheduled shutdown"),
    ("status", "Status"),
];

// Ctrl-C during an explicit --countdown for these actions does not cancel
// the timer: the remaining time is handed to the OS scheduler and shutpc
// exits, so the timer still fires (cancel later with `shutpc abort`).
const DETACH_ON_INTERRUPT: &[&str] = &["shutdown", "reboot", "halt"];

#[cfg(unix)]
static COUNTDOWN_CANCELLED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[cfg(unix)]
extern "C" fn on_countdown_sigint(_sig: i32) {
    COUNTDOWN_CANCELLED.store(true, std::sync::atomic::Ordering::SeqCst);
}

#[cfg(unix)]
fn install_countdown_sigint_handler() {
    extern "C" {
        fn signal(signum: i32, handler: usize) -> usize;
    }
    COUNTDOWN_CANCELLED.store(false, std::sync::atomic::Ordering::SeqCst);
    unsafe {
        signal(2, on_countdown_sigint as *const () as usize);
    }
}

#[cfg(unix)]
fn restore_sigint_default() {
    extern "C" {
        fn signal(signum: i32, handler: usize) -> usize;
    }
    unsafe {
        signal(2, 0);
    }
}

#[cfg(not(unix))]
fn install_countdown_sigint_handler() {}

#[cfg(not(unix))]
fn restore_sigint_default() {}

#[cfg(unix)]
fn countdown_cancelled() -> bool {
    COUNTDOWN_CANCELLED.load(std::sync::atomic::Ordering::SeqCst)
}

#[cfg(not(unix))]
fn countdown_cancelled() -> bool {
    false
}

const ANSI_RESET: &str = "\x1b[0m";
const ANSI_BOLD: &str = "\x1b[1m";
const ANSI_DIM: &str = "\x1b[2m";
const ANSI_RED: &str = "\x1b[31m";
const ANSI_GREEN: &str = "\x1b[32m";
const ANSI_YELLOW: &str = "\x1b[33m";
const ANSI_CYAN: &str = "\x1b[36m";

fn paint(text: &str, code: &str, enabled: bool) -> String {
    if enabled {
        format!("{code}{text}{ANSI_RESET}")
    } else {
        text.to_string()
    }
}

fn color_enabled(no_color: bool, is_tty: bool) -> bool {
    !no_color && std::env::var_os("NO_COLOR").is_none() && is_tty
}

fn help_text() -> String {
    format!(
        r#"shutpc {VERSION} — shutdown, reboot, sleep & more from the terminal (Linux, macOS, Windows)

Aliases (same tool, after install): shutpc  nap  napnow  pcnap  shtudown  byeputer  shutdown-cli  poweroff-cli
Note: only "npx shutpc …" / "cargo install shutpc" fetches this package in one go; the other names are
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
  cargo install shutpc && shutpc 90m                # same via Rust/cargo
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
Man page: shutpc(1) — run "man shutpc" (bundled as man/shutpc.1 in the repo).
Native equivalents:  Linux: sudo shutdown -h +90 · sudo shutdown -c
                     macOS: sudo shutdown -h +90 · sudo killall shutdown
                     Windows: shutdown /s /t 5400 · shutdown /a"#
    )
}

#[derive(Default, Clone)]
struct Args {
    positional: Vec<String>,
    in_value: Option<String>,
    at_value: Option<String>,
    delay_value: Option<String>,
    message: String,
    force: bool,
    yes: bool,
    dry_run: bool,
    countdown: bool,
    no_countdown: bool,
    no_update_check: bool,
    no_color: bool,
    format: Option<String>,
    sudo_mode: String,
    quiet: bool,
    verbose: bool,
    json: bool,
    help: bool,
    version: bool,
}

fn parse_args(argv: &[String]) -> Result<Args, String> {
    let mut args = Args {
        sudo_mode: "auto".into(),
        ..Args::default()
    };
    let mut i = 0;
    while i < argv.len() {
        let raw = &argv[i];
        let (token, inline) = match raw.split_once('=') {
            Some((k, v)) if k.starts_with("--") => (k.to_string(), Some(v.to_string())),
            _ => (raw.clone(), None),
        };
        macro_rules! take_value {
            () => {
                match inline.clone() {
                    Some(v) => v,
                    None => {
                        i += 1;
                        if i >= argv.len() {
                            return Err(format!("Flag {token} needs a value (e.g. {token} 90m)"));
                        }
                        argv[i].clone()
                    }
                }
            };
        }
        match token.as_str() {
            "--" => {
                args.positional.extend(argv[i + 1..].iter().cloned());
                break;
            }
            "-h" | "--help" => args.help = true,
            "-V" | "--version" => args.version = true,
            "-y" | "--yes" => args.yes = true,
            "-f" | "--force" => args.force = true,
            "-n" | "--dry-run" => args.dry_run = true,
            "--countdown" => args.countdown = true,
            "--no-countdown" | "--detach" => args.no_countdown = true,
            "--json" => args.json = true,
            "--no-update-check" => args.no_update_check = true,
            "--no-color" => args.no_color = true,
            "-q" | "--quiet" => args.quiet = true,
            "-v" | "--verbose" => args.verbose = true,
            "--no-sudo" => args.sudo_mode = "never".into(),
            "--sudo" => args.sudo_mode = "always".into(),
            "--in" | "--after" => args.in_value = Some(take_value!()),
            "--at" => args.at_value = Some(take_value!()),
            "--delay" | "--timeout" => args.delay_value = Some(take_value!()),
            "-m" | "--message" => args.message = take_value!(),
            "--format" | "--fmt" | "--countdown-format" => args.format = Some(take_value!()),
            _ => {
                if token.len() > 2
                    && token.starts_with('-')
                    && !token.starts_with("--")
                    && token[1..].chars().all(|c| "yfvnq".contains(c))
                {
                    for ch in token[1..].chars() {
                        match ch {
                            'y' => args.yes = true,
                            'f' => args.force = true,
                            'n' => args.dry_run = true,
                            'v' => args.verbose = true,
                            'q' => args.quiet = true,
                            _ => {}
                        }
                    }
                } else if token.starts_with("-m") && token.len() > 2 {
                    args.message = token[2..].trim_start_matches('=').to_string();
                } else if token.starts_with('-') && token != "-" {
                    return Err(format!(
                        "Unknown flag \"{token}\". Run \"shutpc --help\" for all options."
                    ));
                } else {
                    args.positional.push(token.clone());
                }
            }
        }
        i += 1;
    }
    Ok(args)
}

fn route(args: &mut Args) -> Result<Option<String>, String> {
    let specified = [&args.in_value, &args.at_value, &args.delay_value]
        .iter()
        .filter(|o| o.is_some())
        .count();
    if specified > 1 {
        return Err("Give only one of --in, --at or --delay".into());
    }
    let mut rest: Vec<String> = args.positional.clone();
    let mut action: Option<String> = None;

    fn set_time(args: &mut Args, value: &str, mode: &str) -> Result<(), String> {
        if mode == "auto" && value.trim().eq_ignore_ascii_case("now") {
            return Ok(());
        }
        if args.in_value.is_some() || args.at_value.is_some() || args.delay_value.is_some() {
            return Err(format!(
                "Unexpected extra time \"{value}\" — you already gave --in/--at/--delay"
            ));
        }
        if mode == "at" || (mode == "auto" && is_clock_time(value)) {
            args.at_value = Some(value.to_string());
        } else {
            args.in_value = Some(value.to_string());
        }
        Ok(())
    }

    fn take_keyword(args: &mut Args, arr: &[String]) -> Result<usize, String> {
        let kw = arr[0].to_ascii_lowercase();
        if kw != "in" && kw != "after" && kw != "at" {
            return Ok(0);
        }
        if arr.len() < 2 {
            return Err(format!(
                "\"{}\" needs a time after it (e.g. shutpc {} 90m)",
                arr[0], arr[0]
            ));
        }
        set_time(args, &arr[1], if kw == "at" { "at" } else { "in" })?;
        Ok(2)
    }

    if !rest.is_empty() {
        let first_lower = rest[0].to_ascii_lowercase();
        let canonical = crate::actions::normalize_action(&rest[0])
            .ok()
            .map(|s| s.to_string());
        if ["in", "after", "at"].contains(&first_lower.as_str()) && rest.len() >= 2 {
            action = Some("shutdown".into());
            let n = take_keyword(args, &rest)?;
            rest.drain(..n);
        } else if (first_lower == "timer" || first_lower == "timers") && rest.len() >= 2 {
            // `shutpc timer 45m` sets a shutdown timer; bare `shutpc timer` shows status.
            action = Some("shutdown".into());
            let after: Vec<String> = rest[1..].to_vec();
            let n = take_keyword(args, &after)?;
            if n > 0 {
                rest.drain(..1 + n);
            } else {
                let v = after[0].clone();
                set_time(args, &v, "auto")?;
                rest.drain(..2);
            }
        } else if let Some(c) = canonical {
            action = Some(c);
            rest.remove(0);
        } else if is_clock_time(&rest[0]) || parse_duration(&rest[0], 60.0).is_ok() {
            action = Some("shutdown".into());
            let v = rest[0].clone();
            set_time(args, &v, "auto")?;
            rest.remove(0);
        } else {
            // Re-surface the friendly unknown-action error.
            crate::actions::normalize_action(&rest[0])?;
        }
    }
    if !rest.is_empty() {
        if action.is_none() {
            return Err(format!("Unexpected argument \"{}\"", rest[0]));
        }
        let n = take_keyword(args, &rest)?;
        if n > 0 {
            rest.drain(..n);
        } else {
            let v = rest[0].clone();
            set_time(args, &v, "auto")?;
            rest.remove(0);
        }
    }
    if !rest.is_empty() {
        return Err(format!("Unexpected extra arguments: {}", rest.join(" ")));
    }
    if action.is_none()
        && (args.in_value.is_some()
            || args.at_value.is_some()
            || args.delay_value.is_some()
            || args.countdown)
    {
        action = Some("shutdown".into());
    }
    Ok(action)
}

fn resolve_delay(args: &Args, now: &LocalNow) -> Result<(i64, i64), String> {
    if let Some(at) = &args.at_value {
        let target = parse_at(at, now)?;
        return Ok((seconds_until(target, now.epoch), target));
    }
    let delay = if let Some(v) = &args.in_value {
        parse_duration(v, 60.0)?
    } else if let Some(v) = &args.delay_value {
        parse_duration(v, 1.0)?
    } else {
        0
    };
    Ok((delay, now.epoch + delay))
}

fn read_line() -> String {
    let mut line = String::new();
    let _ = std::io::stdin().read_line(&mut line);
    line.trim().to_string()
}

fn prompt(text: &str) -> String {
    print!("{text}");
    let _ = std::io::stdout().flush();
    read_line()
}

fn interactive(args: &mut Args) -> Result<String, String> {
    let col = color_enabled(args.no_color, std::io::stdout().is_terminal());
    println!(
        "{}",
        paint("shutpc — what do you want to do?", ANSI_BOLD, col)
    );
    for (idx, (name, desc)) in MENU.iter().enumerate() {
        println!(
            "  {} {:<14} {}",
            paint(&format!("{})", idx + 1), ANSI_CYAN, col),
            name,
            desc
        );
    }
    let choice = prompt("Choose a number or type an action: ");
    let action = if let Ok(n) = choice.parse::<usize>() {
        MENU.get(n.wrapping_sub(1))
            .map(|(a, _)| a.to_string())
            .ok_or_else(|| format!("Menu choice \"{choice}\" is out of range"))?
    } else {
        crate::actions::normalize_action(&choice)?.to_string()
    };
    args.message = String::new();
    if action != "abort" && action != "status" {
        let when_prompt = if action == "awake" {
            "Keep awake for how long? e.g. 2h, 30m [until Ctrl-C]: "
        } else {
            "When? e.g. 90m, 1h30m, 3400s, 23:30, now [now]: "
        };
        let when = prompt(when_prompt);
        if !when.is_empty() && !when.eq_ignore_ascii_case("now") {
            if is_clock_time(&when) {
                args.at_value = Some(when);
            } else {
                args.in_value = Some(when);
            }
        }
        args.message = prompt("Message to display (optional, blank for none): ");
    }
    Ok(action)
}

fn run_doctor(args: &Args) -> i32 {
    let col = color_enabled(args.no_color, std::io::stdout().is_terminal());
    let report = diagnose();
    if args.json {
        println!("{}", report_to_json(&report));
        return if report.ok { 0 } else { 1 };
    }
    println!(
        "{}",
        paint(
            &format!(
                "shutpc doctor — {}/{}, shutpc {}",
                report.platform,
                std::env::consts::ARCH,
                VERSION
            ),
            ANSI_BOLD,
            col
        )
    );
    if !report.supported {
        eprintln!(
            "✗ Unsupported platform \"{}\". shutpc supports Linux, macOS and Windows.",
            report.platform
        );
        return 1;
    }
    let root = match report.is_root {
        None => "n/a (Windows)".to_string(),
        Some(true) => "yes".into(),
        Some(false) => "no (sudo will be used where needed)".into(),
    };
    println!("  running as root: {root}");
    if let Some(caps) = &report.capabilities {
        println!("  logind capabilities (yes = no sudo needed · challenge = password prompt · na = sudo required):");
        for (k, v) in caps {
            println!("    {k}={v}");
        }
    } else if report.platform == "darwin" {
        println!("  macOS: shutdown-class actions always require sudo.");
    }
    for tool in &report.tools {
        match &tool.path {
            Some(p) => println!("  {} {:<16} {}", paint("✓", ANSI_GREEN, col), tool.name, p),
            None => println!("  {} {:<16} NOT FOUND — {}", paint("✗", ANSI_RED, col), tool.name, tool.purpose),
        }
    }
    let verdict = if report.ok {
        "✓ This machine can run shutpc actions."
    } else {
        "✗ Some tools are missing (see above) — affected actions will fail with a clear error."
    };
    println!(
        "{}",
        paint(verdict, if report.ok { ANSI_GREEN } else { ANSI_RED }, col)
    );
    if report.ok {
        0
    } else {
        1
    }
}

fn remaining_of(target: Instant) -> i64 {
    let d = target.saturating_duration_since(Instant::now());
    // Ceil to whole seconds, matching the JS/Python builds: 0.99s left shows "1s".
    let secs = d.as_secs() as i64;
    if d.subsec_nanos() > 0 {
        secs + 1
    } else {
        secs
    }
}

#[allow(clippy::too_many_arguments)]
fn tick_line(
    remaining: i64,
    target_epoch: i64,
    offset: i64,
    now_epoch: i64,
    fmt: &str,
    suffix: &str,
    quiet: bool,
    json: bool,
    last: &mut Option<i64>,
) {
    if quiet || json || *last == Some(remaining) {
        return;
    }
    *last = Some(remaining);
    let rendered = format_countdown(remaining, target_epoch, offset, fmt, now_epoch);
    if std::io::stdout().is_terminal() {
        print!("\r\x1b[K⏳ {rendered} left — {suffix}");
        let _ = std::io::stdout().flush();
    } else {
        println!("⏳ {rendered} left — {suffix}");
    }
}

fn make_opts(args: &Args, effective_delay: i64, now: &LocalNow, sudo_mode: &str) -> BuildOpts {
    BuildOpts {
        platform: crate::platforms::current_platform().to_string(),
        delay_sec: effective_delay,
        message: args.message.clone(),
        force: args.force,
        sudo_mode: sudo_mode.to_string(),
        is_root: current_is_root(),
        now_epoch: now.epoch,
        offset_secs: now.offset,
        session_id: std::env::var("XDG_SESSION_ID").ok(),
    }
}

pub fn main(argv: Vec<String>) -> i32 {
    let mut args = match parse_args(&argv) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("Error: {e}");
            return 2;
        }
    };
    if args.help {
        println!("{}", help_text());
        return 0;
    }
    if args.version {
        println!("shutpc {VERSION}");
        return 0;
    }
    let first = args.positional.first().map(|s| s.to_ascii_lowercase());
    if first.as_deref() == Some("doctor") {
        if args.positional.len() > 1 {
            eprintln!(
                "Error: unexpected extra arguments: {}",
                args.positional[1..].join(" ")
            );
            return 2;
        }
        return run_doctor(&args);
    }
    if first.as_deref() == Some("completions") {
        let shell = args.positional.get(1).map(|s| s.to_ascii_lowercase());
        match shell {
            Some(s) if SHELLS.contains(&s.as_str()) && args.positional.len() == 2 => {
                match generate(&s) {
                    Ok(script) => {
                        print!("{script}");
                        return 0;
                    }
                    Err(e) => {
                        eprintln!("Error: {e}");
                        return 2;
                    }
                }
            }
            _ => {
                eprintln!("Error: usage: shutpc completions <{}>", SHELLS.join("|"));
                return 2;
            }
        }
    }

    // Periodic update check: every few runs, TTY only, notice on stderr so
    // --json/stdout consumers are never disturbed (opt out: --no-update-check).
    if !args.no_update_check && !args.json && !args.quiet && std::io::stdout().is_terminal() {
        if let Some(notice) = crate::update_check::check_for_update(VERSION) {
            eprintln!("{notice}");
        }
    }

    let action: String = match route(&mut args) {
        Ok(Some(a)) => a,
        Ok(None) => {
            // Bare "shutpc": when a timer is already active, showing its
            // status is the useful default — ahead of the menu/no-action error.
            let probe = crate::status::get_status_now();
            if crate::status::has_active_timer(&probe) {
                "status".to_string()
            } else if std::io::stdin().is_terminal() {
                match interactive(&mut args) {
                    Ok(a) => a,
                    Err(e) => {
                        eprintln!("Error: {e}");
                        return 2;
                    }
                }
            } else {
                eprintln!("Error: no action given. Run \"shutpc --help\", e.g. \"shutpc shutdown --in 90m\".\n");
                eprintln!("{}", help_text());
                return 2;
            }
        }
        Err(e) => {
            eprintln!("Error: {e}");
            return 2;
        }
    };

    if (action == "abort" || action == "status")
        && (args.in_value.is_some() || args.at_value.is_some() || args.delay_value.is_some())
    {
        eprintln!("Error: \"{action}\" does not take a time (--in/--at/--delay).");
        return 2;
    }
    if args.countdown && action == "abort" {
        eprintln!("Error: --countdown does not apply to \"{action}\".");
        return 2;
    }

    let now = local_now();
    let fmt = match resolve_format(args.format.as_deref()) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("Error: {e}");
            return 2;
        }
    };
    let (delay_sec, target_epoch) = match resolve_delay(&args, &now) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("Error: {e}");
            return 2;
        }
    };
    let raw_input = args
        .in_value
        .clone()
        .or_else(|| args.at_value.clone())
        .or_else(|| args.delay_value.clone());
    // Countdown mode is opt-in (--countdown only). By default the timer is
    // handed to the OS scheduler and shutpc exits like a normal command.
    // --no-countdown/--detach remain accepted and select that default.
    let tick_fmt = if args.format.is_some() { fmt.clone() } else { "clock".to_string() };
    let formatted_delay = format_countdown(delay_sec, target_epoch, now.offset, &fmt, now.epoch);
    let tick_delay = format_countdown(delay_sec, target_epoch, now.offset, &tick_fmt, now.epoch);
    let effective_delay = if args.countdown && action != "awake" {
        0
    } else {
        delay_sec
    };

    let mut plan: Plan = match build_plan(
        &action,
        &make_opts(&args, effective_delay, &now, &args.sudo_mode.clone()),
    ) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("Error: {e}");
            return 2;
        }
    };

    let mut capability: Option<Capability> = None;
    if plan.platform == "linux" && plan.needs_sudo && !current_is_root() {
        let cap = probe_capability(&action, "linux");
        match cap.level.as_str() {
            "yes" if args.sudo_mode == "auto" => {
                if let Ok(p) =
                    build_plan(&action, &make_opts(&args, effective_delay, &now, "never"))
                {
                    plan = p;
                    plan.note = [plan.note.clone(), cap.detail.clone()]
                        .iter()
                        .filter(|s| !s.is_empty())
                        .cloned()
                        .collect::<Vec<_>>()
                        .join(" ");
                }
            }
            "challenge" if args.sudo_mode == "auto" => {
                plan.note = format!(
                    "{} {} In a terminal shutpc will ask: sudo, or the logind password prompt.",
                    plan.note, cap.detail
                )
                .trim()
                .to_string();
            }
            "na" => {
                plan.note = [plan.note.clone(), cap.detail.clone()]
                    .iter()
                    .filter(|s| !s.is_empty())
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" ");
            }
            _ => {}
        }
        capability = Some(cap);
    }

    let make_report =
        |plan: &Plan, capability: &Option<Capability>, extra: &[(&str, String)]| -> String {
            let esc = json_escape;
            let argv_json = match &plan.argv {
                Some(a) => format!(
                    "[{}]",
                    a.iter()
                        .map(|x| format!("\"{}\"", esc(x)))
                        .collect::<Vec<_>>()
                        .join(",")
                ),
                None => "null".into(),
            };
            let mut fields = vec![
                "\"tool\":\"shutpc\"".to_string(),
                format!("\"version\":\"{}\"", esc(VERSION)),
                format!("\"action\":\"{}\"", esc(&plan.action)),
                format!("\"platform\":\"{}\"", esc(&plan.platform)),
                format!("\"delaySec\":{}", delay_sec),
                format!("\"target\":{}", target_epoch),
                format!("\"formattedDelay\":\"{}\"", esc(&formatted_delay)),
                format!(
                    "\"input\":{}",
                    match &raw_input {
                        Some(v) => format!("\"{}\"", esc(v)),
                        None => "null".into(),
                    }
                ),
                format!("\"message\":\"{}\"", esc(&plan.message)),
                format!("\"force\":{}", plan.force),
                format!("\"countdown\":{}", args.countdown),
                format!("\"dryRun\":{}", args.dry_run),
                format!("\"format\":\"{}\"", esc(&fmt)),
                format!(
                    "\"command\":{}",
                    if plan.display_command.is_empty() {
                        "null".to_string()
                    } else {
                        format!("\"{}\"", esc(&plan.display_command))
                    }
                ),
                format!("\"argv\":{argv_json}"),
                format!("\"needsSudo\":{}", plan.needs_sudo),
                format!("\"usedSudo\":{}", plan.used_sudo),
                format!("\"note\":\"{}\"", esc(&plan.note)),
                format!(
                    "\"capability\":{}",
                    match capability {
                        Some(c) => format!("\"{}\"", esc(&c.level)),
                        None => "null".into(),
                    }
                ),
            ];
            for (k, v) in extra {
                fields.push(format!("\"{k}\":{v}"));
            }
            format!("{{{}}}", fields.join(","))
        };

    let col_out = color_enabled(args.no_color, std::io::stdout().is_terminal());

    // Real status/timer reports are one-liners — skip the plan header
    // (command/note chatter) unless --dry-run previews it or --verbose asks.
    if !args.quiet && !args.json && !(action == "status" && !args.dry_run && !args.verbose) {
        if args.dry_run {
            println!("{}", paint("🧪 Dry run — nothing will be executed.", ANSI_YELLOW, col_out));
        }
        let when = if action == "awake" {
            if delay_sec > 0 {
                let from = raw_input
                    .as_ref()
                    .map(|r| format!(" (from \"{r}\")"))
                    .unwrap_or_default();
                format!(
                    " — keep awake for {formatted_delay}{from} · until {}",
                    format_clock(target_epoch, now.offset, now.epoch, now.offset)
                )
            } else {
                " — keep awake until Ctrl-C".to_string()
            }
        } else if delay_sec > 0 {
            let from = raw_input
                .as_ref()
                .map(|r| format!(" (from \"{r}\")"))
                .unwrap_or_default();
            format!(
                " — in {formatted_delay}{from} · at {}",
                format_clock(target_epoch, now.offset, now.epoch, now.offset)
            )
        } else {
            String::new()
        };
        println!(
            "{}",
            paint(
                &format!(
                    "{} {action}{when}",
                    if action == "shutdown" { "🛑" } else { "▶" }
                ),
                ANSI_BOLD,
                col_out
            )
        );
        if args.countdown || (action == "awake" && delay_sec > 0 && std::io::stdout().is_terminal())
        {
            if action == "awake" {
                println!("{}", paint(&format!("⏳ Countdown: shutpc stays running ({tick_delay} left), keeping this machine awake until then."), ANSI_CYAN, col_out));
            } else {
                println!("{}", paint(&format!("⏳ Countdown: shutpc stays running ({tick_delay} left), then executes at zero."), ANSI_CYAN, col_out));
            }
            println!(
                "   Command: {}",
                if plan.display_command.is_empty() {
                    "(informational — see note)".to_string()
                } else {
                    plan.display_command.clone()
                }
            );
        } else if !plan.display_command.is_empty() {
            println!("   Command: {}", plan.display_command);
        }
        if plan.needs_sudo || capability.is_some() {
            println!(
                "   Privilege: {}",
                describe_privilege(
                    &plan.platform,
                    plan.needs_sudo,
                    plan.used_sudo,
                    capability.as_ref()
                )
            );
        }
        if args.verbose {
            println!(
                "   platform={} delay={}s needsSudo={} usedSudo={} format={}",
                plan.platform, delay_sec, plan.needs_sudo, plan.used_sudo, fmt
            );
        }
        if !plan.note.is_empty() {
            println!("   Note: {}", plan.note);
        }
        if !args.countdown && delay_sec > 0 && !args.dry_run {
            if ["shutdown", "reboot", "halt"].contains(&action.as_str()) {
                println!("{}", paint("   Check anytime with: shutpc timer · Cancel anytime with: shutpc abort", ANSI_DIM, col_out));
            } else {
                println!("{}", paint("   Check anytime with: shutpc timer", ANSI_DIM, col_out));
            }
        }
    }

    if args.countdown && args.dry_run {
        if args.json {
            println!(
                "{}",
                make_report(&plan, &capability, &[("executed", "false".into())])
            );
        } else if !args.quiet {
            println!("   First tick would show: {tick_delay}");
            println!("Dry run only — nothing was executed. Remove --dry-run to run it for real.");
        }
        return 0;
    }

    if action == "status" && !args.dry_run {
        let info = crate::status::get_status(&plan.platform, now.epoch, now.offset);
        if args.countdown
            && info
                .scheduled
                .as_ref()
                .map(|s| s.target_epoch_sec.is_some())
                .unwrap_or(false)
            && !args.json
            && !args.quiet
        {
            // Live watch of an already-scheduled timer: observe only — Ctrl-C
            // stops watching, the scheduled timer itself is unaffected.
            let sched = info.scheduled.as_ref().unwrap();
            let target_epoch = sched.target_epoch_sec.unwrap();
            let target_instant = Instant::now()
                + Duration::from_secs((target_epoch - now.epoch).max(0) as u64);
            install_countdown_sigint_handler();
            let mut last: Option<i64> = None;
            let mut stopped = false;
            let mut remaining: i64;
            loop {
                if countdown_cancelled() {
                    stopped = true;
                    break;
                }
                remaining = remaining_of(target_instant);
                let suffix = format!(
                    "{} at {} (Ctrl-C stops watching; timer unaffected)",
                    sched.action,
                    format_clock(target_epoch, now.offset, now.epoch, now.offset)
                );
                tick_line(
                    remaining,
                    target_epoch,
                    now.offset,
                    now.epoch,
                    &tick_fmt,
                    &suffix,
                    false,
                    false,
                    &mut last,
                );
                if remaining == 0 {
                    break;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            restore_sigint_default();
            if std::io::stdout().is_terminal() {
                println!();
            }
            if stopped {
                println!("Watching stopped — the scheduled timer is unaffected. Cancel anytime with: shutpc abort");
                return 130;
            }
            println!(
                "{}",
                paint(
                    &format!("⏰ {} time reached.", sched.action),
                    &format!("{ANSI_BOLD}{ANSI_YELLOW}"),
                    col_out
                )
            );
            return 0;
        }
        if args.json {
            let scheduled_json = match &info.scheduled {
                Some(s) => format!(
                    "{{\"action\":\"{}\",\"kind\":\"{}\",\"targetEpochSec\":{},\"inSec\":{},\"source\":\"{}\"}}",
                    json_escape(&s.action),
                    json_escape(&s.kind),
                    s.target_epoch_sec.map(|v| v.to_string()).unwrap_or_else(|| "null".into()),
                    s.in_sec.map(|v| v.to_string()).unwrap_or_else(|| "null".into()),
                    json_escape(&s.source)
                ),
                None => "null".into(),
            };
            let timers_json = format!(
                "[{}]",
                info.timers
                    .iter()
                    .map(|t| format!("\"{}\"", json_escape(t)))
                    .collect::<Vec<_>>()
                    .join(",")
            );
            println!(
                "{}",
                make_report(
                    &plan,
                    &capability,
                    &[
                        ("executed", "true".into()),
                        ("status", if info.available { "0".into() } else { "1".into() }),
                        ("scheduled", scheduled_json),
                        ("timers", timers_json),
                    ]
                )
            );
        } else if !args.quiet {
            for line in &info.lines {
                if line.starts_with('⏰') {
                    println!(
                        "{}",
                        paint(line, &format!("{ANSI_BOLD}{ANSI_YELLOW}"), col_out)
                    );
                } else if line.starts_with("   ") {
                    println!("{}", paint(line, ANSI_DIM, col_out));
                } else if line.starts_with("No shutdown") {
                    println!("{}", paint(line, ANSI_GREEN, col_out));
                } else {
                    println!("{line}");
                }
            }
            if !info.available {
                eprintln!("Error: could not determine the scheduled shutdown state on {}.", plan.platform);
            }
        }
        return if info.available { 0 } else { 1 };
    }

    let mut user_chose_no_sudo = false;
    let needs_confirm = CONFIRM_ACTIONS.contains(&action.as_str())
        && !args.yes
        && !args.dry_run
        && plan.argv.is_some();
    if needs_confirm {
        if !std::io::stdin().is_terminal() {
            eprintln!(
                "Error: refusing to run a power action without confirmation in a non-terminal. Re-run with --yes, or preview first with --dry-run."
            );
            return 2;
        }
        let answer = prompt("Proceed? [y/N] ");
        if !(answer.eq_ignore_ascii_case("y") || answer.eq_ignore_ascii_case("yes")) {
            println!("Cancelled — nothing was executed.");
            return 130;
        }
        let is_challenge = capability
            .as_ref()
            .map(|c| c.level == "challenge")
            .unwrap_or(false);
        if is_challenge && args.sudo_mode == "auto" {
            let choice = prompt("logind needs a password for this. Use sudo, or run without sudo and answer the system prompt? [sudo|user] [sudo]: ")
                .to_ascii_lowercase();
            if choice == "user" || choice == "no" || choice == "n" {
                user_chose_no_sudo = true;
                if let Ok(p) =
                    build_plan(&action, &make_opts(&args, effective_delay, &now, "never"))
                {
                    plan = p;
                }
                println!("Running without sudo — watch for the system authentication prompt.");
            }
        }
    }

    // Generic countdown-then-execute (not for awake holds).
    if args.countdown && action != "awake" {
        let target_instant = Instant::now() + Duration::from_secs(delay_sec as u64);
        install_countdown_sigint_handler();
        let mut last: Option<i64> = None;
        let mut cancelled = false;
        let mut remaining: i64 = delay_sec;
        loop {
            if countdown_cancelled() {
                cancelled = true;
                break;
            }
            remaining = remaining_of(target_instant);
            let hint = if DETACH_ON_INTERRUPT.contains(&action.as_str()) {
                "Ctrl-C keeps timer running"
            } else {
                "Ctrl-C cancels"
            };
            let suffix = if std::io::stdout().is_terminal() {
                format!(
                    "{} at {} ({})",
                    action,
                    format_clock(target_epoch, now.offset, now.epoch, now.offset),
                    hint
                )
            } else {
                format!(
                    "{} at {}",
                    action,
                    format_clock(target_epoch, now.offset, now.epoch, now.offset)
                )
            };
            tick_line(
                remaining,
                target_epoch,
                now.offset,
                now.epoch,
                &tick_fmt,
                &suffix,
                args.quiet,
                args.json,
                &mut last,
            );
            if remaining == 0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        restore_sigint_default();
        if std::io::stdout().is_terminal() && !args.quiet && !args.json {
            println!();
        }
        if cancelled {
            if DETACH_ON_INTERRUPT.contains(&action.as_str()) && !args.dry_run {
                // Ctrl-C keeps the timer: hand the remaining time to the OS
                // scheduler and exit — the shutdown/reboot still fires.
                let native_delay = remaining.max(1);
                let cap_yes = capability
                    .as_ref()
                    .map(|c| c.level == "yes")
                    .unwrap_or(false);
                let sudo_mode = if user_chose_no_sudo || cap_yes {
                    "never".to_string()
                } else {
                    args.sudo_mode.clone()
                };
                match build_plan(&action, &make_opts(&args, native_delay, &now, &sudo_mode)) {
                    Ok(native_plan) => match &native_plan.argv {
                        Some(argv) => match Command::new(&argv[0]).args(&argv[1..]).status() {
                            Ok(st) if st.success() => {
                                if !args.quiet && !args.json {
                                    println!(
                                        "⏳ Timer continues in background — {action} in {} (at {}). Check with: shutpc timer · Cancel with: shutpc abort",
                                        crate::times::format_duration(native_delay),
                                        format_clock(
                                            now.epoch + native_delay,
                                            now.offset,
                                            now.epoch,
                                            now.offset
                                        )
                                    );
                                }
                                return 0;
                            }
                            Ok(st) => {
                                let code = st.code().unwrap_or(1);
                                eprintln!(
                                    "Command failed with exit code {code}: {}",
                                    native_plan.display_command
                                );
                                return code;
                            }
                            Err(e) => {
                                eprintln!("Error: could not keep the timer running in the background ({e}). Countdown cancelled — nothing was executed.");
                                return 130;
                            }
                        },
                        None => {
                            eprintln!("Countdown cancelled — nothing was executed.");
                            return 130;
                        }
                    },
                    Err(e) => {
                        eprintln!("Error: could not keep the timer running in the background ({e}). Countdown cancelled — nothing was executed.");
                        return 130;
                    }
                }
            }
            eprintln!("Countdown cancelled — nothing was executed.");
            return 130;
        }
    }

    // Timed awake hold: holder process + visible countdown alongside it.
    // (Std-only build: Ctrl-C terminates via the default signal disposition;
    // in a terminal the holder in the same process group receives it too.)
    let mut awake_executed = false;
    if action == "awake"
        && delay_sec > 0
        && !args.dry_run
        && (args.countdown || std::io::stdout().is_terminal())
    {
        let argv = plan.argv.clone().expect("awake plan has argv");
        let mut child = match Command::new(&argv[0]).args(&argv[1..]).spawn() {
            Ok(c) => c,
            Err(e) => {
                eprintln!("Error: could not start the keep-awake helper: {e}. Run \"shutpc doctor\" to check the required tools.");
                return 1;
            }
        };
        let target_instant = Instant::now() + Duration::from_secs(delay_sec as u64);
        let mut last: Option<i64> = None;
        let mut holder_failed: Option<i32> = None;
        loop {
            if let Some(status) = child.try_wait().ok().flatten() {
                if Instant::now() < target_instant - Duration::from_secs(1) {
                    holder_failed = Some(status.code().unwrap_or(1));
                }
                break;
            }
            let remaining = remaining_of(target_instant);
            let suffix = format!(
                "awake until {} (Ctrl-C releases)",
                format_clock(target_epoch, now.offset, now.epoch, now.offset)
            );
            tick_line(
                remaining,
                target_epoch,
                now.offset,
                now.epoch,
                &tick_fmt,
                &suffix,
                args.quiet,
                args.json,
                &mut last,
            );
            if remaining == 0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        let status = child.wait().ok();
        awake_executed = true;
        if std::io::stdout().is_terminal() && !args.quiet && !args.json {
            println!();
        }
        if let Some(code) = holder_failed {
            eprintln!("Error: the keep-awake helper exited early (code {code}). Run \"shutpc doctor\" to check the required tools.");
            return 1;
        }
        if let Some(st) = status {
            if !st.success() {
                let code = st.code().unwrap_or(1);
                eprintln!("Keep-awake helper exited with code {code}.");
                return code;
            }
        }
    }

    if !awake_executed {
        if args.dry_run {
            // Nothing to run.
        } else if let Some(argv) = &plan.argv {
            match Command::new(&argv[0]).args(&argv[1..]).status() {
                Ok(st) => {
                    if !st.success() {
                        let code = st.code().unwrap_or(1);
                        if args.json {
                            println!(
                                "{}",
                                make_report(
                                    &plan,
                                    &capability,
                                    &[("executed", "false".into()), ("status", code.to_string())]
                                )
                            );
                        }
                        eprintln!(
                            "Command failed with exit code {code}: {}",
                            plan.display_command
                        );
                        return code;
                    }
                }
                Err(e) => {
                    eprintln!("Error: could not run \"{}\": {e}", plan.display_command);
                    return 1;
                }
            }
        }
    }

    if args.json {
        println!(
            "{}",
            make_report(
                &plan,
                &capability,
                &[
                    ("executed", (!args.dry_run).to_string()),
                    ("status", "0".into())
                ]
            )
        );
    } else if !args.quiet {
        let done_line = if args.dry_run {
            "Dry run only — nothing was executed. Remove --dry-run to run it for real.".to_string()
        } else if action == "abort" {
            "Abort requested.".to_string()
        } else if action == "status" {
            "Done.".to_string()
        } else if action == "awake" {
            if delay_sec > 0 {
                format!("Done — awake hold finished ({formatted_delay}).")
            } else {
                "Done — awake released.".to_string()
            }
        } else if args.countdown {
            format!("Done — executed: {}", plan.display_command)
        } else if delay_sec > 0 {
            let suffix = if ["shutdown", "reboot", "halt"].contains(&action.as_str()) {
                " Check with: shutpc timer · Cancel with: shutpc abort"
            } else {
                " Check with: shutpc timer"
            };
            format!(
                "Done — {action} scheduled in {formatted_delay} (at {}).{suffix}",
                format_clock(target_epoch, now.offset, now.epoch, now.offset)
            )
        } else {
            format!("Done — executed: {}", plan.display_command)
        };
        println!("{}", paint(&done_line, ANSI_GREEN, col_out));
    }
    0
}
