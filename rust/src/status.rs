//! Status probe — mirrors lib/status.js in the Node build.
//!
//! Linux `shutdown +N` goes to logind's ScheduledShutdown property —
//! `systemctl list-jobs` never shows it (the 0.3.3 status bug: "No jobs
//! running" while a shutdown was pending). This probes `shutdown --show`
//! (systemd >= 250) with a `busctl` fallback and also lists transient
//! systemd-run timers.

use crate::platforms::current_platform;
use crate::times::{format_clock, format_duration};
use std::process::Command;

#[derive(Clone, Debug)]
pub struct Scheduled {
    pub action: String,
    pub kind: String,
    pub target_epoch_sec: Option<i64>,
    pub in_sec: Option<i64>,
    pub source: String,
    pub raw: String,
}

#[derive(Clone, Debug)]
pub struct StatusInfo {
    pub platform: String,
    pub scheduled: Option<Scheduled>,
    pub timers: Vec<String>,
    pub lines: Vec<String>,
    pub available: bool,
}

pub fn has_active_timer(info: &StatusInfo) -> bool {
    info.scheduled.is_some()
}

fn kind_to_action(kind: &str) -> &str {
    match kind {
        "poweroff" | "exit" => "shutdown",
        "halt" => "halt",
        "reboot" | "kexec" => "reboot",
        other => other,
    }
}

/// Parse `busctl get-property … ScheduledShutdown` output, e.g.
/// `(st) "poweroff" 1797368907043608` -> ("poweroff", 1797368907043608).
/// An empty kind means nothing is scheduled.
pub fn parse_scheduled_property(text: &str) -> Option<(String, i64)> {
    let start = text.find("(st)")?;
    let rest = &text[start + 4..];
    let q1 = rest.find('"')?;
    let q2 = rest[q1 + 1..].find('"')? + q1 + 1;
    let kind = rest[q1 + 1..q2].to_string();
    let tail = rest[q2 + 1..].trim_start();
    let digits: String = tail.chars().take_while(|c| c.is_ascii_digit()).collect();
    let epoch_usec: i64 = digits.parse().ok()?;
    Some((kind, epoch_usec))
}

struct Captured {
    success: bool,
    stdout: String,
    stderr: String,
}

fn capture(argv: &[&str]) -> Option<Captured> {
    let out = Command::new(argv[0]).args(&argv[1..]).output().ok()?;
    Some(Captured {
        success: out.status.success(),
        stdout: String::from_utf8_lossy(&out.stdout).to_string(),
        stderr: String::from_utf8_lossy(&out.stderr).to_string(),
    })
}

