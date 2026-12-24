"""Tyre stint lookup for a lap, tolerant of OpenF1's provisional stint data."""

import pandas as pd


def _int(value, default: int) -> int:
    return default if value is None or pd.isna(value) else int(value)


def align_to_pit_stops(stints: pd.DataFrame, pits: pd.DataFrame, laps: pd.DataFrame) -> pd.DataFrame:
    """Moves each driver's stint boundaries to their pit stops.

    OpenF1's stints sometimes switch tyres on the wrong lap (Lawson, Abu Dhabi
    2026: lap 1, but he stopped on lap 22). Its pit records can be wrong too
    (Gasly, Australia 2026: lap 46, really 11), so they're only used when each
    is followed by an out-lap. A driver whose stops and tyre changes don't pair
    up is left alone, such as after a drive-through or a stop to retire.
    """
    if stints.empty or not {"lap_number", "lane_duration"} <= set(pits) or "is_pit_out_lap" not in laps:
        return stints
    # No lane time means it wasn't a stop: Mexico 2026 lists the start that way.
    stops = pits.dropna(subset=["lap_number", "lane_duration"])
    out_laps = laps[laps["is_pit_out_lap"].eq(True)]
    fixed = stints.copy()
    for driver, own in stints.groupby("driver_number"):
        order = own.sort_values("stint_number").index
        stop_laps = sorted(stops.loc[stops["driver_number"] == driver, "lap_number"].astype(int).unique())
        outs = set(out_laps.loc[out_laps["driver_number"] == driver, "lap_number"])
        if len(stop_laps) != len(order) - 1 or not all(lap + 1 in outs for lap in stop_laps):
            continue
        for before, after, lap in zip(order, order[1:], stop_laps):
            fixed.loc[before, "lap_end"] = lap
            fixed.loc[after, "lap_start"] = lap + 1
    return fixed


def stint_for_lap(driver_stints: pd.DataFrame, lap: int) -> tuple[int, str, int]:
    """(stint number, compound, tyre life) for `lap` from one driver's stints.

    Straight after a session OpenF1 can give a stint with no compound or tyre
    age, and an end lap that overlaps the next stint. A blank compound is
    UNKNOWN, a blank age counts as new tyres, and where stints overlap the
    later one wins, since it starts at the pit stop.
    """
    if driver_stints.empty:
        return 1, "UNKNOWN", lap
    match = driver_stints[(driver_stints["lap_start"] <= lap) & (driver_stints["lap_end"] >= lap)]
    if match.empty:
        return 1, "UNKNOWN", lap
    s = match.sort_values("lap_start").iloc[-1]
    compound = s.get("compound")
    compound = "UNKNOWN" if compound is None or pd.isna(compound) else str(compound).upper()
    age_at_start = _int(s.get("tyre_age_at_start"), 0)
    return _int(s.get("stint_number"), 1), compound, age_at_start + lap - _int(s.get("lap_start"), 1) + 1
