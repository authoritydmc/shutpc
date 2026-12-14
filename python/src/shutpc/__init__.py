"""shutpc — schedule shutdown/sleep/caffeine from the terminal (Python port)."""

__version__ = "0.3.3"

from .actions import normalize_action, ACTION_ALIASES, CANONICAL_ACTIONS
from .times import parse_duration, parse_at, format_duration, format_clock
from .formats import resolve_format, format_countdown
from .platforms import build_plan
from .capability import probe_capability, probe_session_capabilities, describe_privilege
from .countdown import run_countdown
from .doctor import diagnose
from .completions import generate_completions

__all__ = [
    "normalize_action", "ACTION_ALIASES", "CANONICAL_ACTIONS",
    "parse_duration", "parse_at", "format_duration", "format_clock",
    "resolve_format", "format_countdown", "build_plan",
    "probe_capability", "probe_session_capabilities", "describe_privilege",
    "run_countdown", "diagnose", "generate_completions", "__version__",
]
