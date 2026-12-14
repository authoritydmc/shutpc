"""Countdown duration formats — mirrors lib/format.js in the Node build."""
from __future__ import annotations

import re
from datetime import datetime

from .times import format_duration, format_clock

PRESETS = ["human", "clock", "seconds", "iso8601", "target", "verbose"]
TEMPLATE_TOKENS = list("dHMShmsTtD%")


def _verbose(total: int) -> str:
    rest = max(0, round(total))
    if rest == 0:
        return "now"
    parts = []
    for size, one, many in ((86400, "day", "days"), (3600, "hour", "hours"),
                            (60, "minute", "minutes"), (1, "second", "seconds")):
        value, rest = divmod(rest, size)
        if value:
            parts.append(f"{value} {one if value == 1 else many}")
    return " ".join(parts)


def _iso8601(total: int) -> str:
    rest = max(0, round(total))
    if rest == 0:
        return "PT0S"
    days, rest = divmod(rest, 86400)
    hours, rest = divmod(rest, 3600)
    minutes, seconds = divmod(rest, 60)
    out = "P" + (f"{days}D" if days else "") + "T"
    if hours:
        out += f"{hours}H"
    if minutes:
        out += f"{minutes}M"
    if seconds or not (hours or minutes):
        out += f"{seconds}S"
    return out


def _clock_remaining(total: int) -> str:
    rest = max(0, round(total))
    hours, rest = divmod(rest, 3600)
    minutes, seconds = divmod(rest, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def resolve_format(fmt=None) -> str:
    if fmt is None or fmt == "":
        return "human"
    if not isinstance(fmt, str):
        raise TypeError("--format must be a string")
    value = fmt.strip()
    if value.lower() in PRESETS:
        return value.lower()
    i = 0
    while i < len(value):
        if value[i] == "%":
            token = value[i + 1] if i + 1 < len(value) else ""
            if token not in TEMPLATE_TOKENS:
                raise ValueError(
                    f'Unknown format token "%{token}" in "{fmt}". '
                    f"Tokens: {' '.join('%' + t for t in TEMPLATE_TOKENS)}. "
                    f"Presets: {', '.join(PRESETS)}"
                )
            i += 2
        else:
            i += 1
    return value


def format_countdown(total_seconds, target: datetime | None = None, fmt: str = "human", now=None) -> str:
    resolved = resolve_format(fmt)
    total = max(0, round(total_seconds))
    target = target or datetime.now()
    if resolved == "human":
        return format_duration(total)
    if resolved == "clock":
        return _clock_remaining(total)
    if resolved == "seconds":
        return str(total)
    if resolved == "iso8601":
        return _iso8601(total)
    if resolved == "verbose":
        return _verbose(total)
    if resolved == "target":
        return format_clock(target, now)
    days, rem = divmod(total, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, seconds = divmod(rem, 60)
    values = {
        "d": str(days), "H": f"{hours:02d}", "M": f"{minutes:02d}", "S": f"{seconds:02d}",
        "h": str(total // 3600), "m": str(total // 60), "s": str(total),
        "T": f"{target.hour:02d}:{target.minute:02d}:{target.second:02d}",
        "t": f"{target.hour:02d}:{target.minute:02d}",
        "D": f"{target.year:04d}-{target.month:02d}-{target.day:02d}",
        "%": "%",
    }
    return re.sub(r"%([dHMShmsTtD%])", lambda m: values[m[1]], resolved)
