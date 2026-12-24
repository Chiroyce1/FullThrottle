"""
Check saved sessions against the official results, OpenF1 and themselves.

Reads each session's JSON and Parquet and lists what doesn't add up. It never
changes a file. Two kinds of finding:

  wrong  disagrees with the official record, contradicts itself or is impossible
  look   two sources disagree and neither is official, or something is missing

A source that can't be reached is listed as not checked, never as fine.
Speed, throttle and GPS have no second source: only holes, frozen readings
and impossible values are caught.

Usage:
  python check_data.py 2026                          # a season in static/data
  python check_data.py 2026 --round 23 --session r
  python check_data.py 2025 2026 --data-dir DIR --cache DIR --report FILE
Exits 1 if anything is wrong.
"""

import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict, namedtuple
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from statistics import median

import pandas as pd
import pyarrow.parquet as pq

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from enrichments.official import ENDPOINTS, lap_seconds
from enrichments.timing import parse_date
from openf1.client import OpenF1Client
from openf1.constants import JOLPICA_BASE, OPENF1_BASE, get_session_code
from openf1.stints import align_to_pit_stops

NAME = re.compile(r"f1_(\d+)_rd(\d+)_([a-z0-9]+)\.json$")
RACES = ("r", "s")
# Lap times agree to the millisecond; lap starts carry each feed's own jitter.
LAP_TIME_TOLERANCE = 0.0015
START_TOLERANCE = 1.0
ODD_LAP_TOLERANCE = 2.0  # for one or two laps on their own
MAX_SPEED = 380
HOLE_SECONDS = 10
FROZEN_SECONDS = 1  # no moving car repeats itself exactly for this long
FROZEN_SHARE = 0.05
RED_FLAG = 5
STATIONARY = 2.0  # a stop this much quicker than the usual one never stopped

Finding = namedtuple("Finding", "session level check driver detail")


class Sources:
    """Jolpica and OpenF1, each answer kept in `cache` if there is one."""

    def __init__(self, cache=None):
        self.cache = cache
        self.client = OpenF1Client(request_delay=2.1)  # OpenF1 allows 30 a minute

    def _get(self, name, url, params):
        path = self.cache and os.path.join(self.cache, name)
        if path and os.path.exists(path):
            with open(path) as f:
                return json.load(f)
        data = self.client.get(url, params=params)
        if path and data is not None:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path + ".part", "w") as f:
                json.dump(data, f)
            os.replace(path + ".part", path)
        return data

    def jolpica(self, year, round_num, what):
        """Every page of one table's race objects, or None if it can't be read."""
        races, offset, total = [], 0, 1
        while offset < total:
            page = self._get(
                f"jolpica/{year}_{round_num}_{what}_{offset}.json",
                f"{JOLPICA_BASE}/{year}/{round_num}/{what}.json",
                {"limit": 100, "offset": offset},
            )
            if not page:
                return None
            total = int(page["MRData"]["total"])
            races += page["MRData"]["RaceTable"]["Races"]
            offset += 100
        return races

    def openf1(self, session_key, what):
        """OpenF1's rows, or None if there are none or it can't be read."""
        return self._get(f"openf1/{session_key}_{what}.json", f"{OPENF1_BASE}/{what}", {"session_key": session_key}) or None

    def openf1_session(self, year, code, on):
        """The OpenF1 session with this code on the weekend ending `on`. FastF1 files
        carry the race's date for every session, OpenF1 ones their own."""
        for s in self._get(f"openf1/sessions_{year}.json", f"{OPENF1_BASE}/sessions", {"year": year}) or []:
            day = parse_date(s["date_start"]).date()
            if get_session_code(s) == code and on - timedelta(days=3) <= day <= on + timedelta(days=1):
                return s
        return None


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def ranges(laps):
    """[1, 2, 3, 7] as '1-3, 7'."""
    out = []
    for lap in sorted(laps):
        if out and lap == out[-1][1] + 1:
            out[-1][1] = lap
        else:
            out.append([lap, lap])
    return ", ".join(f"{a}-{b}" if b > a else str(a) for a, b in out)


def known(compound):
    text = str(compound or "").upper()
    return None if text in ("", "NONE", "NAN", "UNKNOWN", "TEST_UNKNOWN") else text


