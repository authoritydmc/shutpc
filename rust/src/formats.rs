//! Countdown formats — mirrors lib/format.js.

use crate::times::{components_from_epoch, format_clock, format_duration};

pub const PRESETS: &[&str] = &["human", "clock", "seconds", "iso8601", "target", "verbose"];
const TOKENS: &[char] = &['d', 'H', 'M', 'S', 'h', 'm', 's', 'T', 't', 'D', '%'];

pub fn resolve_format(fmt: Option<&str>) -> Result<String, String> {
    let raw = match fmt {
        None => return Ok("human".into()),
        Some(f) if f.trim().is_empty() => return Ok("human".into()),
        Some(f) => f.trim(),
    };
    let lower = raw.to_ascii_lowercase();
    if PRESETS.contains(&lower.as_str()) {
        return Ok(lower);
    }
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '%' {
            let token = chars.get(i + 1).copied();
            match token {
                Some(t) if TOKENS.contains(&t) => i += 2,
                _ => {
                    return Err(format!(
                        "Unknown format token \"%{}\" in \"{}\". Tokens: {}. Presets: {}",
                        token.unwrap_or_default(),
                        raw,
                        TOKENS
                            .iter()
                            .map(|t| format!("%{t}"))
                            .collect::<Vec<_>>()
                            .join(" "),
                        PRESETS.join(", ")
                    ))
                }
            }
        } else {
            i += 1;
        }
    }
    Ok(raw.to_string())
}

fn verbose(total: i64) -> String {
    let mut rest = total.max(0);
    if rest == 0 {
        return "now".into();
    }
    let mut parts = Vec::new();
    for (size, one, many) in [
        (86_400, "day", "days"),
        (3600, "hour", "hours"),
        (60, "minute", "minutes"),
        (1, "second", "seconds"),
    ] {
        let v = rest / size;
        if v > 0 {
            parts.push(format!("{} {}", v, if v == 1 { one } else { many }));
            rest -= v * size;
        }
    }
    parts.join(" ")
}

fn iso8601(total: i64) -> String {
    let mut rest = total.max(0);
    if rest == 0 {
        return "PT0S".into();
    }
    let days = rest / 86_400;
    rest %= 86_400;
    let hours = rest / 3600;
    rest %= 3600;
    let minutes = rest / 60;
    let seconds = rest % 60;
    let mut out = String::from("P");
    if days > 0 {
        out += &format!("{days}D");
    }
    out.push('T');
    if hours > 0 {
        out += &format!("{hours}H");
    }
    if minutes > 0 {
        out += &format!("{minutes}M");
    }
    if seconds > 0 || (hours == 0 && minutes == 0) {
        out += &format!("{seconds}S");
    }
    out
}

pub fn format_countdown(
    total_seconds: i64,
    target_epoch: i64,
    offset: i64,
    fmt: &str,
    now_epoch: i64,
) -> String {
    let resolved = match resolve_format(Some(fmt)) {
        Ok(r) => r,
        Err(_) => fmt.to_string(),
    };
    let total = total_seconds.max(0);
    match resolved.as_str() {
        "human" => return format_duration(total),
        "clock" => {
            return format!(
                "{:02}:{:02}:{:02}",
                total / 3600,
                (total % 3600) / 60,
                total % 60
            )
        }
        "seconds" => return total.to_string(),
        "iso8601" => return iso8601(total),
        "verbose" => return verbose(total),
        "target" => return format_clock(target_epoch, offset, now_epoch, offset),
        _ => {}
    }
    let (_, _, _, th, tm, ts) = components_from_epoch(target_epoch, offset);
    let (ty, tmo, td, _, _, _) = components_from_epoch(target_epoch, offset);
    let days = total / 86_400;
    let rem = total % 86_400;
    let hours = rem / 3600;
    let minutes = (rem % 3600) / 60;
    let seconds = rem % 60;
    let mut out = String::new();
    let mut chars = resolved.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '%' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('d') => out.push_str(&days.to_string()),
            Some('H') => out.push_str(&format!("{hours:02}")),
            Some('M') => out.push_str(&format!("{minutes:02}")),
            Some('S') => out.push_str(&format!("{seconds:02}")),
            Some('h') => out.push_str(&(total / 3600).to_string()),
            Some('m') => out.push_str(&(total / 60).to_string()),
            Some('s') => out.push_str(&total.to_string()),
            Some('T') => out.push_str(&format!("{th:02}:{tm:02}:{ts:02}")),
            Some('t') => out.push_str(&format!("{th:02}:{tm:02}")),
            Some('D') => out.push_str(&format!("{ty:04}-{tmo:02}-{td:02}")),
            Some('%') => out.push('%'),
            Some(other) => {
                out.push('%');
                out.push(other);
            }
            None => out.push('%'),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::times::days_from_civil;

    fn target() -> i64 {
        days_from_civil(2026, 12, 14) * 86_400 + 3 * 3600 + 57 * 60 + 9
    }

    #[test]
    fn presets_and_templates() {
        let t = target();
        assert_eq!(format_countdown(5400, t, 0, "human", t), "1h 30m");
        assert_eq!(format_countdown(5400, t, 0, "clock", t), "01:30:00");
        assert_eq!(format_countdown(5400, t, 0, "iso8601", t), "PT1H30M");
        assert_eq!(
            format_countdown(5400, t, 0, "verbose", t),
            "1 hour 30 minutes"
        );
        assert_eq!(
            format_countdown(5400, t, 0, "T-minus %h:%M:%S fires %t", t),
            "T-minus 1:30:00 fires 03:57"
        );
        assert!(resolve_format(Some("%Q")).is_err());
    }
}
