import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import unittest

from build_season import season_session

# Trimmed from 2026 São Paulo race JSON (round 20).
SAO_PAULO_R = {
    "session_info": {"name": "São Paulo Grand Prix"},
    "drivers": {
        "1": {"abbreviation": "NOR", "team": "McLaren", "color": "#F47600", "valid_laps": [{"lap_number": 1}]},
        "3": {"abbreviation": "VER", "team": "Red Bull Racing", "color": "#4781D7", "pit_stops": []},
    },
    "session_results": [
        {"driver": "1", "position": "1", "points": 25.0, "status": "Finished", "laps": 71},
        {"driver": "3", "position": "2", "points": 18.0, "status": "Finished", "laps": 71},
    ],
}


class TestSeasonSession(unittest.TestCase):
    def test_keeps_only_what_the_season_page_reads(self):
        self.assertEqual(
            season_session(20, "r", SAO_PAULO_R),
            {
                "round": 20,
                "code": "r",
                "drivers": {
                    "1": {"abbreviation": "NOR", "team": "McLaren", "color": "#F47600"},
                    "3": {"abbreviation": "VER", "team": "Red Bull Racing", "color": "#4781D7"},
                },
                "results": [
                    {"driver": "1", "position": "1", "points": 25.0},
                    {"driver": "3", "position": "2", "points": 18.0},
                ],
            },
        )

    def test_results_not_published_yet(self):
        self.assertEqual(season_session(23, "r", {"drivers": {}, "session_results": []})["results"], [])


if __name__ == "__main__":
    unittest.main()
