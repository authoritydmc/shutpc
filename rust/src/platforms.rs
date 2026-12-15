//! Per-OS command builders — mirrors lib/platforms/*.js in the Node build.

use crate::actions::normalize_action;
use crate::times::components_from_epoch;

pub const TASK_FOLDER: &str = "\\PCNap\\ShutPC";

#[derive(Clone, Debug)]
pub struct Plan {
    pub action: String,
    pub platform: String,
    pub delay_sec: i64,
    pub message: String,
    pub force: bool,
    pub needs_sudo: bool,
    pub used_sudo: bool,
    pub argv: Option<Vec<String>>,
    pub display_command: String,
    pub note: String,
}

#[derive(Clone, Debug)]
pub struct BuildOpts {
    pub platform: String,
    pub delay_sec: i64,
    pub message: String,
    pub force: bool,
    pub sudo_mode: String,
    pub is_root: bool,
    pub now_epoch: i64,
    pub offset_secs: i64,
    pub session_id: Option<String>,
}

impl Default for BuildOpts {
    fn default() -> Self {
        BuildOpts {
            platform: current_platform().to_string(),
            delay_sec: 0,
            message: String::new(),
            force: false,
            sudo_mode: "auto".into(),
            is_root: false,
            now_epoch: 0,
            offset_secs: 0,
            session_id: None,
        }
    }
}

pub fn current_platform() -> &'static str {
    match std::env::consts::OS {
        "linux" => "linux",
        "macos" => "darwin",
        "windows" => "win32",
        _ => "unknown",
    }
}

pub fn current_is_root() -> bool {
    #[cfg(unix)]
    {
        extern "C" {
            fn getuid() -> u32;
        }
        unsafe { getuid() == 0 }
    }
    #[cfg(not(unix))]
    {
        false
    }
}

fn quote_arg(arg: &str) -> String {
    if !arg.is_empty()
        && arg
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"@%+=:,./-".contains(&b))
    {
        arg.to_string()
    } else {
        format!("'{}'", arg.replace('\'', "'\\''"))
    }
}

pub fn format_command(argv: &[String]) -> String {
    argv.iter()
        .map(|a| quote_arg(a))
        .collect::<Vec<_>>()
        .join(" ")
}

fn task_args(task_name: &str, run: &str, target_epoch: i64, offset: i64) -> Vec<String> {
    let (y, mo, d, h, mi, _) = components_from_epoch(target_epoch, offset);
    vec![
        "schtasks".into(),
        "/create".into(),
        "/tn".into(),
        format!("{TASK_FOLDER}{task_name}"),
        "/tr".into(),
        run.to_string(),
        "/sc".into(),
        "once".into(),
        "/sd".into(),
        format!("{mo:02}/{d:02}/{y:04}"),
        "/st".into(),
        format!("{h:02}:{mi:02}"),
        "/f".into(),
    ]
}

type Built = (Option<Vec<String>>, bool, String);

