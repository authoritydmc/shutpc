"""Command execution — mirrors lib/execute.js. Never through a shell."""
from __future__ import annotations

import subprocess


def run_plan(plan: dict, dry_run: bool = False) -> dict:
    if not plan.get("argv"):
        return {"status": 0, "executed": False, "informational": True}
    if dry_run:
        return {"status": 0, "executed": False, "dry_run": True}
    result = subprocess.run(plan["argv"], shell=False)
    rc = result.returncode
    return {"status": rc if rc >= 0 else 1, "executed": True, "signal": -rc if rc < 0 else None}


def spawn_plan(plan: dict) -> subprocess.Popen:
    if not plan.get("argv"):
        raise ValueError("This plan has no command to run (informational only).")
    return subprocess.Popen(plan["argv"], shell=False)
