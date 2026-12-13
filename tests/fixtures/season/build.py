"""Builds season.json.gz: real race and sprint results and independently computed standings.

Definitions (src/lib/season/season.ts implements the same):
- A season is its race (r) and sprint (s) sessions. A round's points are its
  sprint and race points together.
- A driver is their abbreviation. A session's driver list can miss a driver
  who is in its results; their number is then looked up in the season's
  other sessions.
- A team scores what its drivers scored while driving for it, session by
  session (seat swaps credit the right team). Drivers with no team score
  for no one.
- Wins and podiums are Grand Prix finishing positions.
- Order: points, then countback on Grand Prix finishes (most wins, then
  most second places, ...), then name.

Sessions are downloaded from the Hugging Face dataset at a pinned revision,
so the fixture never changes under the tests. 2025 is a finished season:
its top three must match the published final standings.

Usage (from the repo root):
  uv run --no-project --with pandas python tests/fixtures/season/build.py
"""
import gzip
import json
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

REVISION = "f49369ae9158846f0646050ce1cded1f38c0aee3"
YEARS = [2025, 2026]
OUT = os.path.join(os.path.dirname(__file__), "season.json.gz")
METADATA = os.path.join(os.path.dirname(__file__), "..", "..", "..", "static", "metadata.json")
URL = "https://huggingface.co/datasets/fullthrottlef1/fullthrottle/resolve/{rev}/{year}/f1_{year}_rd{round}_{code}.json"


def fetch(job):
    year, rnd, code = job
    with urllib.request.urlopen(URL.format(rev=REVISION, year=year, round=rnd, code=code)) as res:
        d = json.load(res)
    return {
        "year": year,
        "round": rnd,
        "name": d["session_info"]["name"],
        "code": code,
        "drivers": {
            n: {k: v.get(k) for k in ("abbreviation", "team", "color")} for n, v in d["drivers"].items()
        },
        "results": [
            {k: r.get(k) for k in ("driver", "position", "points")} for r in d.get("session_results") or []
        ],
    }


def finish(r):
    try:
        p = float(r["position"])
    except (TypeError, ValueError):
        return None
    return p if p > 0 else None


def expected(sessions):
    sessions = sorted(sessions, key=lambda s: (s["round"], 0 if s["code"] == "s" else 1))
    known, team_color, last_team = {}, {}, {}
    for s in sessions:
        for n, d in s["drivers"].items():
            known[n] = d
            if d["team"] and d["color"]:
                team_color[d["team"]] = d["color"]
            if d["team"]:
                last_team[d["abbreviation"]] = d["team"]
    rows = []
    for s in sessions:
        for r in s["results"]:
            n = str(r["driver"])
            info = s["drivers"].get(n) or known.get(n)
            driver = info["abbreviation"] if info else f"#{n}"
            team = (s["drivers"].get(n) or {}).get("team") or last_team.get(driver)
            rows.append(
                {
                    "round": s["round"],
                    "code": s["code"],
                    "driver": driver,
                    "team": team,
                    "points": r["points"] or 0.0,
                    "finish": finish(r),
                }
            )
    df = pd.DataFrame(rows)
    rounds = sorted(df["round"].unique())

    def table(key):
        d = df if key == "driver" else df[df["team"].notna()]
        per = d.pivot_table(index=key, columns="round", values="points", aggfunc="sum", fill_value=0.0).reindex(
            columns=rounds, fill_value=0.0
        )
        gp = d[(d["code"] == "r") & d["finish"].notna()]
        counts = gp.groupby([key, "finish"]).size().unstack(fill_value=0)
        worst = int(df["finish"].max())
        counts = counts.reindex(columns=[float(p) for p in range(1, worst + 1)], fill_value=0).reindex(
            per.index, fill_value=0
        )
        order = sorted(
            per.index,
            key=lambda i: (-per.loc[i].sum(), *[-counts.loc[i, c] for c in counts.columns], i),
        )
        out = []
        for pos, i in enumerate(order, 1):
            fin = gp[gp[key] == i]["finish"]
            out.append(
                {
                    "id": i,
                    "position": pos,
                    "points": float(per.loc[i].sum()),
                    "perRound": [float(v) for v in per.loc[i]],
                    "cumulative": [float(v) for v in per.loc[i].cumsum()],
                    "wins": int((fin == 1).sum()),
                    "podiums": int((fin <= 3).sum()),
                    "team": last_team.get(i) if key == "driver" else None,
                    "color": team_color.get(last_team.get(i) if key == "driver" else i, "#888888"),
                }
            )
        return out

    return {"rounds": [int(r) for r in rounds], "drivers": table("driver"), "teams": table("team")}


def main():
    meta = json.load(open(METADATA))
    jobs = [
        (y["year"], r["round"], s["code"])
        for y in meta["years"]
        if y["year"] in YEARS
        for r in y["rounds"]
        for s in r["sessions"]
        if s["code"] in ("r", "s")
    ]
    with ThreadPoolExecutor(8) as ex:
        sessions = list(ex.map(fetch, jobs))
    out = {}
    for year in YEARS:
        ss = [s for s in sessions if s["year"] == year]
        out[str(year)] = {"sessions": ss, "expected": expected(ss)}
        top = [(d["id"], d["points"]) for d in out[str(year)]["expected"]["drivers"][:3]]
        print(year, len(ss), "sessions; top 3:", top)
    with gzip.open(OUT, "wt") as f:
        json.dump(out, f, separators=(",", ":"))
    print("wrote", OUT, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