fn linux(action: &str, o: &BuildOpts) -> Result<Built, String> {
    let delay = o.delay_sec;
    let mins = (delay.max(0) + 59) / 60;
    let at = if delay > 0 {
        format!("+{mins}")
    } else {
        "now".to_string()
    };
    let msg: Vec<String> = if o.message.is_empty() {
        vec![]
    } else {
        vec![o.message.clone()]
    };
    let round_note = if delay > 0 && delay % 60 != 0 {
        format!("Linux shutdown works in whole minutes, so {delay}s rounds up to +{mins}.")
    } else {
        String::new()
    };
    let v = |parts: &[&str]| Some(parts.iter().map(|s| s.to_string()).collect::<Vec<_>>());
    Ok(match action {
        "shutdown" => {
            let mut a = vec!["shutdown".to_string(), "-h".into(), at];
            a.extend(msg);
            (Some(a), true, round_note)
        }
        "reboot" => {
            let mut a = vec!["shutdown".to_string(), "-r".into(), at];
            a.extend(msg);
            (Some(a), true, round_note)
        }
        "halt" => {
            let mut a = vec!["shutdown".to_string(), "-H".into(), at];
            a.extend(msg);
            (Some(a), true, round_note)
        }
        "suspend" | "hibernate" | "hybrid-sleep" => {
            if delay > 0 {
                (
                    v(&["systemd-run", &format!("--on-active={delay}s"), "systemctl", action]),
                    true,
                    format!("Delayed {action} is scheduled with systemd-run. Cancel it with `systemctl list-timers` to find the run-*.timer unit, then `systemctl stop <unit>`."),
                )
            } else {
                let note = if action == "hibernate" {
                    "Hibernation needs a configured swap partition/file.".to_string()
                } else {
                    String::new()
                };
                (v(&["systemctl", action]), true, note)
            }
        }
        "awake" => {
            let why = if o.message.is_empty() { "shutpc caffeine mode".to_string() } else { o.message.clone() };
            (
                Some(vec![
                    "systemd-inhibit".into(),
                    "--what=idle".into(),
                    "--mode=block".into(),
                    "--who=shutpc".into(),
                    format!("--why={why}"),
                    "sleep".into(),
                    if delay > 0 { delay.to_string() } else { "infinity".into() },
                ]),
                false,
                if delay > 0 {
                    format!("Holds a logind idle inhibitor for {delay}s (prevents idle sleep). Ctrl-C releases it early.")
                } else {
                    "Holds a logind idle inhibitor until Ctrl-C. Use --in <time> for a timed hold.".into()
                },
            )
        }
        "logoff" => {
            let session = o.session_id.clone().or_else(|| std::env::var("XDG_SESSION_ID").ok());
            match session {
                Some(s) => (
                    v(&["loginctl", "terminate-session", &s]),
                    false,
                    if delay > 0 {
                        "Linux logoff cannot be delayed; it will happen immediately at the end of the countdown.".into()
                    } else {
                        String::new()
                    },
                ),
                None => {
                    return Err("Cannot log off on Linux: $XDG_SESSION_ID is not set in this shell (run shutpc from inside your graphical session, not over plain ssh/tmux outside it).".into())
                }
            }
        }
        "lock" => (
            v(&["loginctl", "lock-session"]),
            false,
            if delay > 0 {
                "Screen lock cannot be delayed natively; use --countdown to lock after a delay.".into()
            } else {
                "Requires logind (systemd).".into()
            },
        ),
        "abort" => (v(&["shutdown", "-c"]), true, String::new()),
        "status" => (
            v(&["shutdown", "--show"]),
            false,
            "Asks logind for a scheduled shutdown/reboot/halt (systemd >= 250; shutpc falls back to busctl). `systemctl list-jobs` does not show it. Delayed sleep/hibernate from systemd-run shows in `systemctl list-timers`.".into(),
        ),
        _ => return Err(format!("Unsupported action \"{action}\" on Linux")),
    })
}

