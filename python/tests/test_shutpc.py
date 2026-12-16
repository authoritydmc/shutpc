"""Tests for the Python shutpc port. Run: python3 -m unittest discover -s tests"""
from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
import unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from shutpc.times import parse_duration, parse_at, format_duration, seconds_until  # noqa: E402
from shutpc.formats import resolve_format, format_countdown  # noqa: E402
from shutpc.platforms import build_plan  # noqa: E402
from shutpc.capability import parse_session_props, probe_capability, describe_privilege  # noqa: E402
from shutpc.countdown import run_countdown, CountdownCancelled  # noqa: E402
from shutpc.status import get_status, parse_scheduled_property, has_active_timer  # noqa: E402
from shutpc.update import check_for_update, version_is_newer  # noqa: E402

SRC = Path(__file__).resolve().parents[1] / "src"
TARGET = datetime(2026, 12, 14, 3, 57, 9)


def run_cli(*args):
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SRC) + os.pathsep + env.get("PYTHONPATH", "")
    # encoding: the CLI reconfigures its stdout to UTF-8 (Windows cp1252
    # consoles cannot encode the plan glyphs); decode accordingly here or
    # the harness itself crashes/mojibakes on Windows (caught by CI).
    return subprocess.run([sys.executable, "-m", "shutpc", *args],
                          capture_output=True, text=True, encoding="utf-8", errors="replace",
                          input="", env=env, timeout=60)


class TestTimes(unittest.TestCase):
    def test_smart_durations(self):
        for text in ("90m", "1.5h", "1h30m", "1h 30m", "1 hour 30 minutes", "5400s", "PT1H30M", "1:30"):
            self.assertEqual(parse_duration(text), 5400, text)
        self.assertEqual(parse_duration("90", "m"), 5400)
        self.assertEqual(parse_duration(5400, "s"), 5400)
        self.assertEqual(parse_duration("3400s"), 3400)
        self.assertEqual(format_duration(parse_duration("3400s")), "56m 40s")
        self.assertEqual(format_duration(parse_duration("90m")), "1h 30m")
        self.assertEqual(format_duration(0), "now")

    def test_invalid_durations(self):
        for bad in ("", "soon", "-5m", "5x"):
            with self.assertRaises((ValueError, TypeError), msg=bad):
                parse_duration(bad)

    def test_at_rollover(self):
        now = datetime(2026, 12, 14, 2, 30, 0)
        self.assertEqual(parse_at("03:57", now).day, 14)
        self.assertEqual(parse_at("01:00", now).day, 15)
        self.assertEqual(seconds_until(parse_at("03:57", now), now), 87 * 60)
        self.assertEqual(parse_at("tomorrow 07:00", now).day, 15)
        with self.assertRaises(ValueError):
            parse_at("2020-01-01T00:00:00", now)


class TestFormats(unittest.TestCase):
    def test_presets(self):
        self.assertEqual(format_countdown(5400, TARGET, "human"), "1h 30m")
        self.assertEqual(format_countdown(5400, TARGET, "clock"), "01:30:00")
        self.assertEqual(format_countdown(5400, TARGET, "seconds"), "5400")
        self.assertEqual(format_countdown(5400, TARGET, "iso8601"), "PT1H30M")
        self.assertEqual(format_countdown(5400, TARGET, "verbose"), "1 hour 30 minutes")
        self.assertEqual(format_countdown(5400, TARGET, "target", datetime(2026, 12, 14, 2, 0, 0)), "03:57")

    def test_templates(self):
        self.assertEqual(format_countdown(5400, TARGET, "T-minus %h:%M:%S fires %t"), "T-minus 1:30:00 fires 03:57")
        self.assertEqual(format_countdown(90061, TARGET, "%d|%H|%M|%S|%h|%m|%s"), "1|01|01|01|25|1501|90061")
        with self.assertRaises(ValueError):
            resolve_format("%Q")


