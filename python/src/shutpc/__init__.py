"""shutpc — schedule shutdown/sleep/caffeine from the terminal (Python port)."""

__version__ = "0.3.4"

from .actions import normalize_action, ACTION_ALIASES, CANONICAL_ACTIONS
from .times import parse_duration, parse_at, format_duration, format_clock
from .formats import resolve_format, format_countdown
from .platforms import build_plan
from .capability import probe_capability, probe_session_capabilities, describe_privilege
from .countdown import run_countdown
from .doctor import diagnose
from .completions import generate_completions
from .status import get_status, parse_scheduled_property, has_active_timer
from .update import check_for_update, version_is_newer

__all__ = [
    "normalize_action", "ACTION_ALIASES", "CANONICAL_ACTIONS",
    "parse_duration", "parse_at", "format_duration", "format_clock",
    "resolve_format", "format_countdown", "build_plan",
    "probe_capability", "probe_session_capabilities", "describe_privilege",
    "run_countdown", "diagnose", "generate_completions",
    "get_status", "parse_scheduled_property", "has_active_timer",
    "check_for_update", "version_is_newer", "__version__",
]