fn macos(action: &str, o: &BuildOpts) -> Result<Built, String> {
    let delay = o.delay_sec;
    let mins = (delay.max(0) + 59) / 60;
    let at = if delay > 0 {
        format!("+{mins}")
    } else {
        "now".to_string()
    };
    let msg_note = if o.message.is_empty() {
        ""
    } else {
        "macOS `shutdown` has no message argument, so the message is not sent."
    };
    let round_note = if delay > 0 && delay % 60 != 0 {
        format!("macOS shutdown works in whole minutes, so {delay}s rounds up to +{mins}.")
    } else {
        String::new()
    };
    let join = |parts: &[&str]| {
        parts
            .iter()
            .filter(|p| !p.is_empty())
            .copied()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let v = |parts: &[&str]| Some(parts.iter().map(|s| s.to_string()).collect::<Vec<_>>());
    Ok(match action {
        "shutdown" => (v(&["shutdown", "-h", &at]), true, join(&[&round_note, msg_note])),
        "reboot" => (v(&["shutdown", "-r", &at]), true, join(&[&round_note, msg_note])),
        "halt" => (
            v(&["shutdown", "-h", &at]),
            true,
            join(&["macOS has no separate halt; this powers off, same as shutdown.", &round_note]),
        ),
        "suspend" | "hibernate" | "hybrid-sleep" => {
            let note = join(&[
                if action == "suspend" { "" } else { "macOS treats sleep/hibernate/hybrid-sleep as one state (see `pmset -g` hibernatemode)." },
                &round_note,
            ]);
            if delay > 0 {
                (v(&["shutdown", "-s", &at]), true, note)
            } else {
                (v(&["pmset", "sleepnow"]), true, note)
            }
        }
        "awake" => {
            let mut a = vec!["caffeinate".to_string(), "-d".into(), "-i".into()];
            if delay > 0 {
                a.push("-t".into());
                a.push(delay.to_string());
            }
            (
                Some(a),
                false,
                if delay > 0 {
                    format!("Prevents display + idle sleep for {delay}s (caffeinate -t).")
                } else {
                    "Prevents display + idle sleep until Ctrl-C (caffeinate).".into()
                },
            )
        }
        "logoff" => (
            v(&["osascript", "-e", "tell application \"System Events\" to log out"]),
            false,
            if delay > 0 {
                "macOS logoff cannot be delayed natively; it will happen immediately at the end of the countdown.".into()
            } else {
                String::new()
            },
        ),
        "lock" => (
            v(&["open", "-a", "ScreenSaverEngine"]),
            false,
            if delay > 0 {
                "Screen lock cannot be delayed natively; use --countdown to lock after a delay. The screen only counts as locked if \"require password after sleep/screensaver\" is enabled.".into()
            } else {
                "Starts the screensaver; locked only if require-password is enabled in macOS settings.".into()
            },
        ),
        "abort" => (v(&["killall", "shutdown"]), true, "Cancels a shutdown/reboot/sleep scheduled by `shutdown`.".into()),
        "status" => (
            v(&["pmset", "-g", "sched"]),
            false,
            "Shows pmset-scheduled wake/sleep events. A `shutdown +N` countdown is not listed here; cancel it with `shutpc abort`.".into(),
        ),
        _ => return Err(format!("Unsupported action \"{action}\" on macOS")),
    })
}

fn windows(action: &str, o: &BuildOpts) -> Result<Built, String> {
    let delay = o.delay_sec;
    let target_epoch = o.now_epoch + delay;
    let trunc_note = if o.message.chars().count() > 127 {
        "Message truncated to 127 chars (Windows limit)."
    } else {
        ""
    };
    let mut msg_arg: Vec<String> = vec![];
    if !o.message.is_empty() {
        msg_arg = vec!["/c".into(), o.message.chars().take(127).collect()];
    }
    let force_arg: Vec<String> = if o.force { vec!["/f".into()] } else { vec![] };
    let sched_note = "Scheduled with Task Scheduler (schtasks). Cancel with `shutpc abort`. If task creation is blocked by policy, use `--countdown` instead.";
    let v = |parts: &[&str]| Some(parts.iter().map(|s| s.to_string()).collect::<Vec<_>>());
    Ok(match action {
        "shutdown" | "halt" => {
            let mut a = vec!["shutdown".to_string(), "/s".into(), "/t".into(), delay.to_string()];
            a.extend(force_arg.clone());
            a.extend(msg_arg.clone());
            (
                Some(a),
                false,
                [
                    if action == "halt" { "Windows has no separate halt; /s powers off." } else { "" },
                    trunc_note,
                ]
                .iter()
                .filter(|p| !p.is_empty())
                .copied()
                .collect::<Vec<_>>()
                .join(" "),
            )
        }
        "reboot" => {
            let mut a = vec!["shutdown".to_string(), "/r".into(), "/t".into(), delay.to_string()];
            a.extend(force_arg.clone());
            a.extend(msg_arg.clone());
            (Some(a), false, trunc_note.to_string())
        }
        "hibernate" => {
            if delay > 0 {
                (
                    Some(task_args("Hibernate", &format!("shutdown.exe /h{}", if o.force { " /f" } else { "" }), target_epoch, o.offset_secs)),
                    false,
                    format!("{sched_note} Hibernate must be enabled (`powercfg /hibernate on`)."),
                )
            } else {
                let mut a = vec!["shutdown".to_string(), "/h".into()];
                a.extend(force_arg.clone());
                (Some(a), false, "Hibernate must be enabled (`powercfg /hibernate on`).".into())
            }
        }
        "suspend" | "hybrid-sleep" => {
            let state = if o.force { "0,1,1" } else { "0,1,0" };
            if delay > 0 {
                let task = if action == "suspend" { "Sleep" } else { "HybridSleep" };
                let note = if action == "hybrid-sleep" {
                    format!("{sched_note} Only hybrid-sleeps if hybrid sleep is enabled in power settings.")
                } else {
                    sched_note.to_string()
                };
                (
                    Some(task_args(task, &format!("rundll32.exe powrprof.dll,SetSuspendState {state}"), target_epoch, o.offset_secs)),
                    false,
                    note,
                )
            } else {
                (
                    v(&["rundll32.exe", "powrprof.dll,SetSuspendState", state]),
                    false,
                    if action == "hybrid-sleep" { "Only hybrid-sleeps if hybrid sleep is enabled in power settings.".into() } else { String::new() },
                )
            }
        }
        "awake" => {
            let body = if delay > 0 {
                format!("Start-Sleep -Seconds {delay}")
            } else {
                "while ($true) { Start-Sleep -Seconds 60 }".to_string()
            };
            // Decimal [uint32] casts: PowerShell parses 0x80000000 as
            // signed Int32, which fails UInt32 conversion at runtime.
            let script = format!(
                "Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);'; [Win32.Power]::SetThreadExecutionState([uint32]2147483651) | Out-Null; try {{ {body} }} finally {{ [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null }}"
            );
            (
                Some(vec!["powershell.exe".into(), "-NoProfile".into(), "-Command".into(), script]),
                false,
                if delay > 0 {
                    format!("Keeps the system awake {delay}s via SetThreadExecutionState; your powercfg settings are unchanged. Ctrl-C releases early.")
                } else {
                    "Keeps the system awake until Ctrl-C via SetThreadExecutionState; your powercfg settings are unchanged.".into()
                },
            )
        }
        "logoff" => {
            if delay > 0 {
                (
                    Some(task_args("Logoff", &format!("shutdown.exe /l{}", if o.force { " /f" } else { "" }), target_epoch, o.offset_secs)),
                    false,
                    sched_note.to_string(),
                )
            } else {
                let mut a = vec!["shutdown".to_string(), "/l".into()];
                a.extend(force_arg.clone());
                (Some(a), false, String::new())
            }
        }
        "lock" => {
            if delay > 0 {
                (
                    Some(task_args("Lock", "rundll32.exe user32.dll,LockWorkStation", target_epoch, o.offset_secs)),
                    false,
                    sched_note.to_string(),
                )
            } else {
                (v(&["rundll32.exe", "user32.dll,LockWorkStation"]), false, String::new())
            }
        }
        "abort" => (
            v(&["shutdown", "/a"]),
            false,
            "Cancels a pending `shutdown /t` countdown. To also remove shutpc Task Scheduler jobs, list them with `schtasks /query /fo LIST | findstr ShutPC` and delete each with `schtasks /delete /tn \"NAME\" /f`. Missing tasks error harmlessly.".into(),
        ),
        "status" => (
            None,
            false,
            "Windows cannot query a pending `shutdown /t` countdown from the command line. Scheduled shutpc jobs: schtasks /query /fo LIST | findstr ShutPC. Cancel any time with `shutpc abort`.".into(),
        ),
        _ => return Err(format!("Unsupported action \"{action}\" on Windows")),
    })
}

pub fn build_plan(action_input: &str, opts: &BuildOpts) -> Result<Plan, String> {
    let action = normalize_action(action_input)?.to_string();
    let platform = opts.platform.clone();
    let built = match platform.as_str() {
        "linux" => linux(&action, opts)?,
        "darwin" => macos(&action, opts)?,
        "win32" => windows(&action, opts)?,
        _ => {
            return Err(format!(
                "Unsupported platform \"{platform}\". shutpc supports Linux, macOS and Windows; on other systems run your OS shutdown command directly."
            ))
        }
    };
    let (mut argv, needs_sudo, note) = built;
    let mut used_sudo = false;
    let should_sudo = argv.is_some()
        && platform != "win32"
        && !opts.is_root
        && (opts.sudo_mode == "always" || (opts.sudo_mode == "auto" && needs_sudo));
    if should_sudo {
        let a = argv.take().expect("checked is_some above");
        let mut with_sudo = vec!["sudo".to_string()];
        with_sudo.extend(a);
        argv = Some(with_sudo);
        used_sudo = true;
    }
    let display_command = match &argv {
        Some(a) => format_command(a),
        None => String::new(),
    };
    Ok(Plan {
        action,
        platform,
        delay_sec: opts.delay_sec.max(0),
        message: opts.message.clone(),
        force: opts.force,
        needs_sudo,
        used_sudo,
        argv,
        display_command,
        note,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(platform: &str) -> BuildOpts {
        BuildOpts {
            platform: platform.into(),
            is_root: true,
            now_epoch: 0,
            ..BuildOpts::default()
        }
    }

    #[test]
    fn linux_commands() {
        let mut o = opts("linux");
        o.delay_sec = 5400;
        o.message = "bye".into();
        assert_eq!(
            build_plan("shutdown", &o).unwrap().argv.unwrap(),
            vec!["shutdown", "-h", "+90", "bye"]
        );
        o.delay_sec = 7200;
        o.message = String::new();
        assert_eq!(
            build_plan("awake", &o)
                .unwrap()
                .argv
                .unwrap()
                .last()
                .unwrap(),
            "7200"
        );
        assert_eq!(build_plan("caffeine", &o).unwrap().action, "awake");
    }

    #[test]
    fn windows_schtasks_and_awake_cast() {
        let mut o = opts("win32");
        o.now_epoch = crate::times::days_from_civil(2026, 12, 14) * 86_400 + 2 * 3600;
        o.delay_sec = 1800;
        let argv = build_plan("sleep", &o).unwrap().argv.unwrap();
        assert_eq!(argv[0], "schtasks");
        assert!(argv.iter().any(|a| a == "12/14/2026"));
        assert!(argv.iter().any(|a| a == "02:30"));
        o.delay_sec = 7200;
        let script = build_plan("awake", &o)
            .unwrap()
            .argv
            .unwrap()
            .pop()
            .unwrap();
        assert!(script.contains("[uint32]2147483651"), "{script}");
        assert!(!script.contains("0x80000000"), "{script}");
    }

    #[test]
    fn sudo_prefixing() {
        let mut o = opts("linux");
        o.is_root = false;
        o.delay_sec = 60;
        assert_eq!(build_plan("shutdown", &o).unwrap().argv.unwrap()[0], "sudo");
        o.sudo_mode = "never".into();
        assert_eq!(
            build_plan("shutdown", &o).unwrap().argv.unwrap()[0],
            "shutdown"
        );
    }
}
