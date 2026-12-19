import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
"""
Mini-sectors, deleted laps and qualifying phases, on real OpenF1 records
from the 2026 Abu Dhabi qualifying (session 11432, UTC+4).
"""

import unittest
from datetime import datetime, timezone

from enrichments.timing import add_timing, deleted_laps, mini_sectors, qualifying_phases

SESSION_START = datetime(2026, 12, 5, 14, 0, 0, tzinfo=timezone.utc)
GMT_OFFSET = "04:00:00"

G, Y, P, L = 2049, 2048, 2051, 2064
LAPS = [
    # Hülkenberg: a push lap, a slow lap whose deletion was reinstated, the
    # deleted 1:25.196, then an aborted lap.
    {"driver_number": 27, "lap_number": 2, "date_start": "2026-12-05T14:06:51.629000+00:00", "lap_duration": 85.605,
     "segments_sector_1": [G] * 5, "segments_sector_2": [G] * 9, "segments_sector_3": [G] * 8 + [Y, Y]},
    {"driver_number": 27, "lap_number": 3, "date_start": "2026-12-05T14:08:17.099000+00:00", "lap_duration": 111.988,
     "segments_sector_1": [Y] * 5, "segments_sector_2": [Y] * 9, "segments_sector_3": [Y] * 8 + [L, L]},
    {"driver_number": 27, "lap_number": 8, "date_start": "2026-12-05T14:29:18.036000+00:00", "lap_duration": 85.196,
     "segments_sector_1": [G] * 5, "segments_sector_2": [G] * 9, "segments_sector_3": [G] * 7 + [P, Y, G]},
    {"driver_number": 27, "lap_number": 9, "date_start": "2026-12-05T14:30:43.209000+00:00", "lap_duration": None,
     "segments_sector_1": [Y] * 5, "segments_sector_2": [Y] * 9, "segments_sector_3": [Y]},
    # Hadjar: the pole lap, then a 1:24.101 deleted at Turn 1.
    {"driver_number": 6, "lap_number": 11, "date_start": "2026-12-05T14:58:04.405000+00:00", "lap_duration": 83.956,
     "segments_sector_1": [G, G, P, G, G], "segments_sector_2": [G, G, G, G, G, P, G, G, G],
     "segments_sector_3": [G, P, P, G, P, P, P, P, Y, Y]},
    {"driver_number": 6, "lap_number": 14, "date_start": "2026-12-05T15:04:56.548000+00:00", "lap_duration": 84.101,
     "segments_sector_1": [G, G, Y, Y, Y], "segments_sector_2": [G, Y, G, Y, Y, G, G, G, Y],
     "segments_sector_3": [G, Y, G, G, Y, Y, Y, Y, Y, Y]},
]

RACE_CONTROL = [
    {"date": "2026-12-05T14:00:00.112000+00:00", "category": "SessionStatus", "qualifying_phase": 1, "message": "SESSION STARTED"},
    {"date": "2026-12-05T14:10:35+00:00", "category": "Other", "qualifying_phase": None,
     "message": "CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 1 LAP 4 18:08:25"},
    {"date": "2026-12-05T14:12:22+00:00", "category": "Other", "qualifying_phase": None,
     "message": "CAR 27 (HUL) LAP 4 WILL BE REINSTATED"},
    {"date": "2026-12-05T14:18:00+00:00", "category": "SessionStatus", "qualifying_phase": 1, "message": "SESSION FINISHED"},
    {"date": "2026-12-05T14:18:00+00:00", "category": "Flag", "qualifying_phase": 1, "flag": "CHEQUERED", "message": "CHEQUERED FLAG"},
    {"date": "2026-12-05T14:25:00.085000+00:00", "category": "SessionStatus", "qualifying_phase": 2, "message": "SESSION STARTED"},
    {"date": "2026-12-05T14:31:03+00:00", "category": "SessionStatus", "qualifying_phase": 2, "message": "SESSION ABORTED"},
    {"date": "2026-12-05T14:32:27+00:00", "category": "Other", "qualifying_phase": None,
     "message": "CAR 27 (HUL) TIME 1:25.196 DELETED - TRACK LIMITS AT TURN 16 LAP 9 18:30:43"},
    {"date": "2026-12-05T14:32:57+00:00", "category": "Other", "qualifying_phase": None,
     "message": "CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP PIT)"},
    {"date": "2026-12-05T14:38:00+00:00", "category": "SessionStatus", "qualifying_phase": 2, "message": "SESSION STARTED"},
    {"date": "2026-12-05T14:46:57+00:00", "category": "SessionStatus", "qualifying_phase": 2, "message": "SESSION FINISHED"},
    {"date": "2026-12-05T14:54:00.091000+00:00", "category": "SessionStatus", "qualifying_phase": 3, "message": "SESSION STARTED"},
    {"date": "2026-12-05T15:06:23+00:00", "category": "Other", "qualifying_phase": None,
     "message": "CAR 6 (HAD) TIME 1:24.101 DELETED - TRACK LIMITS AT TURN 1 LAP 15 19:05:02"},
    {"date": "2026-12-05T15:07:00+00:00", "category": "SessionStatus", "qualifying_phase": 3, "message": "SESSION FINISHED"},
]