class Session:
    """One saved session and what's needed to judge it."""

    def __init__(self, path, sources):
        self.name = os.path.basename(path)[: -len(".json")]
        year, round_num, self.code = NAME.search(path).groups()
        self.year, self.round = int(year), int(round_num)
        self.sources = sources
        self.findings, self.unchecked = [], []
        with open(path) as f:
            self.meta = json.load(f)
        self.drivers = self.meta.get("drivers") or {}
        self.valid = {n: {l["lap_number"]: l for l in d.get("valid_laps") or []} for n, d in self.drivers.items()}
        parquet = path[: -len(".json")] + ".parquet"
        self.samples = pq.read_table(parquet).to_pandas() if os.path.exists(parquet) else None
        if self.samples is not None:
            # The last sample of each lap: older files label the grid as lap 1.
            on_track = self.samples[self.samples["lap_number"] > 0]
            self.laps = on_track.groupby(["driver_number", "lap_number"]).agg(
                start=("session_time", "first"), compound=("compound", "last"), tyre_life=("tyre_life", "last"),
                position=("position", "last"), red=("track_status", lambda s: bool((s == RED_FLAG).any())),
            )

    def code_of(self, num):
        return (self.drivers.get(str(num)) or {}).get("abbreviation") or f"#{num}"

    def names(self, nums):
        return ", ".join(self.code_of(n) for n in nums) if len(nums) <= 4 else f"{len(nums)} drivers"

    def add(self, level, check, num, detail):
        self.findings.append(Finding(self.name, level, check, self.code_of(num) if num is not None else "", detail))

    def driver_laps(self, num):
        """{lap: row} from the Parquet."""
        if int(num) not in self.laps.index.get_level_values(0):
            return {}
        return {int(lap): row for lap, row in self.laps.loc[int(num)].iterrows()}

    def starts(self, num):
        """{lap: when it started}, from the JSON or, in files without it, the Parquet.
        Lap 1 is left out: files disagree on when it starts."""
        rows = self.driver_laps(num) if self.samples is not None else {}
        out = {}
        for lap, mine in self.valid[num].items():
            at = mine.get("lap_start_time")
            if at is None and lap in rows:
                at = float(rows[lap]["start"])
            if at is not None and lap > 1:
                out[lap] = at
        return out


def check_classification(s):
    """Positions, grid and results against each other."""
    results = s.meta.get("session_results") or []
    if not results and not s.code.startswith("fp"):  # practice has no result
        s.add("look" if s.code not in ENDPOINTS else "wrong", "no results", None, "session_results is empty")
    for r in results:
        d = s.drivers.get(str(r["driver"]))
        if d and s.code in ENDPOINTS and (d.get("pos") or 0) > 0 and number(r.get("position")) != d["pos"]:
            s.add("wrong", "position", r["driver"], f"P{d['pos']} in drivers, P{r.get('position')} in results")
    if s.code in RACES:
        blank = [n for n, d in s.drivers.items() if d.get("grid") is None or d["grid"] < 0]
        if blank:
            s.add("wrong", "grid", None, f"no grid slot for {len(blank)} of {len(s.drivers)} drivers")
    for num, d in s.drivers.items():
        if not d.get("team"):
            s.add("wrong", "team", num, "no team")


def check_official(s):
    """Results, grid, laps and qualifying times against Jolpica."""
    if s.code not in ENDPOINTS:
        return
    what, key = ENDPOINTS[s.code]
    races = s.sources.jolpica(s.year, s.round, what)
    if not races:
        s.unchecked.append("official results")
        return
    ours = {str(r["driver"]): r for r in s.meta.get("session_results") or []}
    # Some sessions have no times at all in the official table.
    timed = s.code == "q" and any(res.get("Q1") for res in races[0][key])
    if s.code == "q" and not timed:
        s.unchecked.append("official qualifying times")
    for res in races[0][key]:
        num = str(res["number"])
        if num not in s.drivers:
            # Jolpica lists the car's permanent number, so match the name too.
            num = next((n for n, d in s.drivers.items() if d.get("abbreviation") == res["Driver"].get("code")), None)
        if num is None:
            s.add("look", "driver missing", None, f"{res['Driver'].get('code')} is in the official results only")
            continue
        mine, d = ours.get(num, {}), s.drivers[num]
        pairs = [("position", mine.get("position"), res["position"]), ("points", mine.get("points"), res.get("points")),
                 ("laps", mine.get("laps"), res.get("laps")), ("grid", d.get("grid"), res.get("grid"))]
        for field, a, b in pairs:
            if b is None or (field == "grid" and (d.get("grid") is None or d["grid"] < 0)):
                continue  # not in this table, or already reported as missing
            if number(a) != number(b):
                s.add("wrong", field, num, f"{a}, officially {b}")
        for q in ("Q1", "Q2", "Q3"):
            if not timed:
                break
            a, b = ((s.meta.get("qualifying") or {}).get(num) or {}).get(q.lower()), lap_seconds(res.get(q))
            if (a is None) != (b is None) or (a is not None and abs(a - b) >= LAP_TIME_TOLERANCE):
                s.add("wrong", "qualifying time", num, f"{q} {a}, officially {b}")


