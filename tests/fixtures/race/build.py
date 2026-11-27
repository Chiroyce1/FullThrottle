"""Builds race.json.gz: real race samples and independently computed race analysis.

Definitions (src/lib/telemetry/race-analysis.ts implements the same):
- Samples are relabelled first (see tests/fixtures/laps/build.py).
- A driver completes lap L where their label goes from L to a higher lap:
  midway between the two samples. Lap 0's end is lap 1's start.
- FastF1 traces start at lap 1 and stop at the flag, so with no transition:
  lap 1 starts at the first sample, and a classified last lap ends at the
  last sample. Each is kept only if that lap takes at most 2x the lap next
  to it (OpenF1's run back after the flag takes ~10 minutes).
- Lap time: the official one (valid_laps) when present, else from crossings.
- Running order at lap L: drivers who completed L, by when. Gap to leader:
  time behind the first driver to complete L.
- Tyres: stint, compound and tyre life are per-lap values (they change only
  at lap starts), read at each completed lap's first sample. A new stint
  starts where stint or compound changes, unless the compound is the same
  and tyre life goes up by 0 or 1 (a false change, e.g. every lap behind
  the safety car). UNKNOWN matches any compound. A stint's compound is its
  most common known one. A pit stop's lap is the in-lap: the stint's last.
- Track status: runs of equal status along the winner's trace. A window's
  flag is the most serious status overlapping it (red > SC > VSC > yellow >
  green; 4 SC, 5 red, 6/7 VSC, 2 yellow). The field's lap L runs between the
  first crossings of L-1 and L.
- Slow lap: over 107% of the median of the driver's clean laps in the same
  stint (conditions and tyres change between stints); clean = lap 2+, not an
  in- or out-lap, own window green or yellow. A stint without clean laps
  uses all the driver's clean laps.

Only real samples are kept: the two either side of every label change and
lap-1/finish boundary or tyre change, the first and last, and every 200th, so the fixture
stays small. Expected values come from the full data.

Usage (from the repo root):
  uv run --no-project --with numpy --with pandas --with pyarrow \
    python tests/fixtures/race/build.py
"""
import gzip
import json
import os

import numpy as np
import pandas as pd

OUT = os.path.join(os.path.dirname(__file__), "race.json.gz")
SESSIONS = [
    "f1_2025_rd10_r",  # Canada, FastF1: SC finish, three retirements
    "f1_2025_rd1_r",  # Australia, FastF1: wet, lap-1 retirements
    "f1_2026_rd20_r",  # Brazil, OpenF1: formation lap labelled lap 1
    "f1_2026_rd6_r",  # Monaco, FastF1: broken position column
]
EDGE_LAP_FACTOR = 2.0
SLOW_FACTOR = 1.07
RANK = {"green": 0, "yellow": 1, "vsc": 2, "sc": 3, "red": 4}
FLAG = {2: "yellow", 4: "sc", 5: "red", 6: "vsc", 7: "vsc"}


def timeline(t, status):
    i = np.r_[0, np.flatnonzero(np.diff(status) != 0) + 1]
    ends = np.r_[t[i[1:]], t[-1]]
    return [(float(t[a]), float(b), int(status[a])) for a, b in zip(i, ends)]


def window_flag(segs, a, b):
    flags = [FLAG.get(st, "green") for s0, s1, st in segs if s0 < b and s1 > a]
    return max(flags, key=RANK.get, default="green")


def relabel(t, lap, valid, last):
    out = lap.copy()
    s1 = next((v.get("lap_start_time") for v in valid if v["lap_number"] == 1), None)
    finish = None
    if last is not None:
        f = next((v for v in valid if v["lap_number"] == last), None)
        if f and f.get("lap_start_time") is not None and f.get("lap_time") is not None:
            finish = f["lap_start_time"] + f["lap_time"]
    if s1 is not None:
        out[t < s1] = 0
    if last is not None:
        after = (lap > last) if finish is None else ((t >= finish) | (lap > last))
        if s1 is not None:
            after &= t >= s1
        out[after] = last + 1
    return out


