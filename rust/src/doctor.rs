//! `shutpc doctor` — mirrors lib/doctor.js.

use crate::capability::probe_session_capabilities;
use crate::platforms::current_platform;
use crate::VERSION;

pub struct Tool {
    pub name: &'static str,
    pub purpose: &'static str,
    pub path: Option<String>,
}

pub struct Report {
    pub platform: String,
    pub supported: bool,
    pub is_root: Option<bool>,
    pub capabilities: Option<Vec<(String, String)>>,
    pub tools: Vec<Tool>,
    pub ok: bool,
}

fn tools_for(platform: &str) -> Vec<(&'static str, &'static str)> {
    match platform {
        "linux" => vec![
            (
                "shutdown",
                "schedule power-off / reboot (shutdown -h/-r/+mins, -c to cancel)",
            ),
            ("systemctl", "suspend / hibernate / hybrid-sleep"),
            ("systemd-run", "delayed suspend/hibernate timers"),
            ("loginctl", "lock-session / logoff / Can* capability probe"),
            ("systemd-inhibit", "caffeine mode (idle inhibitor)"),
            ("sudo", "run privileged shutdown commands"),
        ],
        "darwin" => vec![
            ("shutdown", "schedule power-off / reboot / sleep"),
            ("pmset", "sleep now / scheduled events"),
            ("osascript", "log out"),
            ("open", "lock via ScreenSaverEngine"),
            ("killall", "cancel a scheduled shutdown"),
            ("caffeinate", "caffeine mode (keep awake)"),
            ("sudo", "run privileged shutdown commands"),
        ],
        "win32" => vec![
            ("shutdown", "power-off / reboot / abort (/s /r /a /t)"),
            (
                "rundll32.exe",
                "sleep (SetSuspendState) / lock (LockWorkStation)",
            ),
            (
                "schtasks",
                "schedule delayed sleep / hibernate / logoff / lock",
            ),
            ("powershell.exe", "caffeine mode (SetThreadExecutionState)"),
        ],
        _ => vec![],
    }
}

pub fn find_in_path(name: &str) -> Option<String> {
    let path_var = std::env::var("PATH").ok()?;
    let exts: Vec<String> = if cfg!(windows) {
        let pathext = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
        let mut v = vec![String::new()];
        for e in pathext.split(';') {
            if !e.is_empty() {
                v.push(e.to_ascii_lowercase());
            }
        }
        if !name.to_ascii_lowercase().ends_with(".exe") {
            v.push(".exe".into());
        }
        v
    } else {
        vec![String::new()]
    };
    for dir in std::env::split_paths(&path_var) {
        for ext in &exts {
            let candidate = dir.join(format!("{name}{ext}"));
            if candidate.is_file() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Ok(meta) = candidate.metadata() {
                        if meta.permissions().mode() & 0o111 == 0 {
                            continue;
                        }
                    }
                }
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    None
}

pub fn diagnose() -> Report {
    let platform = current_platform().to_string();
    let tools: Vec<Tool> = tools_for(&platform)
        .into_iter()
        .map(|(name, purpose)| Tool {
            name,
            purpose,
            path: find_in_path(name),
        })
        .collect();
    let supported = matches!(platform.as_str(), "linux" | "darwin" | "win32");
    let ok = supported && tools.iter().all(|t| t.path.is_some());
    let capabilities = probe_session_capabilities(&platform);
    Report {
        platform,
        supported,
        is_root: if cfg!(windows) {
            None
        } else {
            Some(crate::platforms::current_is_root())
        },
        capabilities,
        tools,
        ok,
    }
}

pub fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

pub fn report_to_json(report: &Report) -> String {
    let esc = json_escape;
    let caps = match &report.capabilities {
        None => "null".to_string(),
        Some(caps) => format!(
            "{{{}}}",
            caps.iter()
                .map(|(k, v)| format!("\"{}\":\"{}\"", esc(k), esc(v)))
                .collect::<Vec<_>>()
                .join(",")
        ),
    };
    let tools = report
        .tools
        .iter()
        .map(|t| {
            format!(
                "{{\"name\":\"{}\",\"purpose\":\"{}\",\"found\":{},\"path\":{}}}",
                esc(t.name),
                esc(t.purpose),
                t.path.is_some(),
                match &t.path {
                    Some(p) => format!("\"{}\"", esc(p)),
                    None => "null".into(),
                }
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    let rust_version = format!("\"{}\"", esc(std::env!("CARGO_PKG_RUST_VERSION")));
    format!(
        "{{\"tool\":\"shutpc\",\"version\":\"{}\",\"platform\":\"{}\",\"arch\":\"{}\",\"rustc\":{},\"isRoot\":{},\"supported\":{},\"capabilities\":{},\"tools\":[{}],\"ok\":{}}}",
        VERSION,
        esc(&report.platform),
        esc(std::env::consts::ARCH),
        rust_version,
        match report.is_root {
            Some(true) => "true",
            Some(false) => "false",
            None => "null",
        },
        report.supported,
        caps,
        tools,
        report.ok
    )
}