def official_laps(s):
    """{driver number: {lap: (seconds, position)}} for a race, or None."""
    races = s.sources.jolpica(s.year, s.round, "laps") if s.code == "r" else None
    results = s.sources.jolpica(s.year, s.round, "results") if races else None
    if not races or not results:
        return None
    codes = {d.get("abbreviation"): n for n, d in s.drivers.items()}
    who = {r["Driver"]["driverId"]: codes.get(r["Driver"].get("code")) for r in results[0]["Results"]}
    out = defaultdict(dict)
    for race in races:
        for lap in race["Laps"]:
            for t in lap["Timings"]:
                num = who.get(t["driverId"])
                if num and t.get("time"):
                    out[num][int(lap["number"])] = (lap_seconds(t["time"]), int(t["position"]))
    return out


def check_lap_times(s, official):
    """Lap times, and each lap's place on the race clock, against the official chart."""
    if official is None:
        if s.code == "r":
            s.unchecked.append("official lap times")
        return
    offsets = {}
    for num, laps in official.items():
        for lap, mine in s.valid[num].items():
            if lap in laps and mine.get("lap_time") and abs(mine["lap_time"] - laps[lap][0]) >= START_TOLERANCE:
                s.add("wrong", "lap time", num, f"lap {lap} is {mine['lap_time']:.3f}, officially {laps[lap][0]:.3f}")
        clock, theirs = 0.0, {}
        for lap in range(1, max(laps) + 1):
            theirs[lap] = clock
            if lap not in laps:
                break
            clock += laps[lap][0]
        offsets[num] = {l: at - theirs[l] for l, at in s.starts(num).items() if l in theirs}
    report_offsets(s, offsets, "official lap chart")


def report_offsets(s, offsets, source):
    """`offsets`: {driver: {lap: our start minus theirs}}. One constant fits a sound session."""
    every = [o for laps in offsets.values() for o in laps.values()]
    if not every:
        s.unchecked.append(f"lap starts against {source}")
        return
    base = median(every)
    for num, laps in offsets.items():
        off = {l: o - base for l, o in laps.items() if abs(o - base) >= START_TOLERANCE}
        if len(off) > 2 or any(abs(o) >= ODD_LAP_TOLERANCE for o in off.values()):
            s.add("wrong" if len(off) > 2 else "look", "lap start", num,
                  f"laps {ranges(off)} start {median(off.values()):+.1f} s off the {source}")


def check_positions(s, official):
    """The Parquet's position on each lap. FastF1's is the order at the line; OpenF1's
    changes live, so there it isn't comparable."""
    if official is None or s.samples is None or s.samples["session_time"].min() < 0:
        return
    swapped = {}
    for num, laps in official.items():
        rows = s.driver_laps(num)
        wrong = [l for l, (_, pos) in laps.items() if l in rows and rows[l]["position"] not in (0, pos)]
        if len(wrong) > 2:
            s.add("wrong", "running position", num, f"laps {ranges(wrong)} differ from the official chart")
        elif wrong:
            swapped[num] = wrong
    if swapped:
        # Two cars crossing the line together can swap on a lap or two.
        s.add("look", "running position", None, f"{s.names(swapped)}: laps {ranges(set().union(*swapped.values()))} differ from the official chart")


