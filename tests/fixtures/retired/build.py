"""Builds retired.json.gz: real samples of cars that retired, and when each stopped.

The app shows a car as retired after its last moving sample
(src/lib/telemetry/race-laps.ts, retirementTime). That time is computed here in
numpy, separately from the TypeScript. Only real samples are kept: every one
within 10 s of the stop and every 25th elsewhere.

Usage (from the repo root):
  uv run --no-project --with numpy --with pandas --with pyarrow \
    python tests/fixtures/retired/build.py
"""
import gzip
import json
import os

import numpy as np
import pandas as pd

OUT = os.path.join(os.path.dirname(__file__), "retired.json.gz")
PICKS = {
    "f1_2026_rd23_r": ["BOT", "LIN", "NOR"],  # Abu Dhabi, OpenF1: laps 24 and 1, and a finisher
    "f1_2026_rd20_r": ["BOT"],  # Brazil, OpenF1: stopped before the start
    "f1_2026_rd8_r": ["PER"],  # FastF1: the samples end when the car does
}


def main():
    sessions = []
    for base, picks in PICKS.items():
        df = pd.read_parquet(f"static/data/2026/{base}.parquet", columns=["session_time", "driver_number", "speed"])
        meta = json.load(open(f"static/data/2026/{base}.json"))
        status = {r["driver"]: r["status"] for r in meta["session_results"]}
        drivers = []
        for pick in picks:
            num = next(n for n, d in meta["drivers"].items() if d["abbreviation"] == pick)
            g = df[df.driver_number.astype(int) == int(num)].sort_values("session_time", kind="stable")
            t = g.session_time.to_numpy(float)
            speed = g.speed.to_numpy(int)
            stop = float(t[np.flatnonzero(speed > 0)[-1]])
            keep = (np.abs(t - stop) < 10) | (np.arange(len(t)) % 25 == 0)
            drivers.append({
                "driver": num,
                "abbr": pick,
                "session_time": t[keep].round(3).tolist(),
                "speed": speed[keep].tolist(),
                "stopped": round(stop, 3) if status[num] in ("Retired", "Did not start") else None,
            })
        sessions.append({
            "session": base,
            "session_info": {"session_name": meta["session_info"]["session_name"]},
            "session_results": [{"driver": d["driver"], "status": status[d["driver"]]} for d in drivers],
            "drivers": drivers,
        })
    with gzip.GzipFile(OUT, "wb", mtime=0) as f:
        f.write(json.dumps({"sessions": sessions}, separators=(",", ":")).encode())
    for s in sessions:
        print(s["session"], [(d["abbr"], d["stopped"], len(d["speed"])) for d in s["drivers"]])


if __name__ == "__main__":
    main()
