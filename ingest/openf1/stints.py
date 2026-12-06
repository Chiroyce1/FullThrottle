"""Tyre stint lookup for a lap, tolerant of OpenF1's provisional stint data."""

import pandas as pd


def _int(value, default: int) -> int:
    return default if value is None or pd.isna(value) else int(value)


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
