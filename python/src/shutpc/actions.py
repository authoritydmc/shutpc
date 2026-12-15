"""Action names/aliases — mirrors lib/actions.js."""
from __future__ import annotations

ACTION_ALIASES = {
    "shutdown": "shutdown", "off": "shutdown", "poweroff": "shutdown",
    "power-off": "shutdown", "power_off": "shutdown",
    "reboot": "reboot", "restart": "reboot",
    "halt": "halt",
    "suspend": "suspend", "sleep": "suspend", "standby": "suspend",
    "hibernate": "hibernate",
    "hybrid-sleep": "hybrid-sleep", "hybrid_sleep": "hybrid-sleep", "hybridsleep": "hybrid-sleep",
    "logoff": "logoff", "logout": "logoff", "log-out": "logoff",
    "signout": "logoff", "sign-out": "logoff",
    "lock": "lock",
    "awake": "awake", "caffeine": "awake", "keep-awake": "awake",
    "keepawake": "awake", "stay-awake": "awake",
    "abort": "abort", "cancel": "abort", "stop": "abort",
    "status": "status", "timer": "status", "timers": "status", "check": "status",
}

CANONICAL_ACTIONS = [
    "shutdown", "reboot", "halt", "suspend", "hibernate", "hybrid-sleep",
    "logoff", "lock", "awake", "abort", "status",
]


def normalize_action(value) -> str:
    if not isinstance(value, str):
        raise TypeError(f'Unknown action "{value}". Use one of: {", ".join(CANONICAL_ACTIONS)}')
    canonical = ACTION_ALIASES.get(value.strip().lower())
    if not canonical:
        raise ValueError(
            f'Unknown action "{value}". Use one of: {", ".join(CANONICAL_ACTIONS)} '
            "(aliases: off, poweroff, restart, sleep, caffeine, logout, cancel, timer)"
        )
    return canonical