def crossings(t, lap, last):
    ends = {}
    i = np.flatnonzero(np.diff(lap) > 0)
    for k in i:
        ends.setdefault(int(lap[k]), (t[k] + t[k + 1]) / 2)

    def duration(l):
        return ends[l] - ends[l - 1] if l in ends and l - 1 in ends else None
    if 1 in ends and 0 not in ends and lap[0] == 1 and duration(2):
        if ends[1] - t[0] <= EDGE_LAP_FACTOR * duration(2):
            ends[0] = t[0]
    final = int(lap[-1])
    if last and final == last and final not in ends and duration(final - 1):
        if t[-1] - ends[final - 1] <= EDGE_LAP_FACTOR * duration(final - 1):
            ends[final] = t[-1]
    return ends


def tyre_stints(lap, st, co, tl, n):
    first = {}
    for i in np.r_[0, np.flatnonzero(np.diff(lap) != 0) + 1]:
        first.setdefault(int(lap[i]), i)
    out, prev = [], None
    for L in range(1, n + 1):
        i = first.get(L, prev)
        if i is None:
            continue
        cur = (int(st[i]), co[i], int(tl[i]))
        if out and prev is not None:
            ps, pc, pt = int(st[prev]), co[prev], int(tl[prev])
            same = pc == cur[1] or "UNKNOWN" in (pc, cur[1])
            if (cur[0] != ps or cur[1] != pc) and not (same and 0 <= cur[2] - pt <= 1):
                out.append({"first": L, "last": L, "life": cur[2], "laps": []})
        if not out:
            out.append({"first": L, "last": L, "life": cur[2], "laps": []})
        out[-1]["last"] = L
        out[-1]["laps"].append(cur[1])
        prev = i
    for x in out:
        known = [c for c in x.pop("laps") if c != "UNKNOWN"]
        # most common, ties to the first seen
        x["compound"] = max(dict.fromkeys(known), key=known.count) if known else "UNKNOWN"
    return out


def keep_mask(t, lap, raw, bounds, tyres):
    keep = np.zeros(len(t), bool)
    keep[[0, -1]] = True
    keep[::200] = True
    for arr in (lap, raw, *tyres):
        i = np.flatnonzero(np.diff(arr) != 0)
        keep[i] = keep[i + 1] = True
    for b in bounds:
        j = np.searchsorted(t, b)
        keep[max(j - 1, 0)] = keep[min(j, len(t) - 1)] = True
    return keep