def lap_start(lap):
    return (datetime.fromisoformat(lap["date_start"]) - SESSION_START).total_seconds()


def session_meta():
    drivers = {}
    for lap in LAPS:
        drivers.setdefault(str(lap["driver_number"]), {"valid_laps": []})["valid_laps"].append(
            {"lap_number": lap["lap_number"], "lap_time": lap["lap_duration"], "lap_start_time": lap_start(lap)}
        )
    return {"session_info": {"session_code": "q"}, "drivers": drivers}


class TestTiming(unittest.TestCase):

    def test_mini_sectors_as_timing_screen_letters(self):
        self.assertEqual(mini_sectors(LAPS[4]), ["GGPGG", "GGGGGPGGG", "GPPGPPPPYY"])
        self.assertEqual((mini_sectors(LAPS[1]) or [])[2], "YYYYYYYYLL")
        self.assertIsNone(mini_sectors({"segments_sector_1": None, "segments_sector_2": [], "segments_sector_3": None}))

    def test_deleted_laps_found_by_time_not_by_the_message_lap_number(self):
        # Race control's "LAP 9" and "LAP 15" are OpenF1's laps 8 and 14.
        self.assertEqual(deleted_laps(LAPS, RACE_CONTROL, GMT_OFFSET), {(27, 8), (6, 14)})

    def test_deletion_by_clock_time_then_reinstated(self):
        without_reinstatement = [m for m in RACE_CONTROL if "REINSTATED" not in m["message"]]
        # 18:08:25 local is 14:08:25 UTC, 8 s into Hülkenberg's lap 3.
        self.assertIn((27, 3), deleted_laps(LAPS, without_reinstatement, GMT_OFFSET))
        self.assertNotIn((27, 3), deleted_laps(LAPS, RACE_CONTROL, GMT_OFFSET))

    def test_qualifying_phases_span_red_flags(self):
        self.assertEqual(qualifying_phases(RACE_CONTROL, SESSION_START), [
            {"phase": 1, "start": 0.112, "end": 1080.0},
            {"phase": 2, "start": 1500.085, "end": 2817.0},
            {"phase": 3, "start": 3240.091, "end": 4020.0},
        ])

    def test_add_timing_writes_the_session_json(self):
        meta = session_meta()
        add_timing(meta, LAPS, RACE_CONTROL, SESSION_START, GMT_OFFSET)
        laps = {(n, l["lap_number"]): l for n, d in meta["drivers"].items() for l in d["valid_laps"]}
        self.assertTrue(laps[("27", 8)]["deleted"])
        self.assertTrue(laps[("6", 14)]["deleted"])
        self.assertNotIn("deleted", laps[("6", 11)])
        self.assertEqual(laps[("6", 11)]["mini_sectors"][2], "GPPGPPPPYY")
        self.assertEqual(meta["session_info"]["qualifying_phases"][0]["end"], 1080.0)
        self.assertEqual(meta["ingest"]["enrichments"], ["timing"])

        # Idempotent: a second run changes nothing.
        before = repr(meta)
        add_timing(meta, LAPS, RACE_CONTROL, SESSION_START, GMT_OFFSET)
        self.assertEqual(repr(meta), before)

    def test_phases_follow_the_files_own_time_base(self):
        # A session saved with lap starts 2 s later than OpenF1's.
        meta = session_meta()
        for d in meta["drivers"].values():
            for lap in d["valid_laps"]:
                lap["lap_start_time"] += 2.0
        add_timing(meta, LAPS, RACE_CONTROL, SESSION_START, GMT_OFFSET)
        self.assertEqual(meta["session_info"]["qualifying_phases"][0]["start"], 2.112)

    def test_session_code_from_the_caller_for_files_without_one(self):
        # Sessions built with FastF1 have no session_info.session_code.
        meta = session_meta()
        del meta["session_info"]["session_code"]
        add_timing(meta, LAPS, RACE_CONTROL, SESSION_START, GMT_OFFSET, session_code="q")
        self.assertEqual(len(meta["session_info"]["qualifying_phases"]), 3)


if __name__ == "__main__":
    unittest.main()
