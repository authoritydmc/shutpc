"""Allow `python -m shutpc …`."""

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
