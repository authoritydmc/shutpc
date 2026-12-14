//! Time parsing/formatting — mirrors lib/parseTime.js (std-only; local
//! time comes from the OS `date`/PowerShell probe in `local_now`).

use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Debug)]
pub struct LocalNow {
    pub epoch: i64,
    pub offset: i64,
}

impl LocalNow {
    pub fn components(&self) -> (i64, i64, i64, i64, i64, i64) {
        components_from_epoch(self.epoch, self.offset)
    }
}

pub fn days_from_civil(y_in: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y_in - 1 } else { y_in };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn civil_from_days(z_in: i64) -> (i64, i64, i64) {
    let z = z_in + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

pub fn components_from_epoch(epoch: i64, offset: i64) -> (i64, i64, i64, i64, i64, i64) {
    let local = epoch + offset;
    let days = local.div_euclid(86_400);
    let sod = local.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    (y, m, d, sod / 3600, (sod % 3600) / 60, sod % 60)
}

fn parse_offset(s: &str) -> Option<i64> {
    let s = s.replace(":", "");
    let (sign, rest) = if let Some(r) = s.strip_prefix('-') {
        (-1i64, r)
    } else if let Some(r) = s.strip_prefix('+') {
        (1i64, r)
    } else {
        (1i64, s.as_str())
    };
    if rest.len() != 4 || !rest.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let h: i64 = rest[..2].parse().ok()?;
    let m: i64 = rest[2..].parse().ok()?;
    Some(sign * (h * 3600 + m * 60))
}

pub fn system_epoch() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Current local time: epoch + UTC offset, probed from the OS so no
/// timezone database (or crate) is needed. Falls back to UTC.
pub fn local_now() -> LocalNow {
    let epoch = system_epoch();
    #[cfg(windows)]
    {
        let out = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-Command",
                "[DateTimeOffset]::Now.ToUnixTimeSeconds().ToString() + ':' + (Get-Date -Format 'zzz')",
            ])
            .output();
        if let Ok(out) = out {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut parts = text.trim().split(':');
            if let (Some(e), Some(off)) = (parts.next(), parts.next()) {
                let off_str = format!("{}:{}", off, parts.next().unwrap_or("00"));
                if let (Ok(e), Some(offset)) = (e.trim().parse::<i64>(), parse_offset(&off_str)) {
                    return LocalNow { epoch: e, offset };
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        let out = Command::new("date").arg("+%s:%z").output();
        if let Ok(out) = out {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut parts = text.trim().split(':');
            if let (Some(e), Some(off)) = (parts.next(), parts.next()) {
                if let (Ok(e), Some(offset)) = (e.trim().parse::<i64>(), parse_offset(off)) {
                    return LocalNow { epoch: e, offset };
                }
            }
        }
    }
    LocalNow { epoch, offset: 0 }
}

fn unit_seconds(unit: &str) -> Option<f64> {
    Some(match unit {
        "ms" => 0.001,
        "s" | "sec" | "secs" | "second" | "seconds" => 1.0,
        "m" | "min" | "mins" | "minute" | "minutes" => 60.0,
        "h" | "hr" | "hrs" | "hour" | "hours" => 3600.0,
        "d" | "day" | "days" => 86400.0,
        "w" | "week" | "weeks" => 604800.0,
        _ => return None,
    })
}

fn parse_iso_duration(s: &str) -> Option<i64> {
    if !s.starts_with('p') {
        return None;
    }
    let rest = &s[1..];
    let (date_part, time_part) = match rest.find('t') {
        Some(idx) => (&rest[..idx], Some(&rest[idx + 1..])),
        None => (rest, None),
    };
    let mut total = 0.0;
    let mut any = false;
    let mut scan = |part: &str, units: &[(&str, f64)]| -> Option<()> {
        let chars: Vec<char> = part.chars().collect();
        let mut i = 0;
        while i < chars.len() {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            if start == i {
                return None;
            }
            let num: f64 = chars[start..i].iter().collect::<String>().parse().ok()?;
            let ustart = i;
            while i < chars.len() && chars[i].is_ascii_alphabetic() {
                i += 1;
            }
            if ustart == i {
                return None;
            }
            let unit: String = chars[ustart..i].iter().collect();
            let mult = units.iter().find(|(u, _)| *u == unit).map(|(_, m)| *m)?;
            total += num * mult;
            any = true;
        }
        Some(())
    };
    scan(date_part, &[("d", 86400.0)])?;
    if let Some(tp) = time_part {
        scan(tp, &[("h", 3600.0), ("m", 60.0), ("s", 1.0)])?;
    }
    if any {
        Some(total.round() as i64)
    } else {
        None
    }
}

pub fn parse_duration(input: &str, default_unit_secs: f64) -> Result<i64, String> {
    let s = input.trim().to_ascii_lowercase();
    if s.is_empty() {
        return Err(
            "Duration must be a non-empty string like \"90m\", \"1.5h\" or \"5400s\"".into(),
        );
    }
    if let Some(v) = parse_iso_duration(&s) {
        return Ok(v);
    }
    if s.contains(':') {
        let parts: Vec<&str> = s.split(':').collect();
        if (parts.len() == 2 || parts.len() == 3)
            && parts
                .iter()
                .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
        {
            let h: i64 = parts[0].parse().unwrap_or(0);
            let m: i64 = parts[1].parse().unwrap_or(99);
            let sec: i64 = if parts.len() == 3 {
                parts[2].parse().unwrap_or(99)
            } else {
                0
            };
            if m <= 59 && sec <= 59 {
                return Ok(h * 3600 + m * 60 + sec);
            }
        }
    }
    if s.bytes().all(|b| b.is_ascii_digit() || b == b'.') && s.bytes().any(|b| b.is_ascii_digit()) {
        if let Ok(v) = s.parse::<f64>() {
            return Ok((v * default_unit_secs).round() as i64);
        }
    }
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0;
    let mut total = 0.0;
    let mut found = false;
    while i < chars.len() {
        while i < chars.len() && (chars[i] == ' ' || chars[i] == ',') {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        if !chars[i].is_ascii_digit() {
            return Err(format!(
                "Could not parse duration \"{input}\" (try \"90m\", \"1.5h\" or \"5400s\")"
            ));
        }
        let start = i;
        while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
            i += 1;
        }
        let num: f64 = chars[start..i]
            .iter()
            .collect::<String>()
            .parse()
            .map_err(|_| format!("Could not parse duration \"{input}\""))?;
        while i < chars.len() && chars[i] == ' ' {
            i += 1;
        }
        let ustart = i;
        while i < chars.len() && chars[i].is_ascii_alphabetic() {
            i += 1;
        }
        let unit: String = chars[ustart..i].iter().collect();
        let mult = if unit.is_empty() {
            default_unit_secs
        } else {
            unit_seconds(&unit).ok_or_else(|| {
                format!("Unknown time unit \"{unit}\" in \"{input}\" (use s, m, h, d or w)")
            })?
        };
        total += num * mult;
        found = true;
    }
    if !found {
        return Err(format!(
            "Could not parse duration \"{input}\" (try \"90m\", \"1.5h\" or \"5400s\")"
        ));
    }
    Ok(total.round() as i64)
}

fn clock_parts(s: &str) -> Option<(i64, i64, i64)> {
    let parts: Vec<&str> = s.split(':').collect();
    if parts.len() != 2 && parts.len() != 3 {
        return None;
    }
    let h: i64 = parts[0].parse().ok()?;
    let m: i64 = parts[1].parse().ok()?;
    let sec: i64 = if parts.len() == 3 {
        parts[2].parse().ok()?
    } else {
        0
    };
    if h > 23 || m > 59 || sec > 59 {
        return None;
    }
    Some((h, m, sec))
}

pub fn is_clock_time(s: &str) -> bool {
    clock_parts(s.trim()).is_some()
}

fn epoch_for(now: &LocalNow, days: i64, h: i64, m: i64, sec: i64) -> i64 {
    days * 86_400 + h * 3600 + m * 60 + sec - now.offset
}

pub fn parse_at(input: &str, now: &LocalNow) -> Result<i64, String> {
    let s = input.trim().to_ascii_lowercase();
    if s.is_empty() {
        return Err(
            "--at needs a value like \"23:30\", \"tomorrow 07:00\" or an ISO datetime".into(),
        );
    }
    if s == "now" {
        return Ok(now.epoch);
    }
    let (y, mo, d, _, _, _) = now.components();
    let today = days_from_civil(y, mo, d);
    if let Some(rest) = s.strip_prefix("tomorrow") {
        let rest = rest.trim();
        let (h, m, sec) = if rest.is_empty() {
            (0, 0, 0)
        } else {
            clock_parts(rest)
                .ok_or_else(|| format!("Invalid time of day \"{rest}\" (use HH:MM, 00:00-23:59)"))?
        };
        return Ok(epoch_for(now, today + 1, h, m, sec));
    }
    if let Some((h, m, sec)) = clock_parts(&s) {
        let mut epoch = epoch_for(now, today, h, m, sec);
        if epoch <= now.epoch {
            epoch += 86_400;
        }
        return Ok(epoch);
    }
    // ISO: YYYY-MM-DD[ T]HH:MM[:SS]
    let (date_part, time_part) = match s.find(['t', ' ']) {
        Some(idx) => (&s[..idx], Some(&s[idx + 1..])),
        None => (s.as_str(), None),
    };
    let dp: Vec<&str> = date_part.split('-').collect();
    if dp.len() == 3 {
        if let (Ok(yy), Ok(mm), Ok(dd)) = (
            dp[0].parse::<i64>(),
            dp[1].parse::<i64>(),
            dp[2].parse::<i64>(),
        ) {
            let (h, m, sec) = match time_part {
                Some(tp) if !tp.is_empty() => clock_parts(tp)
                    .ok_or_else(|| format!("Could not parse --at value \"{input}\""))?,
                _ => (0, 0, 0),
            };
            if !(1..=12).contains(&mm) || !(1..=31).contains(&dd) {
                return Err(format!("Could not parse --at value \"{input}\""));
            }
            let days = days_from_civil(yy, mm, dd);
            let epoch = epoch_for(now, days, h, m, sec);
            if epoch <= now.epoch {
                return Err(format!("--at value \"{input}\" is in the past"));
            }
            return Ok(epoch);
        }
    }
    Err(format!(
        "Could not parse --at value \"{input}\" (try \"23:30\" or \"2026-12-25T07:00\")"
    ))
}

pub fn seconds_until(target_epoch: i64, now_epoch: i64) -> i64 {
    (target_epoch - now_epoch).max(0)
}

pub fn format_duration(total_seconds: i64) -> String {
    let mut rest = total_seconds.max(0);
    if rest == 0 {
        return "now".into();
    }
    let mut parts = Vec::new();
    for (unit, size) in [("d", 86_400), ("h", 3600), ("m", 60), ("s", 1)] {
        let v = rest / size;
        if v > 0 {
            parts.push(format!("{v}{unit}"));
            rest -= v * size;
        }
    }
    parts.join(" ")
}

pub fn format_clock(epoch: i64, offset: i64, now_epoch: i64, now_offset: i64) -> String {
    let (y, m, d, h, mi, _) = components_from_epoch(epoch, offset);
    let (ny, nm, nd, _, _, _) = components_from_epoch(now_epoch, now_offset);
    if (y, m, d) == (ny, nm, nd) {
        format!("{h:02}:{mi:02}")
    } else {
        format!("{y:04}-{m:02}-{d:02} {h:02}:{mi:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil_roundtrip() {
        assert_eq!(
            civil_from_days(days_from_civil(2026, 12, 14)),
            (2026, 12, 14)
        );
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(components_from_epoch(0, 0), (1970, 1, 1, 0, 0, 0));
        assert_eq!(
            components_from_epoch(1_700_000_000, 0),
            (2023, 11, 14, 22, 13, 20)
        );
        assert_eq!(components_from_epoch(1_700_000_000, 19_800).3, 3); // +05:30 -> next day 03:43
    }

    #[test]
    fn durations() {
        for text in [
            "90m",
            "1.5h",
            "1h30m",
            "1h 30m",
            "1 hour 30 minutes",
            "5400s",
            "PT1H30M",
            "1:30",
        ] {
            assert_eq!(parse_duration(text, 1.0).unwrap(), 5400, "{text}");
        }
        assert_eq!(parse_duration("90", 60.0).unwrap(), 5400);
        assert_eq!(parse_duration("3400s", 1.0).unwrap(), 3400);
        assert!(parse_duration("soon", 1.0).is_err());
        assert!(parse_duration("5x", 1.0).is_err());
    }

    #[test]
    fn at_times() {
        // 2026-12-14 02:30:00 at UTC+05:30
        let epoch = days_from_civil(2026, 12, 14) * 86_400 + 2 * 3600 + 30 * 60 - 19_800;
        let now = LocalNow {
            epoch,
            offset: 19_800,
        };
        let target = parse_at("03:57", &now).unwrap();
        assert_eq!(seconds_until(target, epoch), 87 * 60);
        assert_eq!(components_from_epoch(target, 19_800).2, 14);
        assert_eq!(
            components_from_epoch(parse_at("01:00", &now).unwrap(), 19_800).2,
            15
        );
        assert!(parse_at("2020-01-01T00:00:00", &now).is_err());
    }
}