def main():
    sessions = []
    for base in SESSIONS:
        year = base.split("_")[1]
        df = pd.read_parquet(f"static/data/{year}/{base}.parquet", columns=["session_time", "driver_number", "lap_number", "stint", "compound", "tyre_life", "track_status"])
        meta = json.load(open(f"static/data/{year}/{base}.json"))
        results = {str(r["driver"]): r for r in meta["session_results"]}
        drivers, all_ends, times, all_stints = [], {}, {}, {}
        winner = str(int(next(r["driver"] for r in meta["session_results"] if float(r["position"]) == 1)))
        segs = None
        compounds = sorted(df.compound.astype(str).unique())
        errs = []
        for dn, g in df.groupby("driver_number", sort=False):
            dn = str(int(dn))
            g = g.sort_values("session_time", kind="stable")
            t = g.session_time.to_numpy(np.float64)
            raw = g.lap_number.to_numpy(int)
            d = meta["drivers"].get(dn, {})
            valid = [{k: v.get(k) for k in ("lap_number", "lap_time", "lap_start_time")} for v in d.get("valid_laps", [])]
            last = results.get(dn, {}).get("laps") or None
            lap = relabel(t, raw, valid, last)
            ends = crossings(t, lap, last)
            all_ends[dn] = ends
            st = g.stint.to_numpy(int)
            co = g.compound.astype(str).to_numpy()
            tl = g.tyre_life.to_numpy(int)
            code = np.array([compounds.index(c) for c in co])
            ts = g.track_status.to_numpy(int)
            if dn == winner:
                segs = timeline(t, ts)
            all_stints[dn] = tyre_stints(lap, st, co, tl, max(ends, default=0))
            official = {v["lap_number"]: v["lap_time"] for v in valid if v.get("lap_time") is not None}
            lt = {}
            for L in range(1, max(ends, default=0) + 1):
                if L in official:
                    lt[L] = [official[L], "official"]
                    if L in ends and L - 1 in ends:
                        errs.append(abs(ends[L] - ends[L - 1] - official[L]))
                elif L in ends and L - 1 in ends:
                    lt[L] = [round(ends[L] - ends[L - 1], 3), "crossing"]
            times[dn] = lt
            bounds = [v["lap_start_time"] for v in valid if v.get("lap_start_time") is not None]
            keep = keep_mask(t, lap, raw, bounds + [v["lap_start_time"] + v["lap_time"] for v in valid if v.get("lap_start_time") is not None], (st, code, tl, ts))
            drivers.append({
                "driver": dn,
                "abbr": d.get("abbreviation", dn),
                "valid_laps": valid,
                "session_time": [round(float(x), 3) for x in t[keep]],
                "lap_number": [int(x) for x in raw[keep]],
                "stint": [int(x) for x in st[keep]],
                "compound": [int(x) for x in code[keep]],
                "tyre_life": [int(x) for x in tl[keep]],
                "track_status": [int(x) for x in ts[keep]],
            })
        n = max((max(e, default=0) for e in all_ends.values()), default=0)
        order, gaps = [[]], {dn: [None] * (n + 1) for dn in all_ends}
        for L in range(1, n + 1):
            done = sorted((e[L], dn) for dn, e in all_ends.items() if L in e)
            order.append([dn for _, dn in done])
            for tl, dn in done:
                gaps[dn][L] = round(tl - done[0][0], 3)
        first = lambda L: min((e[L] for e in all_ends.values() if L in e), default=None)
        flags = ["green"] + [
            window_flag(segs, first(L - 1), first(L)) if first(L - 1) is not None and first(L) is not None else "green"
            for L in range(1, n + 1)
        ]
        slow = {}
        for dn, lt in times.items():
            e = all_ends[dn]
            pits = {l + k for x in all_stints[dn][:-1] for l in [x["last"]] for k in (0, 1)}
            clean = {L: v[0] for L, v in lt.items() if L >= 2 and L not in pits and L in e and L - 1 in e
                     and window_flag(segs, e[L - 1], e[L]) in ("green", "yellow")}
            overall = float(np.median(list(clean.values()))) if clean else None
            slow[dn] = []
            for x in all_stints[dn]:
                ref = [v for L, v in clean.items() if x["first"] <= L <= x["last"]]
                med = float(np.median(ref)) if ref else overall
                slow[dn] += [L for L, v in lt.items() if x["first"] <= L <= x["last"] and med is not None and v[0] > SLOW_FACTOR * med]
        has_status = any(st != 1 for _, _, st in segs)
        print(f"  status data {has_status}; flags", {f: flags.count(f) for f in RANK if f in flags}, "; slow laps", sum(map(len, slow.values())), "of", sum(map(len, times.values())))
        by_road = sorted(all_ends, key=lambda dn: (-max((l for l in all_ends[dn] if l >= 1), default=0), all_ends[dn].get(max(all_ends[dn], default=0), 0)))
        classified = [str(r["driver"]) for r in sorted(meta["session_results"], key=lambda r: float(r["position"]))]
        abbr = {x["driver"]: x["abbr"] for x in drivers}
        e = np.array(errs)
        print(f"{base}: {n} laps, crossing vs official |err| median {np.median(e):.3f} p95 {np.percentile(e, 95):.3f} max {e.max():.3f} (n={len(e)})")
        print("  by road:   ", " ".join(abbr[x] for x in by_road))
        print("  classified:", " ".join(abbr.get(x, x) for x in classified if x in abbr))
        for dn in list(all_stints)[:3] + [x for x in all_stints if len(all_stints[x]) > 4]:
            print(f"  {abbr[dn]} stints:", " ".join(f"{x['compound'][:1]}{x['first']}-{x['last']}({x['life']})" for x in all_stints[dn]))
        sessions.append({
            "session": base,
            "session_info": {"session_name": meta["session_info"]["session_name"]},
            "session_results": [{k: r.get(k) for k in ("driver", "position", "laps", "status")} for r in meta["session_results"]],
            "compounds": compounds,
            "drivers": drivers,
            "expected": {
                "stints": all_stints,
                "has_status": has_status,
                "flags": flags,
                "slow": slow,
                "ends": {dn: {str(l): round(float(v), 3) for l, v in sorted(e.items())} for dn, e in all_ends.items()},
                "lap_times": {dn: {str(l): v for l, v in lt.items()} for dn, lt in times.items()},
                "order": order,
                "gaps": gaps,
            },
        })
    with gzip.open(OUT, "wt") as f:
        json.dump({"sessions": sessions}, f, separators=(",", ":"))
    print(f"wrote {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
