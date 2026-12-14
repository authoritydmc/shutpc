"""`shutpc doctor` diagnostics — mirrors lib/doctor.js."""
from __future__ import annotations

import os
import platform as platform_module
import shutil
import sys

from . import __version__
from .capability import probe_session_capabilities

TOOLS_BY_PLATFORM = {
    "linux": [
        ("shutdown", "schedule power-off / reboot (shutdown -h/-r/+mins, -c to cancel)"),
        ("systemctl", "suspend / hibernate / hybrid-sleep"),
        ("systemd-run", "delayed suspend/hibernate timers"),
        ("loginctl", "lock-session / logoff / Can* capability probe"),
        ("systemd-inhibit", "caffeine mode (idle inhibitor)"),
        ("sudo", "run privileged shutdown commands"),
    ],
    "darwin": [
        ("shutdown", "schedule power-off / reboot / sleep"),
        ("pmset", "sleep now / scheduled events"),
        ("osascript", "log out"),
        ("open", "lock via ScreenSaverEngine"),
        ("killall", "cancel a scheduled shutdown"),
        ("caffeinate", "caffeine mode (keep awake)"),
        ("sudo", "run privileged shutdown commands"),
    ],
    "win32": [
        ("shutdown", "power-off / reboot / abort (/s /r /a /t)"),
        ("rundll32.exe", "sleep (SetSuspendState) / lock (LockWorkStation)"),
        ("schtasks", "schedule delayed sleep / hibernate / logoff / lock"),
        ("powershell.exe", "caffeine mode (SetThreadExecutionState)"),
    ],
}


def diagnose(platform_name: str | None = None) -> dict:
    platform_name = platform_name or sys.platform
    tools = []
    for name, purpose in TOOLS_BY_PLATFORM.get(platform_name, []):
        path = shutil.which(name)
        tools.append({"name": name, "purpose": purpose, "found": path is not None, "path": path})
    is_root = (os.getuid() == 0) if hasattr(os, "getuid") else None
    return {
        "tool": "shutpc",
        "version": __version__,
        "platform": platform_name,
        "arch": platform_module.machine(),
        "os_release": platform_module.release(),
        "python": platform_module.python_version(),
        "is_root": is_root,
        "sudo": shutil.which("sudo") if platform_name != "win32" else None,
        "supported": platform_name in TOOLS_BY_PLATFORM,
        "capabilities": probe_session_capabilities(platform=platform_name),
        "tools": tools,
        "ok": platform_name in TOOLS_BY_PLATFORM and all(t["found"] for t in tools),
    }
