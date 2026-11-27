/**
 * Corner analysis on real laps only. tests/fixtures/corners/laps.json.gz
 * holds real telemetry (2026 Austin qualifying and race, Monza, Monaco,
 * Montréal and Baku qualifying, Brazil race, 2025 São Paulo pole) and the
 * minimum speeds computed for it independently in numpy by
 * tests/fixtures/corners/build.py. Rebuild it with that script.
 */
import { describe, expect, it } from "vitest";
import { fixture, keyIndex, lapOf, session, toRows } from "../../../tests/fixtures/corners/load";
import { analyzeCorners } from "./corners";

describe("analyzeCorners on real laps", () => {
	for (const s of fixture.sessions) {
		for (const lap of s.laps) {
			it(`${s.session} ${lap.driver} lap ${lap.lap} (${lap.case}) matches the numpy reference`, () => {
				const { readings } = analyzeCorners(s.corners, [toRows(lap)]);
				expect(readings[0].map((r) => r?.minSpeed ?? null)).toEqual(
					lap.expected.map((e) => e.min),
				);
				expect(readings[0].map((r) => (r ? r.noMin : null))).toEqual(
					lap.expected.map((e) => (e.min === null ? null : Boolean(e.noMin))),
				);
			});
		}
	}

	it("reads Austin T1 from the raw samples (VER pole lap: 83 km/h at 644 m)", () => {
		const s = session("f1_2026_rd18_q");
		const [t1] = analyzeCorners(s.corners, [toRows(lapOf(s, "VER"))]).readings[0];
		expect(t1?.minSpeed).toBe(83);
		expect(t1?.apexDist).toBeCloseTo(643.9, 0);
	});

	it("keeps each Monza chicane corner separate", () => {
		const s = session("f1_2026_rd13_q");
		const [r] = analyzeCorners(s.corners, [toRows(lapOf(s, "VER"))]).readings;
		for (const [a, b] of [["1", "2"], ["4", "5"]]) {
			const ra = r[keyIndex(s, a)]!;
			const rb = r[keyIndex(s, b)]!;
			expect(ra.apexDist).toBeLessThan(rb.apexDist);
		}
	});

	it("blanks GAS's Monza T4 dropout instead of reading 308 km/h", () => {
		const s = session("f1_2026_rd13_q");
		const [r] = analyzeCorners(s.corners, [toRows(lapOf(s, "GAS"))]).readings;
		expect(r[keyIndex(s, "4")]).toBeNull();
	});

	it("blanks T20 on NOR's pit in-lap rather than reading the pit-lane limiter", () => {
		const s = session("f1_2026_rd18_r");
		const lap = s.laps.find((l) => l.case === "not driven")!;
		const [r] = analyzeCorners(s.corners, [toRows(lap)]).readings;
		expect(r[keyIndex(s, "20")]).toBeNull();
		expect(r.filter((x) => x !== null).length).toBe(s.corners.length - 1);
	});

	it("ranks only true minimums: the nearest different speed either side is higher", () => {
		for (const s of fixture.sessions) {
			for (const lap of s.laps) {
				const rows = toRows(lap).filter((r) => !(r.x === 0 && r.y === 0));
				for (const r of analyzeCorners(s.corners, [rows]).readings[0]) {
					if (!r || r.noMin) continue;
					const i = rows.findIndex((x) => x.distance === r.apexDist);
					let a = i - 1;
					while (a >= 0 && rows[a].speed === r.minSpeed) a--;
					let b = i + 1;
					while (b < rows.length && rows[b].speed === r.minSpeed) b++;
					if (a >= 0) expect(rows[a].speed).toBeGreaterThan(r.minSpeed);
					if (b < rows.length) expect(rows[b].speed).toBeGreaterThan(r.minSpeed);
				}
			}
		}
	});

	it("doesn't let NOR's 2025 São Paulo pole win T6 on a braking-zone speed", () => {
		const s = session("f1_2025_rd21_q");
		const [r] = analyzeCorners(s.corners, [toRows(lapOf(s, "NOR"))]).readings;
		expect(r[keyIndex(s, "6")]?.noMin).toBe(true);
	});

	it("reads Baku T6, T7 and T20 once T20 sits at the end of the lap", () => {
		const s = session("f1_2026_rd15_q");
		const { corners, readings } = analyzeCorners(s.corners, [toRows(lapOf(s, "RUS"))]);
		expect(corners.at(-1)?.key).toBe("20");
		for (const key of ["6", "7", "20"]) expect(readings[0][keyIndex(s, key)]).not.toBeNull();
	});

	it("places corners on the chart using the reference lap's own distance", () => {
		const s = session("f1_2026_rd18_q");
		const ver = toRows(lapOf(s, "VER"));
		const shifted = ver.map((r) => ({ ...r, distance: r.distance + 37 }));
		const a = analyzeCorners(s.corners, [ver]).corners;
		const b = analyzeCorners(s.corners, [shifted]).corners;
		a.forEach((c, k) => expect(b[k].distance - c.distance).toBeCloseTo(37, 5));
	});

	it("agrees across drivers on the same pole-lap corner (Austin qualifying)", () => {
		const s = session("f1_2026_rd18_q");
		const { readings } = analyzeCorners(s.corners, s.laps.map(toRows));
		const spreads = s.corners.map((_, k) => {
			const v = readings.map((l) => l[k]?.minSpeed).filter((x): x is number => x != null);
			const m = v.reduce((a, b) => a + b, 0) / v.length;
			return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
		});
		// Old algorithm: 9.4 km/h average spread across 2026 qualifying.
		expect(spreads.reduce((a, b) => a + b) / spreads.length).toBeLessThan(5);
	});
});