def official_stops(s):
    """{driver number: {lap pitted on: seconds in the pit lane}}, or None."""
    races = s.sources.jolpica(s.year, s.round, "pitstops") if s.code == "r" else None
    results = s.sources.jolpica(s.year, s.round, "results") if races else None
    if not races or not results:
        return None
    codes = {d.get("abbreviation"): n for n, d in s.drivers.items()}
    who = {r["Driver"]["driverId"]: codes.get(r["Driver"].get("code")) for r in results[0]["Results"]}
    out = defaultdict(dict)
    for race in races:
        for p in race["PitStops"]:
            if who.get(p["driverId"]):
                out[who[p["driverId"]]][int(p["lap"])] = lap_seconds(p.get("duration"))
    return out


def check_tyres(s, openf1):
    """Every tyre change has a stop, every stop changes tyres, and compounds match OpenF1."""
    if s.samples is None:
        return
    stops = official_stops(s)
    if s.code == "r" and stops is None:
        s.unchecked.append("official pit stops")
    stints = {}
    if openf1 and openf1["stints"]:
        frame = pd.DataFrame(openf1["stints"]).dropna(subset=["lap_start", "lap_end"])
        if s.code in RACES and openf1["pit"]:
            frame = align_to_pit_stops(frame, pd.DataFrame(openf1["pit"]), pd.DataFrame(openf1["laps"] or []))
        for row in frame.sort_values("stint_number").itertuples():
            for lap in range(int(row.lap_start), int(row.lap_end) + 1):
                stints.setdefault(str(row.driver_number), {})[lap] = known(row.compound)

    usual = median([t for laps in (stops or {}).values() for t in laps.values() if t] or [0])
    blank, ageless, unchanged = defaultdict(list), defaultdict(list), {}
    for num in s.drivers:
        rows = s.driver_laps(num)
        # A car's last lap can be the run back after the flag, or a stop to retire.
        last = max(s.valid[num] or rows or [0])
        rows = {l: r for l, r in rows.items() if l <= last}
        missing = [l for l, r in rows.items() if not known(r["compound"])]
        if missing:
            theirs = {stints.get(num, {}).get(l) for l in missing} - {None}
            blank[ranges(missing) + (f" (OpenF1 says {', '.join(sorted(theirs))})" if theirs else "")].append(num)
        no_age = [l for l, r in rows.items() if known(r["compound"]) and not r["tyre_life"]]
        if no_age:
            ageless[ranges(no_age)].append(num)

        runs, unexplained, kept = [], [], []  # runs: laps on one set, [compound, [laps]]
        for lap, row in sorted(rows.items()):
            compound, prev = known(row["compound"]), rows.get(lap - 1)
            before = known(prev["compound"]) if prev is not None else None
            # An age of 0 is unknown, so it can't show a change.
            older = prev is not None and (row["tyre_life"] > prev["tyre_life"] or not row["tyre_life"] or not prev["tyre_life"])
            changed = not (older and compound == before)
            if changed:
                runs.append([compound, []])
            runs[-1][1].append(lap)
            # Tyres can be changed on the grid under a red flag.
            if s.code != "r" or stops is None or not compound or not before or row["red"] or prev["red"]:
                continue
            stopped = lap - 1 in stops[num]
            if changed and not stopped:
                unexplained.append(f"{before} to {compound} on lap {lap}")
            elif stopped and not changed and row["tyre_life"] and prev["tyre_life"]:
                kept.append(lap - 1)
        if unexplained:
            s.add("wrong", "tyre change without a stop", num, f"{', '.join(unexplained)}; official stops: {ranges(stops[num]) or 'none'}")
        if kept and unexplained:
            s.add("wrong", "stop without a tyre change", num, f"laps {ranges(kept)}")
        elif kept:
            unchanged[num] = kept

        for compound, laps in runs:
            theirs = Counter(stints.get(num, {}).get(l) for l in laps if stints.get(num, {}).get(l))
            if compound and theirs and theirs.most_common(1)[0][0] != compound and len(laps) > 1:
                s.add("look", "compound", num, f"laps {ranges(laps)} are {compound}, OpenF1 says {theirs.most_common(1)[0][0]}")
        for lap, mine in s.valid[num].items():
            if lap in rows and known(mine.get("compound")) != known(rows[lap]["compound"]):
                s.add("wrong", "JSON and Parquet differ", num, f"lap {lap} tyre: {mine.get('compound')} and {rows[lap]['compound']}")
                break
    # Drive-throughs are quick, and a safety car can lead the whole field through the pits.
    crowd = Counter(l for laps in unchanged.values() for l in laps)
    for num, laps in unchanged.items():
        laps = [l for l in laps if crowd[l] <= 4 and not (stops[num][l] and stops[num][l] < usual - STATIONARY)]
        if laps:
            s.add("look", "stop without a tyre change", num, f"laps {', '.join(f'{l} ({stops[num][l] or 0:.0f} s, usually {usual:.0f})' for l in laps)}")
    for check, groups in (("no compound", blank), ("no tyre age", ageless)):
        for laps, nums in groups.items():
            s.add("look", check, None, f"laps {laps}: {s.names(nums)}")
    if not stints:
        s.unchecked.append("compounds against OpenF1")


