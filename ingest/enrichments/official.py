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


def needs_official(meta: dict, session_code: str) -> bool:
    if session_code not in ENDPOINTS:
        return False
    if not meta.get("session_results"):
        return True
    drivers = meta.get("drivers", {}).values()
    return session_code in ("r", "s") and all(not d.get("grid") for d in drivers)


def add_official_results(meta: dict, results: list) -> bool:
    """Fills a missing classification, and each driver's grid and finishing position. False if no results."""
    if not results:
        return False
    # An existing classification (FastF1's format) is kept as it is.
    if not meta.get("session_results"):
        meta["session_results"] = build_classification(results)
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
