/** Track status runs from real races (each session's first driver, from its parquet). */
import { describe, expect, it } from "vitest";
import { interruptions, statusTimeline } from "./track-status";
import type { TrackStatusSegment } from "$lib/types";

const seg = (start: number, end: number, status: number): TrackStatusSegment => ({ start, end, status });

// 2025 British GP: two VSCs (deployed, then ending) and two safety cars.
const silverstone = [
	seg(0, 3487.0, 1),
	seg(3487.0, 3757.3, 6),
	seg(3757.3, 3770.2, 7),
	seg(3770.2, 3958.3, 1),
	seg(3958.3, 4163.1, 6),
	seg(4163.1, 4176.8, 7),
	seg(4176.8, 4893.8, 1),
	seg(4893.8, 5491.6, 4),
	seg(5491.6, 5614.9, 1),
	seg(5614.9, 6107.5, 4),
	seg(6107.5, 6500, 1),
];

describe("interruptions", () => {
	it("joins each VSC's ending phase onto it (2025 British GP)", () => {
		expect(interruptions(silverstone)).toEqual([
			{ flag: "vsc", start: 3487.0, end: 3770.2 },
			{ flag: "vsc", start: 3958.3, end: 4176.8 },
			{ flag: "sc", start: 4893.8, end: 5491.6 },
			{ flag: "sc", start: 5614.9, end: 6107.5 },
		]);
	});

	it("keeps red flags and skips yellows (2026 Dutch GP)", () => {
		const zandvoort = [
			seg(3405.8, 3493.9, 1),
			seg(3493.9, 3525.5, 2),
			seg(3525.5, 3677.3, 5),
			seg(3677.3, 3678.0, 1),
			seg(3678.0, 4441.8, 2),
			seg(4441.8, 9472.2, 1),
			seg(9472.2, 9718.8, 6),
			seg(9718.8, 9729.9, 7),
		];
		expect(interruptions(zandvoort).map((i) => [i.flag, i.start])).toEqual([
			["red", 3525.5],
			["vsc", 9472.2],
		]);
	});

	it("is empty for a clean race", () => {
		expect(interruptions(statusTimeline([{ session_time: 0, track_status: 1 }, { session_time: 10, track_status: 1 }]))).toEqual([]);
	});
});
