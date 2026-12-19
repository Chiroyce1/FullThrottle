"""
Timing details from OpenF1 that the session JSON didn't keep:

- valid_laps[].mini_sectors: the timing screen's mini-sector colours, one
  string per sector, one character per mini-sector: P purple, G green,
  Y yellow, L pit lane, - no data.
- valid_laps[].deleted: true for laps whose time race control deleted
  (track limits), unless it was reinstated.
- session_info.qualifying_phases: when Q1/Q2/Q3 (or SQ1-3) started and
  finished, in session seconds, for qualifying sessions.

The inputs are the raw OpenF1 `laps` and `race_control` lists, so the
ingest passes what it already fetched and the backfill fetches them.
"""

import re
from datetime import datetime, timedelta

SEGMENT_CODES = {2048: "Y", 2049: "G", 2051: "P", 2064: "L"}

# "CAR 27 (HUL) TIME 1:25.196 DELETED - TRACK LIMITS AT TURN 16 LAP 9 18:30:43"
# "CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 1 LAP 4 18:08:25"
# "CAR 27 (HUL) LAP 4 WILL BE REINSTATED"
CAR = re.compile(r"\bCAR (\d+)\b")
TIME = re.compile(r"\bTIME (\d+):(\d{2}\.\d{3})\b")
LAP = re.compile(r"\bLAP (\d+)\b")
CLOCK = re.compile(r"\b(\d{2}):(\d{2}):(\d{2})\b")
TOLERANCE = 5e-4