fn linux_status(now_epoch: i64, offset: i64) -> StatusInfo {
    let mut timers = Vec::new();
    if let Some(r) = capture(&["systemctl", "list-timers", "--all", "--no-pager", "--no-legend"]) {
        if r.success {
            for line in r.stdout.lines() {
                // Delayed sleep/hibernate from `systemd-run --on-active=…`
                // shows up as a transient run-*.timer unit.
                if line.split_whitespace().any(|tok| tok.starts_with("run-") && tok.ends_with(".timer")) {
                    timers.push(line.trim().to_string());
                }
            }
        }
    }

    let show = capture(&["shutdown", "--show"]);
    let show_text = match &show {
        Some(r) => format!("{}\n{}", r.stdout, r.stderr).trim().to_string(),
        None => String::new(),
    };
    let show_lower = show_text.to_ascii_lowercase();
    let show_none = show_lower.contains("no scheduled shutdown");
    let show_scheduled = show_lower.contains("scheduled for");

    let prop = capture(&[
        "busctl",
        "get-property",
        "org.freedesktop.login1",
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
        "ScheduledShutdown",
    ])
    .and_then(|r| parse_scheduled_property(&r.stdout));

    let mut scheduled: Option<Scheduled> = None;
    let mut available = false;
    if let Some((kind, epoch_usec)) = prop {
        available = true;
        if !kind.is_empty() && epoch_usec > 0 {
            let target_epoch = epoch_usec / 1_000_000;
            scheduled = Some(Scheduled {
                action: kind_to_action(&kind).to_string(),
                kind,
                target_epoch_sec: Some(target_epoch),
                in_sec: Some((target_epoch - now_epoch).max(0)),
                source: "logind (busctl)".into(),
                raw: String::new(),
            });
        }
    } else if let (Some(r), true) = (&show, show_scheduled) {
        if r.success {
            available = true;
            let first = show_text
                .lines()
                .find(|l| l.to_ascii_lowercase().contains("scheduled for"))
                .unwrap_or(&show_text)
                .trim()
                .to_string();
            let pretty = first
                .to_ascii_lowercase()
                .split(" scheduled for")
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            let action = if pretty.starts_with("reboot") {
                "reboot"
            } else if pretty.starts_with("halt") {
                "halt"
            } else {
                "shutdown"
            };
            scheduled = Some(Scheduled {
                action: action.into(),
                kind: String::new(),
                target_epoch_sec: None,
                in_sec: None,
                source: "shutdown --show".into(),
                raw: first,
            });
        }
    } else if show_none {
        available = true;
    }

    let mut lines = Vec::new();
    if let Some(s) = &scheduled {
        if let Some(target) = s.target_epoch_sec {
            let in_sec = s.in_sec.unwrap_or(0);
            lines.push(format!(
                "⏰ {} scheduled for {} (in {}) — cancel with: shutpc abort",
                s.action,
                format_clock(target, offset, now_epoch, offset),
                format_duration(in_sec)
            ));
            lines.push(format!(
                "   Source: {} · Watch live: shutpc timer --countdown",
                s.source
            ));
        } else {
            lines.push(format!("⏰ {}", s.raw));
        }
    } else if available {
        lines.push("No shutdown/reboot is currently scheduled.".into());
    } else {
        lines.push("Could not query the scheduled shutdown on this machine (no working `shutdown --show` / logind found).".into());
        lines.push("Try: shutdown --show".into());
    }
    for t in &timers {
        lines.push(format!("⏰ Delayed sleep/hibernate timer: {t}"));
    }

    StatusInfo {
        platform: "linux".into(),
        scheduled,
        timers,
        lines,
        available,
    }
}

pub fn get_status(platform: &str, now_epoch: i64, offset: i64) -> StatusInfo {
    match platform {
        "linux" => linux_status(now_epoch, offset),
        "darwin" => {
            let r = capture(&["pmset", "-g", "sched"]);
            let output = r.as_ref().map(|c| format!("{}{}", c.stdout, c.stderr)).unwrap_or_default();
            let output = output.trim();
            let (lines, available) = if output.is_empty() {
                (vec!["No pmset-scheduled wake/sleep events reported.".to_string()], false)
            } else {
                (output.lines().map(|l| l.to_string()).collect(), r.as_ref().map(|c| c.success).unwrap_or(false))
            };
            StatusInfo {
                platform: platform.into(),
                scheduled: None,
                timers: vec![],
                lines,
                available,
            }
        }
        "win32" => {
            let note = "Windows cannot query a pending `shutdown /t` countdown from the command line. Scheduled shutpc jobs: schtasks /query /fo LIST | findstr ShutPC. Cancel any time with `shutpc abort`.".to_string();
            StatusInfo {
                platform: platform.into(),
                scheduled: None,
                timers: vec![],
                lines: vec![note],
                available: true,
            }
        }
        other => StatusInfo {
            platform: other.into(),
            scheduled: None,
            timers: vec![],
            lines: vec![format!("status is not supported on platform \"{other}\".")],
            available: false,
        },
    }
}

pub fn get_status_now() -> StatusInfo {
    let now = crate::times::local_now();
    get_status(current_platform(), now.epoch, now.offset)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_property() {
        assert_eq!(
            parse_scheduled_property("(st) \"poweroff\" 1797368907043608"),
            Some(("poweroff".to_string(), 1797368907043608))
        );
        assert_eq!(parse_scheduled_property("(st) \"\" 0"), Some((String::new(), 0)));
        assert_eq!(parse_scheduled_property("garbage"), None);
        assert_eq!(parse_scheduled_property(""), None);
    }

    #[test]
    fn kind_mapping() {
        assert_eq!(kind_to_action("poweroff"), "shutdown");
        assert_eq!(kind_to_action("reboot"), "reboot");
        assert_eq!(kind_to_action("halt"), "halt");
    }
}
