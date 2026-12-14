"""logind capability probing — mirrors lib/capability.js."""
from __future__ import annotations

import os
import subprocess
import sys

PROP_BY_ACTION = {
    "shutdown": "CanPowerOff", "halt": "CanPowerOff", "reboot": "CanReboot",
    "suspend": "CanSuspend", "hibernate": "CanHibernate", "hybrid-sleep": "CanHybridSleep",
}
ALL_PROPS = ["CanPowerOff", "CanReboot", "CanSuspend", "CanHibernate", "CanHybridSleep"]


def parse_session_props(stdout: str) -> dict:
    props = {}
    for line in str(stdout or "").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip():
            props[key.strip()] = value.strip()
    return props


def _run_loginctl(props, env, runner):
    session = env.get("XDG_SESSION_ID") or "self"
    args = ["show-session", session]
    for prop in props:
        args += ["-p", prop]
    result = runner(["loginctl", *args], capture_output=True, text=True, timeout=3, shell=False)
    if getattr(result, "returncode", 1) != 0:
        return None
    return parse_session_props(result.stdout)


def probe_capability(action, platform=None, env=None, runner=None) -> dict:
    platform = platform or sys.platform
    env = env or os.environ
    runner = runner or subprocess.run
    base = {"platform": platform, "action": action, "property": None}
    if platform == "win32":
        return {**base, "level": "none", "detail": "No elevation needed in a Windows session."}
    if platform == "darwin":
        return {**base, "level": "root-required", "detail": "macOS shutdown always requires root (sudo)."}
    if platform != "linux":
        return {**base, "level": "unknown", "detail": f'Unsupported platform "{platform}".'}
    prop = PROP_BY_ACTION.get(action)
    if not prop:
        return {**base, "level": "none", "detail": "This action needs no privilege beyond your own session."}
    try:
        props = _run_loginctl([prop], env, runner)
    except Exception:
        props = None
    level = props.get(prop, "unknown") if props else "unknown"
    details = {
        "yes": f"logind allows it without sudo ({prop}=yes).",
        "challenge": f"logind requires authentication ({prop}=challenge) — sudo or a polkit password prompt.",
        "na": f"logind denies it unprivileged ({prop}=na) — sudo required.",
        "unknown": "Could not probe logind (no session here?) — defaulting to sudo.",
    }
    return {**base, "property": prop, "level": level, "detail": details.get(level, details["unknown"])}


def probe_session_capabilities(platform=None, env=None, runner=None):
    platform = platform or sys.platform
    if platform != "linux":
        return None
    try:
        props = _run_loginctl(ALL_PROPS, env or os.environ, runner or subprocess.run)
    except Exception:
        props = None
    return {p: (props.get(p, "unknown") if props else "unknown") for p in ALL_PROPS}


def describe_privilege(plan, capability=None) -> str:
    if not plan or plan["platform"] == "win32":
        return "none (your Windows session)"
    if not plan["needs_sudo"]:
        return "none needed"
    if plan["used_sudo"]:
        if plan["platform"] == "darwin":
            return "sudo (required on macOS)"
        if capability and capability["level"] == "na":
            return "sudo (logind denies this unprivileged)"
        if capability and capability["level"] == "challenge":
            return "sudo (logind would ask for a password)"
        return "sudo"
    if capability and capability["level"] == "yes":
        return f"none — logind allows it ({capability['property']}=yes)"
    if capability and capability["level"] == "challenge":
        return "none — logind/polkit authentication"
    return "none (--no-sudo)"