class TestPlatforms(unittest.TestCase):
    def test_linux(self):
        root = {"is_root": True}
        self.assertEqual(build_plan("shutdown", platform="linux", delay_sec=5400, message="bye", **root)["argv"],
                         ["shutdown", "-h", "+90", "bye"])
        self.assertEqual(build_plan("suspend", platform="linux", delay_sec=1800, **root)["argv"],
                         ["systemd-run", "--on-active=1800s", "systemctl", "suspend"])
        self.assertEqual(build_plan("awake", platform="linux", delay_sec=7200, **root)["argv"][-1], "7200")
        self.assertEqual(build_plan("caffeine", platform="linux", delay_sec=60, **root)["action"], "awake")
        # Regression (0.3.3): list-jobs never shows a `shutdown +N` schedule.
        self.assertEqual(build_plan("status", platform="linux", **root)["argv"], ["shutdown", "--show"])
        self.assertEqual(build_plan("timer", platform="linux", **root)["action"], "status")
        self.assertEqual(build_plan("timers", platform="linux", **root)["action"], "status")
        self.assertEqual(build_plan("check", platform="linux", **root)["action"], "status")

    def test_macos(self):
        self.assertEqual(build_plan("shutdown", platform="darwin", delay_sec=5400, is_root=True)["argv"],
                         ["shutdown", "-h", "+90"])
        self.assertEqual(build_plan("awake", platform="darwin", delay_sec=7200, is_root=True)["argv"],
                         ["caffeinate", "-d", "-i", "-t", "7200"])

    def test_windows(self):
        now = datetime(2026, 12, 14, 2, 0, 0)
        self.assertEqual(build_plan("shutdown", platform="win32", delay_sec=5400, message="bye", force=True)["argv"],
                         ["shutdown", "/s", "/t", "5400", "/f", "/c", "bye"])
        sleep = build_plan("sleep", platform="win32", delay_sec=1800, now=now)["argv"]
        self.assertEqual(sleep[0], "schtasks")
        self.assertIn("12/14/2026", sleep)
        self.assertIn("02:30", sleep)
        awake = build_plan("awake", platform="win32", delay_sec=7200)["argv"]
        script = awake[-1]
        self.assertIn("SetThreadExecutionState", script)
        self.assertIn("[uint32]2147483651", script)  # regression: signed-hex bug
        self.assertNotIn("0x80000000", script)


class TestCapability(unittest.TestCase):
    def test_parse_and_probe(self):
        self.assertEqual(parse_session_props("CanPowerOff=yes\n"), {"CanPowerOff": "yes"})

        def fake(stdout):
            return lambda *a, **k: SimpleNamespace(returncode=0, stdout=stdout)

        self.assertEqual(probe_capability("shutdown", platform="linux", runner=fake("CanPowerOff=yes\n"))["level"], "yes")
        self.assertEqual(probe_capability("shutdown", platform="linux", runner=fake("CanPowerOff=na\n"))["level"], "na")
        self.assertEqual(probe_capability("shutdown", platform="darwin")["level"], "root-required")
        self.assertIn("logind allows", describe_privilege(
            {"platform": "linux", "needs_sudo": True, "used_sudo": False},
            {"level": "yes", "property": "CanPowerOff"}))


class TestStatus(unittest.TestCase):
    def test_parse_scheduled_property(self):
        self.assertEqual(parse_scheduled_property('(st) "poweroff" 1797368907043608'),
                         {"kind": "poweroff", "epochUsec": 1797368907043608})
        self.assertEqual(parse_scheduled_property('(st) "" 0'), {"kind": "", "epochUsec": 0})
        self.assertIsNone(parse_scheduled_property("garbage"))

    def _fake(self, handlers):
        def run(argv):
            key = " ".join(argv)
            for prefix, result in handlers.items():
                if key.startswith(prefix):
                    return SimpleNamespace(returncode=result[0], stdout=result[1], stderr=result[2])
            return SimpleNamespace(returncode=1, stdout="", stderr="not found")
        return run

    def test_linux_status_sees_scheduled_shutdown(self):
        now = 1797366207.0  # 45m before the busctl epoch below
        info = get_status(platform="linux", now_epoch=now, runner=self._fake({
            "shutdown --show": (0, "Shutdown scheduled for Wed 2026-12-16 02:38:27 IST, use 'shutdown -c' to cancel.\n", ""),
            "busctl": (0, '(st) "poweroff" 1797368907000000\n', ""),
            "systemctl": (0, "", ""),
        }))
        self.assertTrue(info["available"])
        self.assertEqual(info["scheduled"]["action"], "shutdown")
        self.assertEqual(info["scheduled"]["inSec"], 2700)
        self.assertTrue(has_active_timer(info))
        self.assertIn("shutdown scheduled for", info["lines"][0])
        self.assertIn("Watch live: shutpc timer --countdown", info["lines"][1])

    def test_linux_status_none_scheduled(self):
        info = get_status(platform="linux", now_epoch=1797366207.0, runner=self._fake({
            "shutdown --show": (1, "", "No scheduled shutdown.\n"),
            "busctl": (0, '(st) "" 0\n', ""),
            "systemctl": (0, "", ""),
        }))
        self.assertTrue(info["available"])
        self.assertIsNone(info["scheduled"])
        self.assertFalse(has_active_timer(info))


