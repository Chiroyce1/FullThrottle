"""
One small file per season for the season page: every race and sprint's
results, and each driver's abbreviation, team and colour. The page used to
fetch every race and sprint JSON (~11 MB a season) for these few fields.

Writes static/data/<year>/f1_<year>_season.json. Sessions come from
static/metadata.json; each one is read from static/data if it is there,
else from Hugging Face (CI only has the sessions it just ingested).

Usage: python build_season.py 2026
"""

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "..", "static")
HF_URL = "https://huggingface.co/datasets/{repo}/resolve/main/{year}/{name}.json"
DRIVER_FIELDS = ("abbreviation", "team", "color")
RESULT_FIELDS = ("driver", "position", "points")


def season_session(round_num: int, code: str, meta: dict) -> dict:
    """The fields the season page reads from one race or sprint JSON."""
    return {
        "round": round_num,
        "code": code,
        "drivers": {
            num: {k: d.get(k) for k in DRIVER_FIELDS} for num, d in (meta.get("drivers") or {}).items()
        },
        "results": [{k: r.get(k) for k in RESULT_FIELDS} for r in (meta.get("session_results") or [])],
    }


def read_session(year: int, name: str) -> dict:
    local = os.path.join(STATIC, "data", str(year), f"{name}.json")
    if os.path.exists(local):
        with open(local) as f:
            return json.load(f)
    repo = os.getenv("HF_REPO") or "fullthrottlef1/fullthrottle"
    with urllib.request.urlopen(HF_URL.format(repo=repo, year=year, name=name), timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_season(year: int) -> dict:
    with open(os.path.join(STATIC, "metadata.json")) as f:
        years = json.load(f).get("years", [])
    entry = next((y for y in years if y.get("year") == year), None)
    sessions = []
    for r in (entry or {}).get("rounds", []):
        for s in r.get("sessions", []):
            if s.get("code") in ("r", "s") and r.get("round", 0) > 0:
                name = f"f1_{year}_rd{r['round']}_{s['code']}"
                sessions.append(season_session(r["round"], s["code"], read_session(year, name)))
    return {"year": year, "sessions": sessions}


def main():
    year = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
    season = build_season(year)
    out_dir = os.path.join(STATIC, "data", str(year))
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"f1_{year}_season.json")
    with open(path, "w") as f:
        json.dump(season, f, separators=(",", ":"))
    print(f"Wrote {path}: {len(season['sessions'])} sessions, {os.path.getsize(path):,} bytes")


if __name__ == "__main__":
    main()
