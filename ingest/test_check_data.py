import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import json
import tempfile
import unittest

import pandas as pd

from check_data import Finding, check_session, ranges, together

# A cut-down 2026 Abu Dhabi race: real drivers, stop laps, tyres and official
# results, on a made-up clock of 90 s laps over the first 30 laps.
LAPS = 30
DRIVERS = {  # number: (code, team, grid, position, stops {lap: tyre after}, first tyre)
    "1": ("NOR", "McLaren", 7, 1, {}, "SOFT"),
    "30": ("LAW", "Racing Bulls", 16, 2, {22: "MEDIUM"}, "SOFT"),
    "16": ("LEC", "Ferrari", 4, 3, {21: "MEDIUM"}, "SOFT"),
}


def clock(text_seconds):
    return f"{int(text_seconds // 60)}:{text_seconds % 60:06.3f}"


class Fixture:
    """Writes a sound session and the answers its sources would give."""

    def __init__(self, folder):
        self.folder, self.cache = folder, os.path.join(folder, "cache")
        self.tyres = {n: self.stints(d[4], d[5]) for n, d in DRIVERS.items()}
        self.starts = {n: {l: (l - 1) * 90.0 for l in range(1, LAPS + 1)} for n in DRIVERS}
        self.grid = {n: d[2] for n, d in DRIVERS.items()}
        self.results = {n: d[3] for n, d in DRIVERS.items()}
        self.stuck = {}  # {number: speed the car's sensor is stuck at}

    @staticmethod
    def stints(stops, tyre):
        out, age = {}, 0
        for lap in range(1, LAPS + 1):
            age += 1
            out[lap] = (tyre, age)
            if lap in stops:
                tyre, age = stops[lap], 0
        return out

    def save(self, name, data):
        path = os.path.join(self.cache, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            json.dump(data, f)

    def jolpica(self, what, race):
        self.save(f"jolpica/2026_23_{what}_0.json", {"MRData": {"total": "1", "RaceTable": {"Races": [race]}}})

    def check(self, pits=None):
        """`pits`: {code: {lap: seconds in the pit lane}}, by default the real stops."""
        pits = pits or {d[0]: dict.fromkeys(d[4], 20.0) for d in DRIVERS.values()}
        self.jolpica("results", {"Results": [
            {"number": n, "position": str(d[3]), "points": "0", "laps": str(LAPS), "grid": str(d[2]),
             "Driver": {"driverId": d[0].lower(), "code": d[0]}} for n, d in DRIVERS.items()]})
        self.jolpica("laps", {"Laps": [
            {"number": str(l), "Timings": [{"driverId": d[0].lower(), "position": str(i + 1), "time": clock(90)}
                                           for i, d in enumerate(DRIVERS.values())]} for l in range(1, LAPS + 1)]})
        self.jolpica("pitstops", {"PitStops": [{"driverId": d[0].lower(), "lap": str(l), "duration": str(seconds)}
                                                for d in DRIVERS.values() for l, seconds in pits.get(d[0], {}).items()]})
        self.save("openf1/sessions_2026.json", [])

        meta = {
            "session_info": {"date": "2026-12-06"},
            "drivers": {n: {"abbreviation": d[0], "team": d[1], "grid": self.grid[n], "pos": self.results[n], "valid_laps": [
                {"lap_number": l, "lap_time": 90.0, "lap_start_time": self.starts[n][l], "compound": self.tyres[n][l][0]}
                for l in range(1, LAPS + 1)]} for n, d in DRIVERS.items()},
            "session_results": [{"driver": n, "position": f"{p}.0", "points": 0.0, "laps": LAPS} for n, p in self.results.items()],
        }
        path = os.path.join(self.folder, "f1_2026_rd23_r.json")
        with open(path, "w") as f:
            json.dump(meta, f)
        rows = [{"driver_number": int(n), "lap_number": l, "session_time": self.starts[n][l] + t, "compound": self.tyres[n][l][0],
                 "tyre_life": self.tyres[n][l][1], "position": i + 1, "track_status": 1, "speed": self.stuck.get(n, 200 + t), "rpm": 0 if n in self.stuck else 10000 + t, "x": 1.0 + t, "y": 1.0}
                for i, n in enumerate(DRIVERS) for l in range(1, LAPS + 1) for t in range(0, 90, 5)]
        pd.DataFrame(rows).to_parquet(path[: -len(".json")] + ".parquet")
        _, findings, unchecked = check_session(path, self.cache)
        return [(f.level, f.check, f.driver) for f in findings], unchecked


class TestCheckData(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.race = Fixture(tmp.name)

    def test_sound_session_has_no_findings(self):
        findings, unchecked = self.race.check()
        self.assertEqual(findings, [])
        # OpenF1 had no session, which must be said rather than passed over.
        self.assertIn("compounds against OpenF1", unchecked)

    def test_tyre_change_on_the_wrong_lap(self):
        self.race.tyres["30"] = self.race.stints({1: "MEDIUM"}, "SOFT")
        self.assertEqual(self.race.check()[0], [
            ("wrong", "tyre change without a stop", "LAW"), ("wrong", "stop without a tyre change", "LAW")])

    def test_grid_and_position(self):
        self.race.grid = {n: -1 for n in DRIVERS}
        self.race.results.update({"30": 3, "16": 2})
        self.assertEqual(sorted(self.race.check()[0]), [
            ("wrong", "grid", ""), ("wrong", "position", "LAW"), ("wrong", "position", "LEC")])

    def test_one_driver_on_a_shifted_clock(self):
        # Leclerc, Bahrain 2026: every lap 19.5 s late.
        self.race.starts["16"] = {l: t + 19.503 for l, t in self.race.starts["16"].items()}
        self.assertEqual(self.race.check()[0], [("wrong", "lap start", "LEC")])

    def test_missing_compound(self):
        self.race.tyres["16"].update({l: ("None", 0) for l in range(22, 31)})
        self.assertEqual(self.race.check()[0], [("look", "no compound", "")])


    def test_frozen_telemetry(self):
        # China 2026, practice 1: some cars stuck at one speed, others at 0.
        for speed in (0, 250):
            self.race.stuck = {"1": speed}
            self.assertEqual(self.race.check()[0], [("wrong", "frozen speed and RPM", "")])

    def test_a_drive_through_is_not_a_missed_tyre_change(self):
        self.assertEqual(self.race.check(pits={"NOR": {10: 13.0}, "LAW": {22: 20.0}, "LEC": {21: 20.0}})[0], [])
        self.assertEqual(self.race.check(pits={"NOR": {10: 21.0}, "LAW": {22: 20.0}, "LEC": {21: 20.0}})[0],
                         [("look", "stop without a tyre change", "NOR")])


class TestReportHelpers(unittest.TestCase):
    def test_ranges(self):
        self.assertEqual(ranges({7, 1, 2, 3}), "1-3, 7")

    def test_a_problem_for_the_whole_field_is_one_finding(self):
        field = [Finding("s", "look", "hole", d, "laps 4") for d in ("NOR", "VER", "BOR", "HAD", "GAS")]
        self.assertEqual([f.driver for f in together(field)], ["5 drivers"])
        self.assertEqual(len(together(field[:4])), 4)


if __name__ == "__main__":
    unittest.main()