class TestUpdateCheck(unittest.TestCase):
    def test_version_compare(self):
        self.assertTrue(version_is_newer("0.3.5", "0.3.4"))
        self.assertTrue(version_is_newer("1.0.0", "0.9.9"))
        self.assertFalse(version_is_newer("0.3.4", "0.3.4"))
        self.assertFalse(version_is_newer("0.3.3", "0.3.4"))

    def test_counts_runs_and_fetches_on_tenth(self):
        import json
        import tempfile
        from pathlib import Path as _P
        calls = []

        def opener(url):
            calls.append(url)
            return json.dumps({"info": {"version": "9.9.9"}})

        with tempfile.TemporaryDirectory() as td:
            state = _P(td) / "state.json"
            now = 1_700_000_000
            for _ in range(9):
                self.assertIsNone(check_for_update("0.3.4", opener=opener, env={},
                                                   now_epoch=now, state_file=state))
            self.assertEqual(calls, [])
            notice = check_for_update("0.3.4", opener=opener, env={}, now_epoch=now, state_file=state)
            self.assertEqual(len(calls), 1)
            self.assertIn("9.9.9 is available", notice)
            self.assertIn("pipx upgrade shutpc", notice)

    def test_env_opt_out(self):
        import tempfile
        from pathlib import Path as _P
        with tempfile.TemporaryDirectory() as td:
            state = _P(td) / "state.json"
            notice = check_for_update("0.3.4", env={"SHUTPC_NO_UPDATE_CHECK": "1"},
                                      state_file=state,
                                      opener=lambda url: (_ for _ in ()).throw(AssertionError("must not fetch")))
            self.assertIsNone(notice)
            self.assertFalse(state.exists())


class TestCountdownEngine(unittest.TestCase):
    def test_ticks_to_zero_with_fake_clock(self):
        start = datetime(2026, 12, 14, 2, 30, 0).timestamp()
        fake = {"now": start}
        seen = []
        run_countdown(datetime.fromtimestamp(start + 3), "clock",
                      on_tick=lambda r, t: seen.append((r, t)), interval_ms=1000,
                      now_fn=lambda: fake["now"],
                      sleep_fn=lambda s: fake.__setitem__("now", fake["now"] + s))
        self.assertEqual(seen, [(3, "00:00:03"), (2, "00:00:02"), (1, "00:00:01"), (0, "00:00:00")])

    def test_cancel(self):
        start = datetime(2026, 12, 14, 2, 30, 0).timestamp()
        fake = {"now": start, "waits": 0}

        def sleep_fn(s):
            fake["now"] += s
            fake["waits"] += 1

        with self.assertRaises(CountdownCancelled):
            run_countdown(datetime.fromtimestamp(start + 60), "human", interval_ms=1000,
                          now_fn=lambda: fake["now"], sleep_fn=sleep_fn,
                          is_cancelled=lambda: fake["waits"] >= 2)