def check_openf1_clock(s, official, openf1):
    """Each driver's lap starts against OpenF1's, where there's no official lap chart."""
    if official is not None:
        return
    if not openf1 or not openf1["laps"]:
        s.unchecked.append("lap starts against OpenF1")
        return
    offsets, ours = defaultdict(dict), {num: s.starts(num) for num in s.drivers}
    for lap in openf1["laps"]:
        num, n = str(lap["driver_number"]), lap["lap_number"]
        if lap.get("date_start") and n in ours.get(num, {}):
            offsets[num][n] = ours[num][n] - parse_date(lap["date_start"]).timestamp()
    report_offsets(s, offsets, "OpenF1 clock")


def check_laps(s):
    """Laps against their own sectors, and the JSON's clock against the Parquet's."""
    for num, laps in s.valid.items():
        off = [l for l, m in laps.items() if all(m.get(k) for k in ("lap_time", "sector1", "sector2", "sector3"))
               and abs(m["sector1"] + m["sector2"] + m["sector3"] - m["lap_time"]) > 0.05]
        if off:
            s.add("look", "sectors", num, f"laps {ranges(off)} don't add up to the lap time")
        if s.samples is None:
            continue
        rows = s.driver_laps(num)
        late = [l for l, m in laps.items() if l > 1 and l in rows and m.get("lap_start_time") is not None
                and abs(rows[l]["start"] - m["lap_start_time"]) > 2]
        if late:
            s.add("wrong", "JSON and Parquet differ", num, f"laps {ranges(late)} start at different times")


def check_samples(s):
    """Holes and impossible values in the telemetry."""
    if s.samples is None:
        s.add("wrong", "no telemetry", None, "no Parquet file")
        return
    present = set(s.samples["driver_number"].astype(int))
    started = {str(r["driver"]) for r in s.meta.get("session_results") or [] if (r.get("laps") or 0) > 0}
    for num in s.drivers:
        if int(num) not in present:
            s.add("wrong" if num in started else "look", "no telemetry", num, "no samples")
    frozen = {"speed and RPM": {}, "GPS": {}}
    for num, t in s.samples[s.samples["lap_number"] > 0].groupby("driver_number"):
        t = t.sort_values("session_time", kind="stable")
        fast = t[t["speed"] > MAX_SPEED]
        if len(fast):
            s.add("wrong", "speed", num, f"{int(fast['speed'].max())} km/h on laps {ranges(set(fast['lap_number'].astype(int)))}")
        gap = t["session_time"].diff()
        moving = (t["speed"] > 50) & (t["speed"].shift() > 50)
        holes = t[(gap > HOLE_SECONDS) & moving]
        if len(holes):
            s.add("look", "hole", num, f"samples missing on laps {ranges(set(holes['lap_number'].astype(int)))}, up to {gap[holes.index].max():.0f} s")
        # A timed lap that never gets going is a speed stuck at 0, not a parked car.
        timed = t["lap_number"].isin([l for l, m in s.valid.get(str(num), {}).items() if m.get("lap_time")])
        driving = (t["speed"] > 50) | (timed & (t.groupby("lap_number")["speed"].transform("max") <= 50))
        for what, columns in (("speed and RPM", ["speed", "rpm"]), ("GPS", ["x", "y"])):
            run = (t[columns] != t[columns].shift()).any(axis=1).cumsum()
            clock = t["session_time"].groupby(run)
            stuck = driving & (clock.transform("max") - clock.transform("min") >= FROZEN_SECONDS)
            if stuck.sum() > FROZEN_SHARE * driving.sum():
                frozen[what][num] = (stuck.sum() / driving.sum(), set(t["lap_number"][stuck].astype(int)))
    for what, cars in frozen.items():
        if cars:
            shares = [share for share, _ in cars.values()]
            s.add("wrong", f"frozen {what}", None, f"{s.names(cars)}: {100 * median(shares):.0f}% of driving (worst car {100 * max(shares):.0f}%), laps {ranges(set.union(*(laps for _, laps in cars.values())))}")


