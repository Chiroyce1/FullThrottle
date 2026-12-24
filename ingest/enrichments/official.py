"""Official results from Jolpica (Ergast): classification and grid.

Jolpica publishes results a few hours after a session, so an ingest that
runs straight after it can save an empty classification. Backfill re-runs
this until the results are there.
"""
from openf1.constants import JOLPICA_BASE
from openf1.formatter import build_classification

ENDPOINTS = {"r": ("results", "Results"), "s": ("sprint", "SprintResults"), "q": ("qualifying", "QualifyingResults")}


def fetch_official_results(client, year, round_id, session_code) -> list:
    """Jolpica's result rows for a race, sprint or qualifying session; [] if not published yet."""
    endpoint = ENDPOINTS.get(session_code)
    if not endpoint:
        return []
    try:
        resp = client.get(f"{JOLPICA_BASE}/{year}/{round_id}/{endpoint[0]}.json")
        races = (resp or {}).get("MRData", {}).get("RaceTable", {}).get("Races", [])
        return races[0].get(endpoint[1], []) if races else []
    except Exception as err:
        print(f"Jolpica query failed: {err}")
        return []


def lap_seconds(text) -> float | None:
    """Jolpica's "1:26.745" as 86.745; None when blank."""
    if not text:
        return None
    try:
        minutes, seconds = text.split(":") if ":" in text else ("0", text)
        return round(int(minutes) * 60 + float(seconds), 3)
    except ValueError:
        return None


def add_official_results(meta: dict, results: list) -> bool:
    """Fills a missing classification, each driver's grid and finishing position,
    and qualifying's Q1/Q2/Q3 times. False if no results."""
    if not results:
        return False
    # An existing classification (FastF1's format, "13.0") keeps its details but
    # takes the official order, so it agrees with the drivers' positions below.
    if not meta.get("session_results"):
        meta["session_results"] = build_classification(results)
    else:
        official = {str(res.get("number")): res.get("position") for res in results}
        for row in meta["session_results"]:
            if official.get(row["driver"]):
                row["position"] = str(float(official[row["driver"]]))
        meta["session_results"].sort(key=lambda row: float(row.get("position") or "inf"))
    if "Q1" in results[0] and not meta.get("qualifying"):
        meta["qualifying"] = {
            str(res.get("number")): {k.lower(): lap_seconds(res.get(k)) for k in ("Q1", "Q2", "Q3")}
            for res in results
        }
    drivers = meta.get("drivers", {})
    for res in results:
        d = drivers.get(str(res.get("number")))
        if not d:
            continue
        try:
            d["pos"] = int(res.get("position"))
            if "grid" in res:
                d["grid"] = int(res["grid"])
        except (TypeError, ValueError):
            pass
    return True
