"""Status probe — mirrors lib/status.js in the Node build.

Linux `shutdown +N` goes to logind's ScheduledShutdown property —
`systemctl list-jobs` never shows it (the 0.3.3 status bug: "No jobs
running" while a shutdown was pending). This probes `shutdown --show`
(systemd >= 250) with a `busctl` fallback and also lists transient
systemd-run timers.
"""
from __future__ import annotations

import re
import subprocess
import sys
import time
from datetime import datetime, timezone

from .times import format_duration, format_clock

_KIND_TO_ACTION = {
    "poweroff": "shutdown",
    "exit": "shutdown",
    "halt": "halt",
    "reboot": "reboot",
    "kexec": "reboot",
}

_PROP_RE = re.compile(r'\(\s*st\s*\)\s+"([^"]*)"\s+(\d+)')
_RUN_TIMER_RE = re.compile(r"(^|\s)run-\S+\.timer(\s|$)")


def parse_scheduled_property(text):
    """Parse busctl ScheduledShutdown output -> {"kind", "epochUsec"} or None."""
    if not text:
        return None
    m = _PROP_RE.search(str(text))
    if not m:
        return None
    return {"kind": m.group(1), "epochUsec": int(m.group(2))}


def _default_runner(argv):
    try:
        return subprocess.run(argv, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None


def has_active_timer(info) -> bool:
    return bool(info and info.get("scheduled"))


def _linux_status(run, now_epoch):
    timers = []
    r = run(["systemctl", "list-timers", "--all", "--no-pager", "--no-legend"])
    if r and r[0] == 0:
        # Delayed sleep/hibernate from `systemd-run --on-active=...` shows
        # up as a transient run-*.timer unit; system timers are not shutpc's.
        for line in r[1].splitlines():
            if _RUN_TIMER_RE.search(line):
                timers.append(line.strip())

    show = run(["shutdown", "--show"])
    show_text = f"{show[1]}\n{show[2]}".strip() if show else ""
    show_none = bool(re.search(r"no scheduled shutdown", show_text, re.IGNORECASE))
    show_scheduled = bool(re.search(r"scheduled for", show_text, re.IGNORECASE))

    prop_run = run(["busctl", "get-property", "org.freedesktop.login1",
                    "/org/freedesktop/login1", "org.freedesktop.login1.Manager",
                    "ScheduledShutdown"])
    prop = parse_scheduled_property(prop_run[1]) if prop_run else None

    scheduled = None
    available = False
    if prop:
        available = True
        if prop["kind"] and prop["epochUsec"] > 0:
            target_epoch = prop["epochUsec"] // 1_000_000
            scheduled = {
                "action": _KIND_TO_ACTION.get(prop["kind"], prop["kind"]),
                "kind": prop["kind"],
                "targetEpochSec": target_epoch,
                "target": datetime.fromtimestamp(target_epoch, tz=timezone.utc).isoformat(),
                "inSec": max(0, round(target_epoch - now_epoch)),
                "source": "logind (busctl)",
            }
    elif show and show[0] == 0 and show_scheduled:
        available = True
        first = next((ln for ln in show_text.splitlines() if re.search(r"scheduled for", ln, re.I)), show_text)
        pretty = re.split(r"\s+scheduled for\b", first, flags=re.I)[0].strip().lower()
        scheduled = {
            "action": "reboot" if pretty.startswith("reboot") else "halt" if pretty.startswith("halt") else "shutdown",
            "kind": "",
            "targetEpochSec": None,
            "target": None,
            "inSec": None,
            "source": "shutdown --show",
            "raw": first.strip(),
        }
    elif show_none:
        available = True

    now_dt = datetime.fromtimestamp(now_epoch)
    lines = []
    if scheduled and scheduled.get("target"):
        target_dt = datetime.fromtimestamp(scheduled["targetEpochSec"])
        lines.append(
            f"⏰ {scheduled['action']} scheduled for {format_clock(target_dt, now_dt)}"
            f" (in {format_duration(scheduled['inSec'])}) — cancel with: shutpc abort"
        )
        lines.append(f"   Source: {scheduled['source']} · Watch live: shutpc timer --countdown")
    elif scheduled:
        lines.append(f"⏰ {scheduled.get('raw') or scheduled['action'] + ' is scheduled'}")
    elif available:
        lines.append("No shutdown/reboot is currently scheduled.")
    else:
        lines.append("Could not query the scheduled shutdown on this machine (no working `shutdown --show` / logind found).")
        lines.append("Try: shutdown --show")
    for t in timers:
        lines.append(f"⏰ Delayed sleep/hibernate timer: {t}")

    return {"platform": "linux", "scheduled": scheduled, "timers": timers,
            "lines": lines, "available": available, "output": "\n".join(lines)}


def get_status(platform=None, now_epoch=None, runner=None):
    """Report what (if anything) is scheduled. See module docstring."""
    platform = platform or sys.platform
    now_epoch = time.time() if now_epoch is None else now_epoch
    run_cmd = runner or _default_runner

    def run(argv):
        try:
            r = run_cmd(argv)
        except Exception:
            return None
        if r is None:
            return None
        return (getattr(r, "returncode", 1), getattr(r, "stdout", "") or "",
                getattr(r, "stderr", "") or "")

    if platform == "linux":
        return _linux_status(run, now_epoch)
    if platform == "darwin":
        r = run(["pmset", "-g", "sched"])
        output = f"{r[1]}{r[2]}".strip() if r else ""
        lines = output.splitlines() if output else ["No pmset-scheduled wake/sleep events reported."]
        return {"platform": platform, "scheduled": None, "timers": [], "lines": lines,
                "available": bool(r and r[0] == 0), "output": output,
                "note": "A `shutdown +N` countdown is not listed here; cancel it with `shutpc abort`."}
    if platform == "win32":
        note = ("Windows cannot query a pending `shutdown /t` countdown from the command line. "
                "Scheduled shutpc jobs: schtasks /query /fo LIST | findstr ShutPC. "
                "Cancel any time with `shutpc abort`.")
        return {"platform": platform, "scheduled": None, "timers": [], "lines": [note],
                "available": True, "output": note, "note": note}
    return {"platform": platform, "scheduled": None, "timers": [],
            "lines": [f'status is not supported on platform "{platform}".'],
            "available": False, "output": ""}
