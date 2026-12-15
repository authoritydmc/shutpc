//! Periodic update check — mirrors lib/update-check.js in the Node build.
//!
//! Every CHECK_EVERY_RUNS runs (throttled to 12h) the cached latest version
//! is refreshed from crates.io (via `curl`, since std has no HTTP client);
//! when a newer version is known the caller prints a one-line notice to
//! stderr. Best-effort only: every failure is silent. Opt out with
//! --no-update-check or SHUTPC_NO_UPDATE_CHECK=1.

use crate::times::system_epoch;
use std::path::PathBuf;
use std::process::Command;

pub const CHECK_EVERY_RUNS: u64 = 10;
pub const CHECK_MIN_INTERVAL_SEC: i64 = 12 * 3600;
const API_URL: &str = "https://crates.io/api/v1/crates/shutpc";
const UPDATE_HINT: &str = "cargo install shutpc --force";

pub fn parse_version(v: &str) -> Vec<i64> {
    v.split('.')
        .map(|part| {
            let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
            digits.parse::<i64>().unwrap_or(0)
        })
        .collect()
}

pub fn version_is_newer(latest: &str, current: &str) -> bool {
    let a = parse_version(latest);
    let b = parse_version(current);
    let len = a.len().max(b.len());
    for i in 0..len {
        let av = a.get(i).copied().unwrap_or(0);
        let bv = b.get(i).copied().unwrap_or(0);
        if av != bv {
            return av > bv;
        }
    }
    false
}

#[derive(Clone, Debug)]
pub struct State {
    pub runs: u64,
    pub last_check: i64,
    pub latest: Option<String>,
}

impl Default for State {
    fn default() -> Self {
        State {
            runs: 0,
            last_check: 0,
            latest: None,
        }
    }
}

pub fn state_path() -> PathBuf {
    let base = std::env::var("XDG_CACHE_HOME")
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var("HOME").ok().map(|h| PathBuf::from(h).join(".cache")))
        .unwrap_or_else(|| PathBuf::from(".cache"));
    base.join("shutpc").join("update-check.json")
}

fn extract_u64(text: &str, key: &str) -> Option<u64> {
    let at = text.find(key)?;
    let rest = text[at + key.len()..].trim_start_matches(|c: char| c == ' ' || c == ':');
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

fn extract_latest(text: &str) -> Option<String> {
    let at = text.find("\"latest\"")?;
    let rest = &text[at + "\"latest\"".len()..];
    let q1 = rest.find('"')?;
    if rest[..q1].contains("null") {
        return None;
    }
    let q2 = rest[q1 + 1..].find('"')? + q1 + 1;
    Some(rest[q1 + 1..q2].to_string())
}

pub fn load_state(file: &std::path::Path) -> State {
    let text = match std::fs::read_to_string(file) {
        Ok(t) => t,
        Err(_) => return State::default(),
    };
    State {
        runs: extract_u64(&text, "\"runs\"").unwrap_or(0),
        last_check: extract_u64(&text, "\"lastCheck\"").unwrap_or(0) as i64,
        latest: extract_latest(&text),
    }
}

pub fn save_state(file: &std::path::Path, state: &State) {
    if let Some(parent) = file.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let latest = match &state.latest {
        Some(v) => format!("\"{v}\""),
        None => "null".into(),
    };
    let body = format!(
        "{{\"runs\":{},\"lastCheck\":{},\"latest\":{}}}\n",
        state.runs, state.last_check, latest
    );
    let _ = std::fs::write(file, body);
}

pub fn should_check(state: &State, now_sec: i64) -> bool {
    state.runs >= CHECK_EVERY_RUNS
        && state.runs % CHECK_EVERY_RUNS == 0
        && now_sec - state.last_check >= CHECK_MIN_INTERVAL_SEC
}

/// Extract `"max_stable_version":"x.y.z"` from a crates.io API response.
/// (The API also has other version-ish keys; the max-stable one is what
/// `cargo install shutpc` would fetch by default.)
pub fn parse_latest_version(text: &str) -> Option<String> {
    let key = "\"max_stable_version\"";
    let at = text.find(key)?;
    let rest = &text[at + key.len()..];
    let q1 = rest.find('"')?;
    let q2 = rest[q1 + 1..].find('"')? + q1 + 1;
    Some(rest[q1 + 1..q2].to_string())
}

fn fetch_latest_version() -> Option<String> {
    let out = Command::new("curl")
        .args(["-fsS", "--max-time", "3", API_URL])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    parse_latest_version(&String::from_utf8_lossy(&out.stdout))
}

pub fn env_disabled() -> bool {
    match std::env::var("SHUTPC_NO_UPDATE_CHECK") {
        Ok(v) => matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"),
        Err(_) => false,
    }
}

/// Count this run; return a notice line if a newer version is known.
pub fn check_for_update(current_version: &str) -> Option<String> {
    if env_disabled() || current_version.is_empty() {
        return None;
    }
    let file = state_path();
    let mut state = load_state(&file);
    state.runs += 1;
    let now = system_epoch();

    let make_notice = |s: &State| -> Option<String> {
        match &s.latest {
            Some(latest) if version_is_newer(latest, current_version) => Some(format!(
                "💡 shutpc {latest} is available — update with: {UPDATE_HINT} (or set SHUTPC_NO_UPDATE_CHECK=1 to silence)"
            )),
            _ => None,
        }
    };

    let mut notice = make_notice(&state);
    if should_check(&state, now) {
        if let Some(v) = fetch_latest_version() {
            state.latest = Some(v);
            state.last_check = now;
            notice = make_notice(&state);
        }
    }
    save_state(&file, &state);
    notice
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare() {
        assert!(version_is_newer("0.3.5", "0.3.4"));
        assert!(version_is_newer("1.0.0", "0.9.9"));
        assert!(!version_is_newer("0.3.4", "0.3.4"));
        assert!(!version_is_newer("0.3.3", "0.3.4"));
    }

    #[test]
    fn parse_crates_api_latest() {
        let body = r#"{"crate":{"max_stable_version":"0.3.5","max_version":"0.3.5"},"versions":[]}"#;
        assert_eq!(parse_latest_version(body).as_deref(), Some("0.3.5"));
        assert_eq!(parse_latest_version("{}"), None);
    }

    #[test]
    fn should_check_every_tenth_after_interval() {
        let s = State {
            runs: 10,
            last_check: 0,
            latest: None,
        };
        assert!(should_check(&s, 1_700_000_000));
        let s9 = State {
            runs: 9,
            last_check: 0,
            latest: None,
        };
        assert!(!should_check(&s9, 1_700_000_000));
        let recent = State {
            runs: 20,
            last_check: 1_700_000_000,
            latest: None,
        };
        assert!(!should_check(&recent, 1_700_000_000 + 3600));
    }

    #[test]
    fn state_roundtrip_parse() {
        let text = "{\"runs\":42,\"lastCheck\":1700000000,\"latest\":\"0.3.5\"}\n";
        assert_eq!(extract_u64(text, "\"runs\""), Some(42));
        assert_eq!(extract_latest(text).as_deref(), Some("0.3.5"));
        assert_eq!(extract_latest("{\"runs\":1,\"lastCheck\":0,\"latest\":null}"), None);
    }
}
