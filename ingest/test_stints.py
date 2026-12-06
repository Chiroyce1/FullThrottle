import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import unittest
import pandas as pd

from openf1.stints import stint_for_lap

# Verstappen's stints from OpenF1 straight after the 2026 Abu Dhabi race
# (session 11436): the first has no compound or tyre age, and its end lap
# overlaps the second stint.
VER_ABU_DHABI = pd.DataFrame([
    {"stint_number": 1, "driver_number": 3, "lap_start": 1, "lap_end": 20, "compound": None, "tyre_age_at_start": None},
    {"stint_number": 2, "driver_number": 3, "lap_start": 15, "lap_end": 34, "compound": "MEDIUM", "tyre_age_at_start": 0},
    {"stint_number": 3, "driver_number": 3, "lap_start": 35, "lap_end": 58, "compound": "SOFT", "tyre_age_at_start": 0},
])


class TestStintForLap(unittest.TestCase):
    def test_blank_compound_and_age(self):
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 1), (1, "UNKNOWN", 1))
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 14), (1, "UNKNOWN", 14))

    def test_overlap_goes_to_the_later_stint(self):
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 15), (2, "MEDIUM", 1))
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 20), (2, "MEDIUM", 6))

    def test_used_tyres_and_no_stint(self):
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 58), (3, "SOFT", 24))
        self.assertEqual(stint_for_lap(VER_ABU_DHABI, 60), (1, "UNKNOWN", 60))
        self.assertEqual(stint_for_lap(pd.DataFrame(), 7), (1, "UNKNOWN", 7))


if __name__ == "__main__":
    unittest.main()
