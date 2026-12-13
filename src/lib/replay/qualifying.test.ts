/** Real 2026 qualifying data: Australia and São Paulo (official Q times), Las Vegas laps. */
import { describe, expect, it } from "vitest";
import type { ValidLap } from "$lib/types";
import { fastestLap, qualifyingTimes } from "./qualifying";

const lap = (lap_number: number, lap_time: number, lap_start_time: number) =>
	({ lap_number, lap_time, lap_start_time }) as ValidLap;

describe("qualifyingTimes with Q1/Q2/Q3 (2026 Australia)", () => {
	const phases = {
		"63": { q1: 79.507, q2: 78.934, q3: 78.518 },
		"12": { q1: 80.12, q2: 79.435, q3: 78.811 },
		"10": { q1: 81.138, q2: 80.501, q3: null },
		"11": { q1: 82.605, q2: null, q3: null },
		"77": { q1: 83.244, q2: null, q3: null },
	};
	const t = qualifyingTimes(Object.keys(phases), phases);

	it("gives pole a gap of 0 and P2 their Q3 gap", () => {
		expect(t["63"]).toEqual({ phase: "Q3", time: 78.518, gap: 0 });
		expect(t["12"].gap).toBeCloseTo(0.293, 3);
	});

	it("measures knockouts against the fastest time of their phase", () => {
		expect(t["10"].phase).toBe("Q2");
		expect(t["10"].gap).toBeCloseTo(80.501 - 78.934, 3);
		expect(t["11"].phase).toBe("Q1");
		expect(t["11"].gap).toBeCloseTo(82.605 - 79.507, 3);
	});
});

describe("qualifyingTimes (2026 São Paulo)", () => {
	// Russell's 1:26.745 was in Q2; his Q3 lap was slower, and Norris took pole.
	const phases = {
		"1": { q1: 90.939, q2: 89.207, q3: 87.47 },
		"63": { q1: 91.206, q2: 86.745, q3: 87.674 },
		"11": { q1: 94.509, q2: null, q3: null },
	};
	const t = qualifyingTimes(["1", "63", "11", "30"], phases);

	it("ranks by the last phase, not the fastest lap", () => {
		expect(t["1"]).toEqual({ phase: "Q3", time: 87.47, gap: 0 });
		expect(t["63"].time).toBe(87.674);
		expect(t["63"].gap).toBeCloseTo(0.204, 3);
	});

	it("leaves a driver without times blank", () => {
		expect(t["30"]).toEqual({ phase: null, time: null, gap: null });
	});

	it("shows nothing without official times", () => {
		expect(qualifyingTimes(["1", "63"], undefined)["1"]).toEqual({ phase: null, time: null, gap: null });
	});
});

describe("fastestLap (2026 Las Vegas qualifying)", () => {
	const ant = [lap(9, 94.684, 937.63), lap(21, 95.028, 3187.657), lap(24, 128.138, 3589.605), lap(25, 93.893, 3717.813), lap(26, 142.414, 3811.805)];

	it("finds the fastest lap and where it starts", () => {
		expect(fastestLap(ant)).toMatchObject({ lap_number: 25, lap_start_time: 3717.813 });
		expect(fastestLap([])).toBeNull();
	});
});
