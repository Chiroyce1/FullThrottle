/**
 * Retirements on real race samples only. tests/fixtures/retired/retired.json.gz
 * has stop times computed independently in numpy by build.py beside it.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { sortLiveLeaderboard } from "$lib/replay/replay-utils";
import type { LeaderboardEntry, TelemetryMeta, TelemetryRow } from "$lib/types";
import { fillLastPosition, retirementTime } from "./race-laps";

interface FixtureDriver {
	driver: string;
	abbr: string;
	session_time: number[];
	speed: number[];
	stopped: number | null;
}

const fixture: { sessions: { session: string; drivers: FixtureDriver[] }[] } = JSON.parse(
	gunzipSync(readFileSync("tests/fixtures/retired/retired.json.gz")).toString(),
);
const rows = (d: FixtureDriver) =>
	d.session_time.map((t, i) => ({ session_time: t, speed: d.speed[i] }) as TelemetryRow);

describe("retirementTime on real races", () => {
	for (const s of fixture.sessions) {
		for (const d of s.drivers) {
			it(`${s.session} ${d.abbr} matches the numpy reference`, () => {
				expect(retirementTime(rows(d), s as unknown as TelemetryMeta, d.driver)).toBe(d.stopped);
			});
		}
	}

	it("only applies to races and sprints", () => {
		const s = fixture.sessions[0];
		const meta = { ...s, session_info: { session_name: "Q" } } as unknown as TelemetryMeta;
		expect(retirementTime(rows(s.drivers[0]), meta, s.drivers[0].driver)).toBeNull();
	});
});

describe("retired cars on the race board", () => {
	it("go below the running cars, the one that got furthest first", () => {
		// 2025 files have pos -1 for every retired car.
		const entry = (id: string, position: number, lap_number: number, distance: number) =>
			({ id, row: { position, lap_number, distance }, meta: { pos: position || -1 } }) as unknown as LeaderboardEntry;
		const board = sortLiveLeaderboard(
			[entry("41", 0, 1, 900), entry("5", 0, 1, 1400), entry("77", 0, 24, 125e3), entry("1", 2, 30, 157e3), entry("12", 1, 30, 158e3)],
			"race",
			false,
		);
		expect(board.map((e) => e.id)).toEqual(["12", "1", "77", "5", "41"]);
	});

	it("keep their position until they stop", () => {
		const filled = (positions: number[], grid: number) => {
			const trace = positions.map((position) => ({ position }));
			fillLastPosition(trace, grid);
			return trace.map((r) => r.position);
		};
		expect(filled([4, 5, 0, 0], 3)).toEqual([4, 5, 5, 5]);
		expect(filled([0, 0], 19)).toEqual([19, 19]);
		expect(filled([0, 6], -1)).toEqual([0, 6]);
	});
});
