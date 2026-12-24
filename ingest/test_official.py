import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import unittest

from enrichments.official import add_official_results, lap_seconds
from results_pending import needs_official

# Jolpica's qualifying rows for the 2026 São Paulo Grand Prix (round 20), trimmed.
SAO_PAULO_Q = [
    {"number": "1", "position": "1", "Driver": {"code": "NOR"}, "Q1": "1:30.939", "Q2": "1:29.207", "Q3": "1:27.470"},
    {"number": "63", "position": "2", "Driver": {"code": "RUS"}, "Q1": "1:31.206", "Q2": "1:26.745", "Q3": "1:27.674"},
    {"number": "11", "position": "21", "Driver": {"code": "PER"}, "Q1": "1:34.509"},
]


class TestQualifyingPhases(unittest.TestCase):
    def test_lap_seconds(self):
        self.assertEqual(lap_seconds("1:26.745"), 86.745)
        self.assertIsNone(lap_seconds(""))
        self.assertIsNone(lap_seconds(None))

    def test_fills_q1_q2_q3(self):
        meta = {"session_results": [{"driver": "1"}], "drivers": {"1": {}, "63": {}, "11": {}}}
        self.assertTrue(needs_official(meta, "q"))
        add_official_results(meta, SAO_PAULO_Q)
        self.assertEqual(meta["qualifying"]["1"], {"q1": 90.939, "q2": 89.207, "q3": 87.47})
        self.assertEqual(meta["qualifying"]["63"]["q2"], 86.745)
        self.assertEqual(meta["qualifying"]["11"], {"q1": 94.509, "q2": None, "q3": None})
        self.assertFalse(needs_official(meta, "q"))

    def test_keeps_existing_phases(self):
        meta = {"qualifying": {"1": {"q1": 1.0, "q2": None, "q3": None}}, "drivers": {}}
        add_official_results(meta, SAO_PAULO_Q)
        self.assertEqual(meta["qualifying"]["1"]["q1"], 1.0)

    def test_existing_classification_takes_the_official_order(self):
        # Azerbaijan 2026 as FastF1 saved it, and Jolpica's final result.
        meta = {
            "session_results": [{"driver": n, "position": p, "laps": 51} for n, p in (("5", "13.0"), ("81", "14.0"), ("11", "15.0"))],
            "drivers": {"5": {"pos": 13, "grid": -1}, "81": {"pos": 14, "grid": -1}, "11": {"pos": 15, "grid": -1}},
        }
        self.assertTrue(needs_official(meta, "r"))
        add_official_results(meta, [
            {"number": "81", "position": "13", "grid": "3"},
            {"number": "11", "position": "14", "grid": "20"},
            {"number": "5", "position": "15", "grid": "17"},
        ])
        self.assertEqual([(r["driver"], r["position"], r["laps"]) for r in meta["session_results"]],
                         [("81", "13.0", 51), ("11", "14.0", 51), ("5", "15.0", 51)])
        self.assertEqual(meta["drivers"]["5"], {"pos": 15, "grid": 17})
        self.assertFalse(needs_official(meta, "r"))


if __name__ == "__main__":
    unittest.main()