class TestCli(unittest.TestCase):
    def test_help_and_version(self):
        help_r = run_cli("--help")
        self.assertEqual(help_r.returncode, 0)
        self.assertIn("shutpc 90m", help_r.stdout)
        ver = run_cli("--version")
        self.assertRegex(ver.stdout, r"^shutpc \d+\.\d+\.\d+")

    def test_bare_and_explicit_forms(self):
        for args in (["90m"], ["--in", "90m"], ["shutdown", "--in", "90m"], ["in", "90m"]):
            r = run_cli(*args, "--dry-run", "--no-sudo")
            self.assertEqual(r.returncode, 0, f"{args}: {r.stdout} {r.stderr}")
            self.assertIn("in 1h 30m", r.stdout)
        secs = run_cli("3400s", "--dry-run", "--no-sudo")
        self.assertIn("in 56m 40s", secs.stdout)

    def test_json_plan(self):
        import json
        r = run_cli("shutdown", "--in", "90m", "--dry-run", "--no-sudo", "--json")
        self.assertEqual(r.returncode, 0, r.stderr)
        plan = json.loads(r.stdout)
        self.assertEqual((plan["action"], plan["delaySec"], plan["formattedDelay"]), ("shutdown", 5400, "1h 30m"))
        self.assertFalse(plan["executed"])

    def test_awake_alias_and_dry_run(self):
        for name in ("awake", "caffeine"):
            r = run_cli(name, "--in", "2h", "--dry-run")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("awake — keep awake for 2h", r.stdout)

    def test_timed_awake_runs_countdown_and_releases(self):
        r = run_cli("awake", "--in", "1s", "--countdown")
        self.assertEqual(r.returncode, 0, f"{r.stdout}\n{r.stderr}")
        self.assertIn("left — awake until", r.stdout)
        self.assertIn("awake hold finished", r.stdout)

    def test_doctor_and_completions(self):
        import json
        doc = run_cli("doctor", "--json")
        self.assertIn(doc.returncode, (0, 1))
        report = json.loads(doc.stdout)
        self.assertEqual(report["tool"], "shutpc")
        self.assertTrue(report["tools"])
        for shell, marker in (("bash", "complete -F _shutpc"), ("zsh", "#compdef shutpc"),
                              ("fish", "complete -c $cmd"), ("powershell", "Register-ArgumentCompleter")):
            r = run_cli("completions", shell)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn(marker, r.stdout)
        self.assertEqual(run_cli("completions", "tcsh").returncode, 2)

    def test_timer_alias_set_and_show(self):
        for name in ("timer", "check"):
            r = run_cli(name, "--dry-run", "--no-sudo")
            self.assertEqual(r.returncode, 0, f"{name}: {r.stdout} {r.stderr}")
            self.assertIn("▶ status", r.stdout)
        r = run_cli("timer", "90m", "--dry-run", "--no-sudo")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("shutdown — in 1h 30m", r.stdout)
        # status --countdown is a watch mode now (not a usage error)
        r = run_cli("status", "--countdown", "--dry-run", "--no-sudo")
        self.assertEqual(r.returncode, 0, r.stderr)
        from shutpc.cli import parse_args
        self.assertTrue(parse_args(["--no-color"]).no_color)

    def test_ctrl_c_keeps_shutdown_timers_but_cancels_others(self):
        from shutpc.cli import DETACH_ON_INTERRUPT_ACTIONS
        self.assertEqual(DETACH_ON_INTERRUPT_ACTIONS, {"shutdown", "reboot", "halt"})
        if sys.platform.startswith("win"):
            self.skipTest("SIGINT delivery differs on Windows")
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SRC) + os.pathsep + env.get("PYTHONPATH", "")
        proc = subprocess.Popen([sys.executable, "-m", "shutpc", "lock", "--in", "60s",
                                 "--countdown", "--yes"],
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8", errors="replace", env=env)
        try:
            time.sleep(0.7)
            proc.send_signal(signal.SIGINT)
            out, _ = proc.communicate(timeout=15)
        finally:
            if proc.poll() is None:
                proc.kill()
        self.assertEqual(proc.returncode, 130, out)
        self.assertIn("Countdown cancelled", out)

    def test_usage_errors_and_refusal(self):
        # Bare invocation errors only when no timer is active; with an
        # active timer it defaults to printing status (0.3.4 behaviour).
        self.assertEqual(run_cli().returncode, 0 if has_active_timer(get_status()) else 2)
        self.assertEqual(run_cli("explode").returncode, 2)
        refused = run_cli("shutdown", "--in", "90m", "--no-sudo")
        self.assertEqual(refused.returncode, 2)
        self.assertIn("refusing to run a power action", refused.stderr)


if __name__ == "__main__":
    unittest.main()
