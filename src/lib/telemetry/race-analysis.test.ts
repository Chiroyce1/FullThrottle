/**
 * Race analysis on real races only. tests/fixtures/race/race.json.gz holds
 * real samples from Canada 2025, Australia 2025, Monaco 2026 (FastF1) and
 * Brazil 2026 (OpenF1), with expectations computed in numpy from the full
 * data by tests/fixtures/race/build.py. Rebuild it with that script.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { RaceRow } from "$lib/parquet";
import type { ClassificationEntry, CompoundType, TelemetryMeta, ValidLap } from "$lib/types";
import {
	driverTraces,
	fieldLapFlags,
	gapToLeader,
	lapCrossings,
	lapTimes,
	pitLaps,
	raceTimeline,
	roadOrder,
	runningOrder,
	slowLaps,
	stints,
	type LapEnds,
	type Stint,
} from "./race-analysis";
import { hasTrackStatus } from "./track-status";

interface Session {
	session: string;
	session_info: { session_name: string };
	session_results: ClassificationEntry[];
	compounds: CompoundType[];
	drivers: {
		driver: string;
		abbr: string;
		valid_laps: ValidLap[];
		session_time: number[];
		lap_number: number[];
		stint: number[];
		compound: number[];
		tyre_life: number[];
		track_status: number[];
	}[];
	expected: {
		has_status: boolean;
		flags: string[];
		slow: Record<string, number[]>;
		stints: Record<string, { first: number; last: number; life: number; compound: string }[]>;
		ends: Record<string, Record<string, number>>;
		lap_times: Record<string, Record<string, [number, string]>>;
		order: string[][];
		gaps: Record<string, (number | null)[]>;
	};
}

const { sessions }: { sessions: Session[] } = JSON.parse(
	gunzipSync(readFileSync("tests/fixtures/race/race.json.gz")).toString(),
);

function meta(s: Session): TelemetryMeta {
	const drivers = Object.fromEntries(
		s.drivers.map((d) => [d.driver, { abbreviation: d.abbr, valid_laps: d.valid_laps }]),
	);
	return {
		session_info: s.session_info,
		session_results: s.session_results,
		drivers,
	} as unknown as TelemetryMeta;
}

function rows(s: Session): RaceRow[] {
	return s.drivers.flatMap((d) =>
		d.session_time.map(
			(t, i) =>
				({
					session_time: t,
					driver_number: Number(d.driver),
					lap_number: d.lap_number[i],
					stint: d.stint[i],
					compound: s.compounds[d.compound[i]],
					tyre_life: d.tyre_life[i],
					track_status: d.track_status[i],
				}) as RaceRow,
		),
	);
}

const analysed = new Map(
	sessions.map((s) => {
		const traces = driverTraces(rows(s), meta(s));
		const ends = lapCrossings(traces, meta(s));
		const driverStints = stints(traces, ends);
		const timeline = raceTimeline(traces, meta(s));
		const slow = slowLaps(lapTimes(meta(s), ends), ends, timeline, driverStints);
		return [s.session, { ends, stints: driverStints, timeline, slow }];
	}),
);
const ends = (s: Session): LapEnds => analysed.get(s.session)!.ends;
const stintsOf = (s: Session): Record<string, Stint[]> => analysed.get(s.session)!.stints;
const timelineOf = (s: Session) => analysed.get(s.session)!.timeline;
const slowOf = (s: Session) => analysed.get(s.session)!.slow;
const byName = (name: string) => sessions.find((s) => s.session === name)!;
const abbr = (s: Session, id: string) => s.drivers.find((d) => d.driver === id)!.abbr;

describe("race analysis on real races", () => {
	for (const s of sessions) {
		it(`${s.session}: crossings match numpy`, () => {
			for (const [id, expected] of Object.entries(s.expected.ends)) {
				const got = ends(s)[id];
				const laps = got.flatMap((t, lap) => (t == null ? [] : [String(lap)]));
				expect(laps, abbr(s, id)).toEqual(Object.keys(expected));
				for (const lap of laps) expect(got[Number(lap)], `${abbr(s, id)} lap ${lap}`).toBeCloseTo(expected[lap], 2);
			}
		});

		it(`${s.session}: lap times and their sources match numpy`, () => {
			const times = lapTimes(meta(s), ends(s));
			for (const [id, expected] of Object.entries(s.expected.lap_times)) {
				const got = times[id].flatMap((t, lap) => (t ? [[String(lap), t] as const] : []));
				expect(
					got.map(([lap]) => lap),
					abbr(s, id),
				).toEqual(Object.keys(expected));
				for (const [lap, t] of got) {
					expect(t.source, `${abbr(s, id)} lap ${lap}`).toBe(expected[lap][1]);
					expect(t.time, `${abbr(s, id)} lap ${lap}`).toBeCloseTo(expected[lap][0], 2);
				}
			}
		});

		it(`${s.session}: running order and gaps match numpy`, () => {
			expect(runningOrder(ends(s))).toEqual(s.expected.order);
			const gaps = gapToLeader(ends(s));
			for (const [id, expected] of Object.entries(s.expected.gaps)) {
				expected.forEach((g, lap) => {
					if (g == null) expect(gaps[id][lap], `${abbr(s, id)} lap ${lap}`).toBeNull();
					else expect(gaps[id][lap], `${abbr(s, id)} lap ${lap}`).toBeCloseTo(g, 2);
				});
			}
		});

		it(`${s.session}: tyre stints match numpy`, () => {
			for (const [id, expected] of Object.entries(s.expected.stints)) {
				const got = stintsOf(s)[id].map((x) => ({
					first: x.firstLap,
					last: x.lastLap,
					life: x.startLife,
					compound: x.compound,
				}));
				expect(got, abbr(s, id)).toEqual(expected);
			}
		});

		it(`${s.session}: lap flags and slow laps match numpy`, () => {
			expect(hasTrackStatus(timelineOf(s))).toBe(s.expected.has_status);
			expect(fieldLapFlags(timelineOf(s), ends(s))).toEqual(s.expected.flags);
			for (const [id, expected] of Object.entries(s.expected.slow)) {
				const got = slowOf(s)[id].flatMap((slow, lap) => (slow ? [lap] : []));
				expect(got, abbr(s, id)).toEqual(expected);
			}
		});

		it(`${s.session}: every lap a driver completed has a time`, () => {
			const times = lapTimes(meta(s), ends(s));
			for (const [id, e] of Object.entries(ends(s))) {
				for (let lap = 1; lap < e.length; lap++) expect(times[id][lap], `${abbr(s, id)} lap ${lap}`).not.toBeNull();
			}
		});
	}

	// Independent check: the order on the road is the official classification.
	// Monaco 2026: GAS, HUL and PER crossed the line ahead of where they are
	// classified (GAS by 8.6 s+), i.e. post-race time penalties.
	const penalised: Record<string, string[]> = {
		f1_2026_rd6_r: ["GAS", "HUL", "PER"],
	};
	for (const s of sessions) {
		it(`${s.session}: final order on the road matches the classification`, () => {
			const skip = new Set(penalised[s.session] ?? []);
			const road = roadOrder(ends(s));
			// Drivers out before completing a lap have no order on the road.
			const classified = [...s.session_results]
				.sort((a, b) => Number(a.position) - Number(b.position))
				.map((r) => r.driver)
				.filter((id) => road.includes(id));
			const keep = (id: string) => !skip.has(abbr(s, id));
			expect(road.filter(keep).map((id) => abbr(s, id))).toEqual(classified.filter(keep).map((id) => abbr(s, id)));
			for (const id of road.filter((id) => !keep(id))) {
				expect(classified.indexOf(id), abbr(s, id)).toBeGreaterThan(road.indexOf(id));
			}
		});
	}

	// Only fresh OpenF1 ingests lack results; FastF1's valid_laps skip SC laps, so it isn't checked here.
	it("Brazil 2026 (OpenF1): without official results, crossings are unchanged", () => {
		const s = byName("f1_2026_rd20_r");
		const m = { ...meta(s), session_results: [] };
		expect(lapCrossings(driverTraces(rows(s), m), m)).toEqual(ends(s));
	});

	it("Brazil 2026 (OpenF1): with results but no lap counts, crossings are unchanged", () => {
		const s = byName("f1_2026_rd20_r");
		const base = meta(s);
		const m = { ...base, session_results: base.session_results!.map((r) => ({ ...r, laps: null })) };
		expect(lapCrossings(driverTraces(rows(s), m), m)).toEqual(ends(s));
	});

	it("ends Canada 2025's safety-car final lap at the last sample (FastF1)", () => {
		const s = byName("f1_2025_rd10_r");
		const rus = ends(s)["63"];
		expect(rus.length - 1).toBe(70);
		expect(rus[70]! - rus[69]!).toBeGreaterThan(110);
	});

	it("starts Brazil 2026's lap 1 at lights out, not at the formation lap", () => {
		const s = byName("f1_2026_rd20_r");
		const nor = ends(s)["1"];
		// Midway between the samples either side of lap_start_time 201.863.
		expect(Math.abs(nor[0]! - 201.863)).toBeLessThan(0.2);
		expect(lapTimes(meta(s), ends(s))["1"][1]).toEqual({
			time: 93.722,
			source: "official",
		});
	});

	it("times Australia 2025's laps missing from valid_laps from crossings", () => {
		const s = byName("f1_2025_rd1_r");
		const times = Object.values(lapTimes(meta(s), ends(s)))
			.flat()
			.filter((t) => t != null);
		const crossing = times.filter((t) => t.source === "crossing").length;
		expect(times.length - crossing).toBe(568);
		expect(crossing).toBeGreaterThan(250);
	});

	it("merges Canada 2025's false stints behind the safety car (laps 67-69)", () => {
		const s = byName("f1_2025_rd10_r");
		const rus = stintsOf(s)["63"];
		expect(rus.map((x) => [x.compound, x.firstLap, x.lastLap])).toEqual([
			["MEDIUM", 1, 13],
			["HARD", 14, 42],
			["HARD", 43, 70],
		]);
		expect(pitLaps(rus)).toEqual([13, 42]);
	});

	it("puts Brazil 2026's pit stops on the in-lap", () => {
		// NOR stopped (speed 0) early in laps 17, 50 and 63: the box is past the line.
		const s = byName("f1_2026_rd20_r");
		expect(pitLaps(stintsOf(s)["1"])).toEqual([16, 49, 62]);
	});

	it("keeps Australia 2025's opening laps on one set behind the safety car", () => {
		const s = byName("f1_2025_rd1_r");
		const nor = stintsOf(s)["4"];
		expect(nor.map((x) => [x.compound, x.firstLap, x.lastLap])).toEqual([
			["INTERMEDIATE", 1, 34],
			["HARD", 35, 44],
			["INTERMEDIATE", 45, 57],
		]);
	});

	it("flags Canada 2025's safety-car finish and Monaco 2026's red flag", () => {
		const canada = fieldLapFlags(timelineOf(byName("f1_2025_rd10_r")), ends(byName("f1_2025_rd10_r")));
		expect(canada.slice(67, 71)).toEqual(["sc", "sc", "sc", "sc"]);
		expect(fieldLapFlags(timelineOf(byName("f1_2026_rd6_r")), ends(byName("f1_2026_rd6_r")))).toContain("red");
	});

	it("reports Brazil 2026 as having no track status data", () => {
		expect(hasTrackStatus(timelineOf(byName("f1_2026_rd20_r")))).toBe(false);
	});

	it("hides Brazil 2026's pit laps but not its intermediate stint", () => {
		const s = byName("f1_2026_rd20_r");
		const slow = slowOf(s)["1"];
		expect(slow[16] || slow[17]).toBe(true);
		expect(slow.slice(2, 15).some(Boolean)).toBe(false);
	});
});
