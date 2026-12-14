//! logind capability probing — mirrors lib/capability.js.

use std::collections::HashMap;
use std::process::Command;

pub const PROP_BY_ACTION: &[(&str, &str)] = &[
    ("shutdown", "CanPowerOff"),
    ("halt", "CanPowerOff"),
    ("reboot", "CanReboot"),
    ("suspend", "CanSuspend"),
    ("hibernate", "CanHibernate"),
    ("hybrid-sleep", "CanHybridSleep"),
];

pub const ALL_PROPS: &[&str] = &[
    "CanPowerOff",
    "CanReboot",
    "CanSuspend",
    "CanHibernate",
    "CanHybridSleep",
];

#[derive(Clone, Debug)]
pub struct Capability {
    pub platform: String,
    pub action: String,
    pub property: Option<String>,
    pub level: String,
    pub detail: String,
}

pub fn parse_session_props(stdout: &str) -> HashMap<String, String> {
    let mut props = HashMap::new();
    for line in stdout.lines() {
        if let Some((k, v)) = line.split_once('=') {
            props.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    props
}

fn run_loginctl(props: &[&str]) -> Option<HashMap<String, String>> {
    let session = std::env::var("XDG_SESSION_ID").unwrap_or_else(|_| "self".to_string());
    let mut cmd = Command::new("loginctl");
    cmd.arg("show-session").arg(&session);
    for p in props {
        cmd.arg("-p").arg(p);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(parse_session_props(&String::from_utf8_lossy(&out.stdout)))
}

pub fn probe_capability(action: &str, platform: &str) -> Capability {
    let mk = |property: Option<String>, level: &str, detail: String| Capability {
        platform: platform.to_string(),
        action: action.to_string(),
        property,
        level: level.to_string(),
        detail,
    };
    if platform == "win32" {
        return mk(
            None,
            "none",
            "No elevation needed in a Windows session.".into(),
        );
    }
    if platform == "darwin" {
        return mk(
            None,
            "root-required",
            "macOS shutdown always requires root (sudo).".into(),
        );
    }
    if platform != "linux" {
        return mk(
            None,
            "unknown",
            format!("Unsupported platform \"{platform}\"."),
        );
    }
    let prop = PROP_BY_ACTION
        .iter()
        .find(|(a, _)| *a == action)
        .map(|(_, p)| *p);
    let prop = match prop {
        Some(p) => p.to_string(),
        None => {
            return mk(
                None,
                "none",
                "This action needs no privilege beyond your own session.".into(),
            )
        }
    };
    let level = run_loginctl(&[&prop])
        .and_then(|m| m.get(&prop).cloned())
        .unwrap_or_else(|| "unknown".to_string());
    let detail = match level.as_str() {
        "yes" => format!("logind allows it without sudo ({prop}=yes)."),
        "challenge" => format!(
            "logind requires authentication ({prop}=challenge) — sudo or a polkit password prompt."
        ),
        "na" => format!("logind denies it unprivileged ({prop}=na) — sudo required."),
        _ => "Could not probe logind (no session here?) — defaulting to sudo.".to_string(),
    };
    let level = if ["yes", "challenge", "na"].contains(&level.as_str()) {
        level
    } else {
        "unknown".to_string()
    };
    mk(Some(prop), &level, detail)
}

pub fn probe_session_capabilities(platform: &str) -> Option<Vec<(String, String)>> {
    if platform != "linux" {
        return None;
    }
    let props = run_loginctl(ALL_PROPS);
    Some(
        ALL_PROPS
            .iter()
            .map(|p| {
                (
                    p.to_string(),
                    props
                        .as_ref()
                        .and_then(|m| m.get(*p))
                        .cloned()
                        .unwrap_or_else(|| "unknown".to_string()),
                )
            })
            .collect(),
    )
}

pub fn describe_privilege(
    platform: &str,
    needs_sudo: bool,
    used_sudo: bool,
    cap: Option<&Capability>,
) -> String {
    if platform == "win32" {
        return "none (your Windows session)".into();
    }
    if !needs_sudo {
        return "none needed".into();
    }
    if used_sudo {
        if platform == "darwin" {
            return "sudo (required on macOS)".into();
        }
        return match cap.map(|c| c.level.as_str()) {
            Some("na") => "sudo (logind denies this unprivileged)".into(),
            Some("challenge") => "sudo (logind would ask for a password)".into(),
            _ => "sudo".into(),
        };
    }
    match cap {
        Some(c) if c.level == "yes" => format!(
            "none — logind allows it ({}=yes)",
            c.property.as_deref().unwrap_or("Can*")
        ),
        Some(c) if c.level == "challenge" => "none — logind/polkit authentication".into(),
        _ => "none (--no-sudo)".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_props() {
        let m = parse_session_props("CanPowerOff=yes\nCanReboot=challenge\n");
        assert_eq!(m.get("CanPowerOff").unwrap(), "yes");
        assert_eq!(m.get("CanReboot").unwrap(), "challenge");
    }

    #[test]
    fn privilege_labels() {
        let yes = Capability {
            platform: "linux".into(),
            action: "shutdown".into(),
            property: Some("CanPowerOff".into()),
            level: "yes".into(),
            detail: String::new(),
        };
        assert!(describe_privilege("linux", true, false, Some(&yes)).contains("logind allows"));
        assert!(describe_privilege("darwin", true, true, None).contains("macOS"));
        assert!(describe_privilege("win32", false, false, None).contains("Windows"));
    }
}
