import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import unittest
import pandas as pd

from openf1.stints import align_to_pit_stops, stint_for_lap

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


def stints(driver, *rows):
    keys = ("stint_number", "lap_start", "lap_end", "compound", "tyre_age_at_start")
    return [{"driver_number": driver, **dict(zip(keys, r))} for r in rows]


def pits(driver, *rows):
    return [{"driver_number": driver, "lap_number": lap, "lane_duration": lane} for lap, lane in rows]


def out_laps(driver, *laps):
    return [{"driver_number": driver, "lap_number": lap, "is_pit_out_lap": True} for lap in laps]


class TestAlignToPitStops(unittest.TestCase):
    """Real OpenF1 stints, pit records and out-laps from 2026 races."""

    def laps(self, stint_rows, pit_rows, out_rows):
        fixed = align_to_pit_stops(pd.DataFrame(stint_rows), pd.DataFrame(pit_rows), pd.DataFrame(out_rows))
        return [tuple(r) for r in fixed[["lap_start", "lap_end", "compound"]].itertuples(index=False)]

    def test_tyre_change_moves_to_the_stop(self):
        # Lawson, Abu Dhabi: stints say lap 1, he stopped on lap 22.
        rows = stints(30, (1, 1, 1, "SOFT", 0), (2, 2, 58, "MEDIUM", 0))
        self.assertEqual(self.laps(rows, pits(30, (22, 22.0)), out_laps(30, 23)), [(1, 22, "SOFT"), (23, 58, "MEDIUM")])
        # Stroll, Brazil: lap 9, really 16.
        rows = stints(18, (1, 1, 9, "INTERMEDIATE", 0), (2, 10, 30, "SOFT", 0))
        self.assertEqual(self.laps(rows, pits(18, (16, 24.0)), out_laps(18, 17)), [(1, 16, "INTERMEDIATE"), (17, 30, "SOFT")])

    def test_start_listed_as_a_pit_record_is_ignored(self):
        # Lawson, Mexico: lap 1 has no lane time; the red flag stops (44, 45) do.
        rows = stints(30, (1, 1, 1, "MEDIUM", 0), (2, 2, 42, "SOFT", 3), (3, 43, 44, "SOFT", 0),
                      (4, 45, 45, "SOFT", 3), (5, 46, 71, "SOFT", 4))
        stops = pits(30, (1, None), (11, 23.0), (42, 23.0), (44, 2192.0), (45, 61.0))
        fixed = self.laps(rows, stops, out_laps(30, 1, 12, 43, 45, 46))
        self.assertEqual([r[:2] for r in fixed], [(1, 11), (12, 42), (43, 44), (45, 45), (46, 71)])

    def test_wrong_pit_record_is_ignored(self):
        # Gasly, Australia: the pit record says lap 46, but his out-lap was 12.
        rows = stints(10, (1, 1, 10, "MEDIUM", 0), (2, 11, 57, "HARD", 0))
        fixed = self.laps(rows, pits(10, (46, 18.7)), out_laps(10, 12))
        self.assertEqual(fixed, [(1, 10, "MEDIUM"), (11, 57, "HARD")])

    def test_unpaired_stops_are_left_alone(self):
        rows = stints(77, (1, 1, 20, "SOFT", 0), (2, 21, 40, "HARD", 0))
        same = [(1, 20, "SOFT"), (21, 40, "HARD")]
        self.assertEqual(self.laps(rows, pits(77, (20, 22.0), (40, 25.0)), out_laps(77, 21)), same)
        self.assertEqual(self.laps(rows, pits(5, (9, 22.0)), out_laps(77, 21)), same)
        # OpenF1 can return nothing, or a record with no lap.
        self.assertEqual(self.laps(rows, [], []), same)
        self.assertEqual(self.laps(rows, pits(77, (None, 22.0)), out_laps(77, 21)), same)
        self.assertTrue(align_to_pit_stops(pd.DataFrame(), pd.DataFrame(), pd.DataFrame()).empty)


if __name__ == "__main__":
    unittest.main()