def together(findings):
    """The same finding for more than four drivers, as one."""
    groups = defaultdict(list)
    for f in findings:
        groups[(f.level, f.check, f.detail)].append(f)
    out = []
    for same in groups.values():
        out += same if len(same) <= 4 else [same[0]._replace(driver=f"{len(same)} drivers")]
    return out


def check_session(path, cache=None):
    """(name, findings, not checked) for one session JSON and its Parquet."""
    s = Session(path, Sources(cache))
    found = s.sources.openf1_session(s.year, s.code, date.fromisoformat(s.meta["session_info"]["date"][:10]))
    openf1 = found and {
        what: s.sources.openf1(found["session_key"], what) if what != "pit" or s.code in RACES else None
        for what in ("stints", "laps", "pit")
    }
    official = official_laps(s)
    check_classification(s)
    check_official(s)
    check_laps(s)
    check_lap_times(s, official)
    check_openf1_clock(s, official, openf1)
    check_samples(s)
    check_positions(s, official)
    check_tyres(s, openf1)
    return s.name, together(s.findings), s.unchecked


def order(name):
    year, round_num, code = NAME.search(name + ".json").groups()
    return int(year), int(round_num), code


def report(checked):
    """The findings as Markdown: a count by kind, then every session's list."""
    findings = [f for _, found, _ in checked for f in found]
    lines = ["# Data check", "", f"{len(checked)} sessions, {sum(not found for _, found, _ in checked)} with nothing to report.", "",
             "| Check | Wrong | Look | Sessions |", "|---|---|---|---|"]
    kinds = Counter(f.check for f in findings)
    for check, _ in kinds.most_common():
        of = [f for f in findings if f.check == check]
        lines.append(f"| {check} | {sum(f.level == 'wrong' for f in of)} | {sum(f.level == 'look' for f in of)} | {len({f.session for f in of})} |")
    for name, found, _ in checked:
        if found:
            lines += ["", f"## {name}", ""]
            lines += [f"- **{f.level}** {f.check}: {f.driver + ' ' if f.driver else ''}{f.detail}" for f in sorted(found, key=lambda f: (f.level != "wrong", f.check))]
    missed = defaultdict(list)
    for name, _, unchecked in checked:
        for what in unchecked:
            missed[what].append(name)
    if missed:
        lines += ["", "## Not checked", ""] + [f"- {what}: {', '.join(names)}" for what, names in sorted(missed.items())]
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description="Check saved sessions. Changes nothing.")
    parser.add_argument("years", nargs="+", type=int)
    parser.add_argument("--round", dest="rounds", action="append", type=int)
    parser.add_argument("--session", dest="sessions", action="append")
    parser.add_argument("--data-dir", default=os.path.join(HERE, "..", "static", "data"))
    parser.add_argument("--cache", help="Keep and reuse the official and OpenF1 answers here.")
    parser.add_argument("--report", help="Write the list here instead of printing it.")
    parser.add_argument("--jobs", type=int, default=1, help="Sessions at once. Only with a filled --cache: OpenF1 limits requests.")
    args = parser.parse_args()

    paths = []
    for year in args.years:
        folder = os.path.join(args.data_dir, str(year))
        for fname in os.listdir(folder):
            m = NAME.match(fname)  # not pre-season tests or the season file
            if m and (not args.rounds or int(m.group(2)) in args.rounds) and (not args.sessions or m.group(3) in args.sessions):
                paths.append(os.path.join(folder, fname))
    with ProcessPoolExecutor(args.jobs) as pool:
        checked = sorted(pool.map(check_session, paths, [args.cache] * len(paths)), key=lambda c: order(c[0]))

    text = report(checked)
    if args.report:
        with open(args.report, "w") as f:
            f.write(text)
    else:
        print(text)
    wrong = sum(f.level == "wrong" for _, found, _ in checked for f in found)
    print(f"{len(checked)} sessions checked: {wrong} wrong, {sum(len(found) for _, found, _ in checked) - wrong} to look at")
    sys.exit(1 if wrong else 0)


if __name__ == "__main__":
    main()