def parse_date(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def mini_sectors(lap: dict) -> list | None:
    """['GGPGG', 'GGGGGPGGG', ...] from an OpenF1 lap, or None without data."""
    sectors = [lap.get(f"segments_sector_{i}") for i in (1, 2, 3)]
    if not any(sectors):
        return None
    return ["".join(SEGMENT_CODES.get(code, "-") for code in (s or [])) for s in sectors]


def _gmt_offset(value) -> timedelta:
    """OpenF1's gmt_offset, '04:00:00' or '-05:00:00'."""
    if not value:
        return timedelta(0)
    sign = -1 if str(value).startswith("-") else 1
    h, m, s = (int(x) for x in str(value).lstrip("+-").split(":"))
    return sign * timedelta(hours=h, minutes=m, seconds=s)


def _lap_at(driver_laps: list, when: datetime) -> dict | None:
    """The lap under way at `when`: the latest one to have started by then.

    OpenF1 durations can overlap the next lap (a slow lap's end is late),
    so the start of the next lap wins.
    """
    started = [l for l in driver_laps if l.get("date_start") and parse_date(l["date_start"]) <= when]
    return max(started, key=lambda l: parse_date(l["date_start"]), default=None)


def deleted_laps(laps_raw: list, race_control_raw: list, gmt_offset=None) -> set:
    """{(driver_number, lap_number)} of laps deleted and not reinstated.

    A message names the lap time when there is one: that finds the lap.
    Otherwise the local clock time of the infringement does. The message's
    own "LAP n" counts laps differently from OpenF1, so it only pairs a
    reinstatement with its deletion.
    """
    by_driver: dict = {}
    for lap in laps_raw:
        by_driver.setdefault(lap.get("driver_number"), []).append(lap)
    offset = _gmt_offset(gmt_offset)

    deleted: dict = {}  # (car, message lap) -> (car, OpenF1 lap)
    for msg in sorted(race_control_raw, key=lambda m: m.get("date") or ""):
        text = (msg.get("message") or "").upper()
        car = CAR.search(text)
        if not car:
            continue
        number = int(car.group(1))
        lap_ref = LAP.search(text)
        key = (number, int(lap_ref.group(1)) if lap_ref else None)
        laps = by_driver.get(number, [])

        if "REINSTATED" in text:
            time = TIME.search(text)
            if time:
                seconds = int(time.group(1)) * 60 + float(time.group(2))
                for k, (_, n) in list(deleted.items()):
                    lap = next((l for l in laps if l.get("lap_number") == n), None)
                    if k[0] == number and lap and abs((lap.get("lap_duration") or 0) - seconds) < TOLERANCE:
                        del deleted[k]
            else:
                deleted.pop(key, None)
            continue
        if "DELETED" not in text:
            continue

        lap = None
        time = TIME.search(text)
        if time:
            seconds = int(time.group(1)) * 60 + float(time.group(2))
            lap = next((l for l in laps if l.get("lap_duration") and abs(l["lap_duration"] - seconds) < TOLERANCE), None)
        else:
            clock = CLOCK.search(text)
            if clock and msg.get("date"):
                sent = parse_date(msg["date"])
                local = sent + offset
                at = local.replace(hour=int(clock.group(1)), minute=int(clock.group(2)), second=int(clock.group(3)), microsecond=0)
                if at > local:  # infringement before midnight, message after
                    at -= timedelta(days=1)
                lap = _lap_at(laps, at - offset)
        if lap:
            deleted[key] = (number, lap["lap_number"])
    return set(deleted.values())


def qualifying_phases(race_control_raw: list, session_start: datetime) -> list:
    """[{phase, start, end}] in session seconds: first start, last finish.

    Some sessions leave Q1's status messages untagged (Melbourne 2026): an
    untagged message belongs to the phase under way, and a start after that
    phase finished opens the next one.
    """
    phases: dict = {}
    current, finished = 1, False
    for msg in sorted(race_control_raw, key=lambda m: m.get("date") or ""):
        tagged = msg.get("qualifying_phase")
        text = (msg.get("message") or "").upper()
        if tagged:
            if int(tagged) != current:
                current, finished = int(tagged), False
        if msg.get("category") != "SessionStatus" or not msg.get("date"):
            continue
        if not tagged and "STARTED" in text and finished:
            current, finished = current + 1, False
        t = round((parse_date(msg["date"]) - session_start).total_seconds(), 3)
        entry = phases.setdefault(current, {"phase": current, "start": None, "end": None})
        if "STARTED" in text and entry["start"] is None:
            entry["start"] = t
        elif "FINISHED" in text:
            entry["end"] = t
            finished = True
    return [phases[p] for p in sorted(phases) if phases[p]["start"] is not None]


def time_base_offset(meta: dict, by_lap: dict, session_start: datetime, telemetry_lap_starts: dict | None = None) -> float:
    """Seconds to add to OpenF1 session times to match the file's own.

    Sessions built with FastF1 count from FastF1's zero, not the session
    start. The median gap between the file's lap starts and OpenF1's gives
    the shift: from the JSON's lap_start_time where it has one, else from
    the telemetry ({(driver, lap): first sample time}).
    """
    gaps = []
    for num, driver in (meta.get("drivers") or {}).items():
        for lap in driver.get("valid_laps") or []:
            key = (int(num), lap.get("lap_number"))
            raw = by_lap.get(key)
            own = lap.get("lap_start_time")
            if own is None and telemetry_lap_starts:
                own = telemetry_lap_starts.get(key)
            if raw and raw.get("date_start") and own is not None:
                gaps.append(own - (parse_date(raw["date_start"]) - session_start).total_seconds())
    if not gaps:
        raise ValueError("no laps to align OpenF1 times with the session's own")
    gaps.sort()
    return gaps[len(gaps) // 2]


def telemetry_lap_starts(parquet) -> dict:
    """{(driver, lap): first sample time} from a session Parquet (path or file)."""
    import pyarrow.parquet as pq

    table = pq.read_table(parquet, columns=["driver_number", "session_time", "lap_number"]).to_pandas()
    table = table[table["lap_number"] > 0]
    firsts = table.groupby(["driver_number", "lap_number"])["session_time"].min()
    return {(int(d), int(l)): float(t) for (d, l), t in firsts.items()}


def add_timing(
    meta: dict,
    laps_raw: list,
    race_control_raw: list,
    session_start: datetime,
    gmt_offset=None,
    lap_starts=None,
    session_code=None,
) -> None:
    """Write mini-sectors, deletions and qualifying phases into `meta`.

    `lap_starts` (from telemetry_lap_starts) is needed only for qualifying
    sessions whose JSON has no lap_start_time, to align the phases.
    """
    by_lap = {(l.get("driver_number"), l.get("lap_number")): l for l in laps_raw}
    deleted = deleted_laps(laps_raw, race_control_raw, gmt_offset)

    for num, driver in (meta.get("drivers") or {}).items():
        for lap in driver.get("valid_laps") or []:
            key = (int(num), lap.get("lap_number"))
            raw = by_lap.get(key)
            minis = mini_sectors(raw) if raw else None
            if minis:
                lap["mini_sectors"] = minis
            else:
                lap.pop("mini_sectors", None)
            if key in deleted:
                lap["deleted"] = True
            else:
                lap.pop("deleted", None)

    info = meta.setdefault("session_info", {})
    # Sessions built with FastF1 have no session_code: the caller passes it.
    if (session_code or info.get("session_code")) in ("q", "sq"):
        has_own = any(
            lap.get("lap_start_time") is not None
            for d in (meta.get("drivers") or {}).values()
            for lap in d.get("valid_laps") or []
        )
        from_telemetry = None if has_own else (lap_starts() if callable(lap_starts) else lap_starts)
        shift = time_base_offset(meta, by_lap, session_start, from_telemetry)
        info["qualifying_phases"] = [
            {**p, "start": round(p["start"] + shift, 3), "end": None if p["end"] is None else round(p["end"] + shift, 3)}
            for p in qualifying_phases(race_control_raw, session_start)
        ]
    enrichments = meta.setdefault("ingest", {}).setdefault("enrichments", [])
    if "timing" not in enrichments:
        enrichments.append("timing")
