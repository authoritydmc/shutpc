"""Countdown engine — mirrors lib/countdown.js."""
from __future__ import annotations

import time
from datetime import datetime

from .formats import format_countdown


class CountdownCancelled(Exception):
    code = "PCNAP_COUNTDOWN_CANCELLED"


def run_countdown(target: datetime, fmt="human", on_tick=None, interval_ms=1000,
                  now_fn=time.time, sleep_fn=time.sleep, is_cancelled=lambda: False):
    """Tick until target; call on_tick(remaining, formatted) each step, then at 0."""
    if not isinstance(target, datetime):
        raise TypeError("run_countdown needs a valid target datetime")
    on_tick = on_tick or (lambda remaining, rendered: None)
    while True:
        if is_cancelled():
            raise CountdownCancelled("Countdown cancelled")
        remaining = max(0, round(target.timestamp() - now_fn()))
        on_tick(remaining, format_countdown(remaining, target, fmt))
        if remaining == 0:
            return
        if is_cancelled():
            raise CountdownCancelled("Countdown cancelled")
        sleep_fn(min(interval_ms / 1000.0, remaining))
