import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import unittest
from datetime import datetime, timezone

from results_pending import needs_official, sessions_missing_results

# Jolpica's calendar entry for the 2026 Abu Dhabi Grand Prix (round 23).
ABU_DHABI = {
    "round": "23",
    "date": "2026-12-06",
    "time": "13:00:00Z",
    "Qualifying": {"date": "2026-12-05", "time": "14:00:00Z"},
    "FirstPractice": {"date": "2026-12-04", "time": "09:30:00Z"},
}
PROCESSED = {"f1_2026_rd23_fp1", "f1_2026_rd23_q", "f1_2026_rd23_r"}

# The race as CI saved it on race day, before Jolpica published: no
# classification and no grid. Qualifying already had its results.
SAVED = {
    "f1_2026_rd23_r": {"session_results": [], "drivers": {"3": {"grid": 0}, "81": {"grid": 0}}},
    "f1_2026_rd23_q": {
        "session_results": [{"driver": "6", "position": "1"}],
        "qualifying": {"6": {"q1": 84.544, "q2": 84.11, "q3": 83.956}},
        "drivers": {"6": {}},
    },
}


class TestResultsPending(unittest.TestCase):
    def test_needs_official(self):
        self.assertTrue(needs_official(SAVED["f1_2026_rd23_r"], "r"))
        self.assertFalse(needs_official(SAVED["f1_2026_rd23_q"], "q"))
        # A race with results but no grid still needs Jolpica's grid.
        self.assertTrue(needs_official({"session_results": [{"driver": "3"}], "drivers": {"3": {"grid": 0}}}, "r"))
        # FastF1 saves an unknown grid as -1 (China and Azerbaijan 2026).
        self.assertTrue(needs_official({"session_results": [{"driver": "3"}], "drivers": {"3": {"grid": -1}}}, "r"))
        self.assertFalse(needs_official({"session_results": [{"driver": "3"}], "drivers": {"3": {"grid": 4}}}, "r"))
        self.assertFalse(needs_official({}, "fp1"))
        # Qualifying saved without its Q1/Q2/Q3 times still needs them.
        self.assertTrue(needs_official({"session_results": [{"driver": "6"}], "drivers": {"6": {}}}, "q"))

    def test_finds_the_race_a_week_later(self):
        fetched = []

        def fetch(year, name):
            fetched.append(name)
            return SAVED.get(name)

        now = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)
        missing = sessions_missing_results([ABU_DHABI], PROCESSED, 2026, now, fetch=fetch)
        self.assertEqual(list(missing), ["f1_2026_rd23_r"])
        # Practice has no official results, so it isn't fetched.
        self.assertEqual(sorted(fetched), ["f1_2026_rd23_q", "f1_2026_rd23_r"])

    def test_stops_asking_after_ten_days(self):
        now = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(sessions_missing_results([ABU_DHABI], PROCESSED, 2026, now, fetch=lambda y, n: SAVED.get(n)), {})

    def test_unsaved_or_unfinished_sessions_are_left_to_the_ingest(self):
        during_race = datetime(2026, 12, 6, 14, 0, tzinfo=timezone.utc)
        self.assertEqual(sessions_missing_results([ABU_DHABI], PROCESSED, 2026, during_race, fetch=lambda y, n: SAVED.get(n)), {})
        later = datetime(2026, 12, 8, tzinfo=timezone.utc)
        self.assertEqual(sessions_missing_results([ABU_DHABI], {"f1_2026_rd23_q"}, 2026, later, fetch=lambda y, n: SAVED.get(n)), {})


if __name__ == "__main__":
    unittest.main()
