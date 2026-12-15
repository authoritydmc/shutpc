"""Periodic update check — mirrors lib/update-check.js in the Node build.

Every CHECK_EVERY_RUNS runs (throttled to 12h) the cached latest version
is refreshed from PyPI; when a newer version is known the caller prints a
one-line notice to stderr. Best-effort only: every failure is silent.
Opt out with --no-update-check or SHUTPC_NO_UPDATE_CHECK=1.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
from pathlib import Path

CHECK_EVERY_RUNS = 10
CHECK_MIN_INTERVAL_SEC = 12 * 3600
REGISTRY_URL = "https://pypi.org/pypi/shutpc/json"
UPDATE_HINT = "pipx upgrade shutpc (or: pip install -U shutpc)"


def parse_version(value):
    parts = []
    for part in str(value or "").split("."):
        m = re.match(r"\d+", part)
        parts.append(int(m.group()) if m else 0)
    return parts


def version_is_newer(latest, current) -> bool:
    a, b = parse_version(latest), parse_version(current)
    for i in range(max(len(a), len(b))):
        av = a[i] if i < len(a) else 0
        bv = b[i] if i < len(b) else 0
        if av != bv:
            return av > bv
    return False


def state_path(env=None):
    env = os.environ if env is None else env
    base = env.get("XDG_CACHE_HOME") or str(Path.home() / ".cache")
    return Path(base) / "shutpc" / "update-check.json"


def _load_state(file):
    try:
        data = json.loads(Path(file).read_text(encoding="utf-8"))
        return {
            "runs": int(data.get("runs") or 0),
            "lastCheck": int(data.get("lastCheck") or 0),
            "latest": data.get("latest") if isinstance(data.get("latest"), str) else None,
        }
    except Exception:
        return {"runs": 0, "lastCheck": 0, "latest": None}


def _save_state(file, state):
    try:
        p = Path(file)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(state) + "\n", encoding="utf-8")
    except Exception:
        pass


def should_check(state, now_epoch) -> bool:
    return (
        state["runs"] >= CHECK_EVERY_RUNS
        and state["runs"] % CHECK_EVERY_RUNS == 0
        and now_epoch - state["lastCheck"] >= CHECK_MIN_INTERVAL_SEC
    )


def _default_opener(url):
    with urllib.request.urlopen(url, timeout=3) as resp:  # noqa: S310 (fixed https URL)
        return resp.read().decode("utf-8", "replace")


def check_for_update(current_version, opener=None, env=None, now_epoch=None, state_file=None):
    """Count this run; return a notice line if a newer version is known."""
    env = os.environ if env is None else env
    if re.fullmatch(r"(1|true|yes)", str(env.get("SHUTPC_NO_UPDATE_CHECK") or "").strip(), re.I):
        return None
    if not current_version:
        return None
    now_epoch = int(time.time()) if now_epoch is None else int(now_epoch)
    file = Path(state_file) if state_file else state_path(env)
    state = _load_state(file)
    state["runs"] += 1

    def make_notice():
        if state["latest"] and version_is_newer(state["latest"], current_version):
            return (f"💡 shutpc {state['latest']} is available — update with: {UPDATE_HINT} "
                    "(or set SHUTPC_NO_UPDATE_CHECK=1 to silence)")
        return None

    notice = make_notice()
    if should_check(state, now_epoch):
        try:
            data = json.loads((opener or _default_opener)(REGISTRY_URL))
            version = (data.get("info") or {}).get("version")
            if isinstance(version, str):
                state["latest"] = version
                state["lastCheck"] = now_epoch
                notice = make_notice()
        except Exception:
            pass
    _save_state(file, state)
    return notice
