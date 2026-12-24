"""
Saved sessions still waiting on official results.

An ingest straight after a session often saves it before Jolpica publishes the
classification. Later runs only looked for new sessions, so those results were
never filled in. This finds recent ones on Hugging Face so CI can fill them
and upload them again.

Standard library only: the CI pre-check runs before dependencies are installed.
"""

import json
import os
import urllib.request
from datetime import timedelta

try:
    from schedule_utils import session_windows
except ImportError:  # Also support `python -m ingest.results_pending`
    from ingest.schedule_utils import session_windows

RESULT_CODES = ("r", "s", "q")
# Jolpica usually publishes within hours; stop asking after this.
RECENT_DAYS = 10
HF_URL = "https://huggingface.co/datasets/{repo}/resolve/main/{year}/{name}.json"


def needs_official(meta: dict, session_code: str) -> bool:
    if session_code not in RESULT_CODES:
        return False
    if not meta.get("session_results"):
        return True
    if session_code == "q" and not meta.get("qualifying"):
        return True
    drivers = meta.get("drivers", {}).values()
    return session_code in ("r", "s") and all((d.get("grid") or 0) <= 0 for d in drivers)


def recent_result_sessions(races, processed, year, now_utc, days=RECENT_DAYS) -> list[tuple[str, str]]:
    """(name, code) of saved races, sprints and qualifyings that ended in the last `days` days."""
    found = []
    for race in races:
        try:
            round_num = int(race.get("round", 0))
        except (TypeError, ValueError):
            continue
        for code, _, end in session_windows(race):
            name = f"f1_{year}_rd{round_num}_{code}"
            if code in RESULT_CODES and name in processed and now_utc - timedelta(days=days) <= end <= now_utc:
                found.append((name, code))
    return found


def fetch_saved(year, name) -> dict | None:
    repo = os.getenv("HF_REPO") or "fullthrottlef1/fullthrottle"
    req = urllib.request.Request(HF_URL.format(repo=repo, year=year, name=name), headers={"User-Agent": "FullThrottle-PreCheck/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"Could not read {name} from Hugging Face: {e}")
        return None


def sessions_missing_results(races, processed, year, now_utc, fetch=fetch_saved) -> dict[str, dict]:
    """Saved session JSON by name, for recent sessions that still need official results."""
    missing = {}
    for name, code in recent_result_sessions(races, processed, year, now_utc):
        meta = fetch(year, name)
        if meta is not None and needs_official(meta, code):
            missing[name] = meta
    return missing
