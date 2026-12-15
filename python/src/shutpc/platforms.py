"""Per-OS command builders — mirrors lib/platforms/*.js in the Node build."""
from __future__ import annotations

import os
import shlex
import sys
from datetime import datetime, timedelta

from .actions import normalize_action

TASK_FOLDER = "\\PCNap\\ShutPC"


def _task_args(task_name: str, run_command: str, target: datetime) -> list:
    sd = f"{target.month:02d}/{target.day:02d}/{target.year:04d}"
    st = f"{target.hour:02d}:{target.minute:02d}"
    return ["schtasks", "/create", "/tn", f"{TASK_FOLDER}{task_name}",
            "/tr", run_command, "/sc", "once", "/sd", sd, "/st", st, "/f"]


def _linux(action, delay_sec=0, message="", env=None, **_kw):
    env = env or os.environ
    mins = -(-delay_sec // 60)
    at = f"+{mins}" if delay_sec > 0 else "now"
    msg = [message] if message else []
    round_note = (f"Linux shutdown works in whole minutes, so {delay_sec}s rounds up to +{mins}."
                  if delay_sec > 0 and delay_sec % 60 else "")
    if action == "shutdown":
        return {"argv": ["shutdown", "-h", at, *msg], "sudo": True, "note": round_note}
    if action == "reboot":
        return {"argv": ["shutdown", "-r", at, *msg], "sudo": True, "note": round_note}
    if action == "halt":
        return {"argv": ["shutdown", "-H", at, *msg], "sudo": True, "note": round_note}
    if action in ("suspend", "hibernate", "hybrid-sleep"):
        if delay_sec > 0:
            return {"argv": ["systemd-run", f"--on-active={delay_sec}s", "systemctl", action], "sudo": True,
                    "note": (f"Delayed {action} is scheduled with systemd-run. Cancel it with "
                             "`systemctl list-timers` to find the run-*.timer unit, then `systemctl stop <unit>`.")}
        note = "Hibernation needs a configured swap partition/file." if action == "hibernate" else ""
        return {"argv": ["systemctl", action], "sudo": True, "note": note}
    if action == "awake":
        why = message or "shutpc caffeine mode"
        return {"argv": ["systemd-inhibit", "--what=idle", "--mode=block", "--who=shutpc",
                        f"--why={why}", "sleep", str(delay_sec) if delay_sec > 0 else "infinity"],
                "sudo": False,
                "note": (f"Holds a logind idle inhibitor for {delay_sec}s (prevents idle sleep). Ctrl-C releases it early."
                         if delay_sec > 0 else "Holds a logind idle inhibitor until Ctrl-C. Use --in <time> for a timed hold.")}
    if action == "logoff":
        session = env.get("XDG_SESSION_ID")
        if not session:
            raise ValueError("Cannot log off on Linux: $XDG_SESSION_ID is not set in this shell "
                             "(run shutpc from inside your graphical session, not over plain ssh/tmux outside it).")
        return {"argv": ["loginctl", "terminate-session", session], "sudo": False,
                "note": "Linux logoff cannot be delayed; it will happen immediately at the end of the countdown." if delay_sec > 0 else ""}
    if action == "lock":
        return {"argv": ["loginctl", "lock-session"], "sudo": False,
                "note": "Screen lock cannot be delayed natively; use --countdown to lock after a delay." if delay_sec > 0 else "Requires logind (systemd)."}
    if action == "abort":
        return {"argv": ["shutdown", "-c"], "sudo": True, "note": ""}
    if action == "status":
        return {"argv": ["shutdown", "--show"], "sudo": False,
                "note": "Asks logind for a scheduled shutdown/reboot/halt (systemd >= 250; shutpc falls back to busctl). `systemctl list-jobs` does not show it. Delayed sleep/hibernate from systemd-run shows in `systemctl list-timers`."}
    raise ValueError(f'Unsupported action "{action}" on Linux')


def _macos(action, delay_sec=0, message="", **_kw):
    mins = -(-delay_sec // 60)
    at = f"+{mins}" if delay_sec > 0 else "now"
    msg_note = "macOS `shutdown` has no message argument, so the message is not sent." if message else ""
    round_note = (f"macOS shutdown works in whole minutes, so {delay_sec}s rounds up to +{mins}."
                  if delay_sec > 0 and delay_sec % 60 else "")

    def join(*parts):
        return " ".join(p for p in parts if p)

    if action == "shutdown":
        return {"argv": ["shutdown", "-h", at], "sudo": True, "note": join(round_note, msg_note)}
    if action == "reboot":
        return {"argv": ["shutdown", "-r", at], "sudo": True, "note": join(round_note, msg_note)}
    if action == "halt":
        return {"argv": ["shutdown", "-h", at], "sudo": True,
                "note": join("macOS has no separate halt; this powers off, same as shutdown.", round_note)}
    if action in ("suspend", "hibernate", "hybrid-sleep"):
        note = join("" if action == "suspend" else "macOS treats sleep/hibernate/hybrid-sleep as one state (see `pmset -g` hibernatemode).", round_note)
        if delay_sec > 0:
            return {"argv": ["shutdown", "-s", at], "sudo": True, "note": note}
        return {"argv": ["pmset", "sleepnow"], "sudo": True, "note": note}
    if action == "awake":
        return {"argv": ["caffeinate", "-d", "-i", *(["-t", str(delay_sec)] if delay_sec > 0 else [])],
                "sudo": False,
                "note": (f"Prevents display + idle sleep for {delay_sec}s (caffeinate -t)."
                         if delay_sec > 0 else "Prevents display + idle sleep until Ctrl-C (caffeinate).")}
    if action == "logoff":
        return {"argv": ["osascript", "-e", 'tell application "System Events" to log out'], "sudo": False,
                "note": "macOS logoff cannot be delayed natively; it will happen immediately at the end of the countdown." if delay_sec > 0 else ""}
    if action == "lock":
        return {"argv": ["open", "-a", "ScreenSaverEngine"], "sudo": False,
                "note": ("Screen lock cannot be delayed natively; use --countdown to lock after a delay. "
                         "The screen only counts as locked if \"require password after sleep/screensaver\" is enabled."
                         if delay_sec > 0 else "Starts the screensaver; locked only if require-password is enabled in macOS settings.")}
    if action == "abort":
        return {"argv": ["killall", "shutdown"], "sudo": True, "note": "Cancels a shutdown/reboot/sleep scheduled by `shutdown`."}
    if action == "status":
        return {"argv": ["pmset", "-g", "sched"], "sudo": False,
                "note": "Shows pmset-scheduled wake/sleep events. A `shutdown +N` countdown is not listed here; cancel it with `shutpc abort`."}
    raise ValueError(f'Unsupported action "{action}" on macOS')


def _windows(action, delay_sec=0, message="", force=False, target=None, **_kw):
    sec = str(round(delay_sec))
    target = target or (datetime.now() + timedelta(seconds=delay_sec))
    trunc_note = "Message truncated to 127 chars (Windows limit)." if len(message) > 127 else ""
    msg_arg = ["/c", message[:127]] if message else []
    force_arg = ["/f"] if force else []
    sched_note = ("Scheduled with Task Scheduler (schtasks). Cancel with `shutpc abort`. "
                  "If task creation is blocked by policy, use `--countdown` instead.")

    if action in ("shutdown", "halt"):
        return {"argv": ["shutdown", "/s", "/t", sec, *force_arg, *msg_arg], "sudo": False,
                "note": " ".join(p for p in ["Windows has no separate halt; /s powers off." if action == "halt" else "", trunc_note] if p)}
    if action == "reboot":
        return {"argv": ["shutdown", "/r", "/t", sec, *force_arg, *msg_arg], "sudo": False, "note": trunc_note}
    if action == "hibernate":
        if delay_sec > 0:
            return {"argv": _task_args("Hibernate", f"shutdown.exe /h{' /f' if force else ''}", target), "sudo": False,
                    "note": f"{sched_note} Hibernate must be enabled (`powercfg /hibernate on`)."}
        return {"argv": ["shutdown", "/h", *force_arg], "sudo": False, "note": "Hibernate must be enabled (`powercfg /hibernate on`)."}
    if action in ("suspend", "hybrid-sleep"):
        run = f"rundll32.exe powrprof.dll,SetSuspendState {'0,1,1' if force else '0,1,0'}"
        if delay_sec > 0:
            task = "Sleep" if action == "suspend" else "HybridSleep"
            note = ("Only hybrid-sleeps if hybrid sleep is enabled in power settings." if action == "hybrid-sleep" else "")
            return {"argv": _task_args(task, run, target), "sudo": False, "note": f"{sched_note} {note}".strip()}
        return {"argv": ["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,1" if force else "0,1,0"],
                "sudo": False, "note": "Only hybrid-sleeps if hybrid sleep is enabled in power settings." if action == "hybrid-sleep" else ""}
    if action == "awake":
        body = f"Start-Sleep -Seconds {round(delay_sec)}" if delay_sec > 0 else "while ($true) { Start-Sleep -Seconds 60 }"
        # Decimal [uint32] casts: PowerShell parses 0x80000000 as signed
        # Int32, which fails UInt32 conversion (caught by Windows CI).
        script = (
            "Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport(\"kernel32.dll\")] "
            "public static extern uint SetThreadExecutionState(uint esFlags);'; "
            "[Win32.Power]::SetThreadExecutionState([uint32]2147483651) | Out-Null; "
            f"try {{ {body} }} finally {{ [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null }}"
        )
        return {"argv": ["powershell.exe", "-NoProfile", "-Command", script], "sudo": False,
                "note": (f"Keeps the system awake {round(delay_sec)}s via SetThreadExecutionState; your powercfg settings are unchanged. Ctrl-C releases early."
                         if delay_sec > 0 else "Keeps the system awake until Ctrl-C via SetThreadExecutionState; your powercfg settings are unchanged.")}
    if action == "logoff":
        if delay_sec > 0:
            return {"argv": _task_args("Logoff", f"shutdown.exe /l{' /f' if force else ''}", target), "sudo": False, "note": sched_note}
        return {"argv": ["shutdown", "/l", *force_arg], "sudo": False, "note": ""}
    if action == "lock":
        if delay_sec > 0:
            return {"argv": _task_args("Lock", "rundll32.exe user32.dll,LockWorkStation", target), "sudo": False, "note": sched_note}
        return {"argv": ["rundll32.exe", "user32.dll,LockWorkStation"], "sudo": False, "note": ""}
    if action == "abort":
        return {"argv": ["shutdown", "/a"], "sudo": False,
                "note": ("Cancels a pending `shutdown /t` countdown. To also remove shutpc Task Scheduler jobs, "
                         "list them with `schtasks /query /fo LIST | findstr ShutPC` and delete each with "
                         "`schtasks /delete /tn \"NAME\" /f`. Missing tasks error harmlessly.")}
    if action == "status":
        return {"argv": None, "sudo": False,
                "note": ("Windows cannot query a pending `shutdown /t` countdown from the command line. Scheduled shutpc jobs: "
                         "schtasks /query /fo LIST | findstr ShutPC. Cancel any time with `shutpc abort`.")}
    raise ValueError(f'Unsupported action "{action}" on Windows')


BUILDERS = {"linux": _linux, "darwin": _macos, "win32": _windows}


def build_plan(action_input, platform=None, delay_sec=0, message="", force=False,
               sudo_mode="auto", is_root=None, env=None, now=None) -> dict:
    action = normalize_action(action_input)
    platform = platform or sys.platform
    builder = BUILDERS.get(platform)
    if builder is None:
        raise ValueError(f'Unsupported platform "{platform}". shutpc supports Linux, macOS and Windows; '
                         "on other systems run your OS shutdown command directly.")
    delay_sec = max(0, round(delay_sec or 0))
    now_dt = now or datetime.now()
    target = now_dt + timedelta(seconds=delay_sec)
    built = builder(action, delay_sec=delay_sec, message=message or "", force=bool(force),
                    env=env or os.environ, target=target, now=now_dt)
    if is_root is None:
        is_root = (os.getuid() == 0) if hasattr(os, "getuid") else False
    argv = built["argv"]
    used_sudo = False
    if argv and platform != "win32" and not is_root:
        if sudo_mode == "always" or (sudo_mode == "auto" and built["sudo"]):
            argv = ["sudo", *argv]
            used_sudo = True
    return {
        "action": action, "platform": platform, "delay_sec": delay_sec,
        "message": message or "", "force": bool(force),
        "needs_sudo": bool(built["sudo"]), "used_sudo": used_sudo,
        "argv": argv, "display_command": shlex.join(argv) if argv else None,
        "note": built["note"] or "",
    }
