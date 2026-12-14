"""Time parsing/formatting — mirrors lib/parseTime.js in the Node build."""
from __future__ import annotations

import re
from datetime import datetime, timedelta

UNIT_SECONDS = {
    "ms": 0.001,
    "s": 1, "sec": 1, "secs": 1, "second": 1, "seconds": 1,
    "m": 60, "min": 60, "mins": 60, "minute": 60, "minutes": 60,
    "h": 3600, "hr": 3600, "hrs": 3600, "hour": 3600, "hours": 3600,
    "d": 86400, "day": 86400, "days": 86400,
    "w": 604800, "week": 604800, "weeks": 604800,
}


def parse_duration(value, default_unit: str = "s") -> int:
    """Parse '90m' / '1.5h' / '1h 30m' / '3400s' / 'PT1H30M' / '1:30' to seconds.

    Numbers and bare numeric strings use `default_unit` (minutes for --in,
    seconds for --delay — caller chooses).
    """
    if default_unit not in UNIT_SECONDS:
        raise ValueError(f'Unknown default time unit "{default_unit}" (use s, m, h or d)')
    if isinstance(value, (int, float)):
        if value < 0:
            raise ValueError(f"Duration must be a non-negative number, got {value}")
        return round(value * UNIT_SECONDS[default_unit])
    if not isinstance(value, str) or not value.strip():
        raise TypeError('Duration must be a non-empty string like "90m", "1.5h" or "5400s"')

    s = value.strip().lower()

    iso = re.fullmatch(r"p(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?", s)
    if s.startswith("p") and iso and any(iso.groups()):
        d, h, m, sec = (float(g) if g else 0.0 for g in iso.groups())
        return round(d * 86400 + h * 3600 + m * 60 + sec)

    clock = re.fullmatch(r"(\d+):([0-5]?\d)(?::([0-5]?\d))?", s)
    if clock:
        return int(clock[1]) * 3600 + int(clock[2]) * 60 + int(clock[3] or 0)

    if re.fullmatch(r"\d+(?:\.\d+)?", s):
        return round(float(s) * UNIT_SECONDS[default_unit])

    total = 0.0
    found = False
    last = 0
    for match in re.finditer(r"(\d+(?:\.\d+)?)\s*([a-z]+)?", s):
        gap = s[last:match.start()]
        if not re.fullmatch(r"[\s,]*", gap):
            raise ValueError(f'Could not parse duration "{value}" (try "90m", "1.5h" or "5400s")')
        unit = match[2]
        if not unit:
            multiplier = UNIT_SECONDS[default_unit]
        elif unit in UNIT_SECONDS:
            multiplier = UNIT_SECONDS[unit]
        else:
            raise ValueError(f'Unknown time unit "{unit}" in "{value}" (use s, m, h, d or w)')
        total += float(match[1]) * multiplier
        found = True
        last = match.end()
    if not found or s[last:].strip():
        raise ValueError(f'Could not parse duration "{value}" (try "90m", "1.5h" or "5400s")')
    return round(total)


def _clock_on(base: datetime, s: str) -> datetime:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", s)
    if not m:
        raise ValueError(f'Invalid time of day "{s}" (use HH:MM, 00:00-23:59)')
    hour, minute, second = int(m[1]), int(m[2]), int(m[3] or 0)
    if hour > 23 or minute > 59 or second > 59:
        raise ValueError(f'Invalid time of day "{s}" (use HH:MM, 00:00-23:59)')
    return base.replace(hour=hour, minute=minute, second=second, microsecond=0)


def parse_at(value, now: datetime | None = None) -> datetime:
    """Parse --at: 'HH:MM' (rolls to tomorrow), 'tomorrow [HH:MM]', 'now', ISO."""
    now = now or datetime.now()
    if isinstance(value, datetime):
        return value
    if not isinstance(value, str) or not value.strip():
        raise TypeError('--at needs a value like "23:30", "tomorrow 07:00" or an ISO datetime')
    s = value.strip().lower()
    if s == "now":
        return now
    tomorrow = re.fullmatch(r"tomorrow(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?", s)
    if tomorrow:
        base = now + timedelta(days=1)
        if not tomorrow[1]:
            return base.replace(hour=0, minute=0, second=0, microsecond=0)
        return _clock_on(base, tomorrow[1])
    if re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", s):
        target = _clock_on(now, s)
        if target <= now:
            target += timedelta(days=1)
        return target
    try:
        parsed = datetime.fromisoformat(s.replace("z", "+00:00"))
    except ValueError:
        raise ValueError(f'Could not parse --at value "{value}" (try "23:30" or "2026-12-25T07:00")') from None
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone().replace(tzinfo=None)
    if parsed <= now:
        raise ValueError(f'--at value "{value}" is in the past')
    return parsed


def seconds_until(target: datetime, now: datetime | None = None) -> int:
    now = now or datetime.now()
    return max(0, round((target - now).total_seconds()))


def format_duration(total_seconds) -> str:
    rest = max(0, round(total_seconds))
    if rest == 0:
        return "now"
    parts = []
    for unit, size in (("d", 86400), ("h", 3600), ("m", 60), ("s", 1)):
        value, rest = divmod(rest, size)
        if value:
            parts.append(f"{value}{unit}")
    return " ".join(parts)


def format_clock(date: datetime, now: datetime | None = None) -> str:
    now = now or datetime.now()
    time = f"{date.hour:02d}:{date.minute:02d}"
    if date.date() == now.date():
        return time
    return f"{date.year:04d}-{date.month:02d}-{date.day:02d} {time}"
