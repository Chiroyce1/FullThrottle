import { describe, expect, it, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import { parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { TelemetryMeta, TelemetryRow } from "$lib/types";
import { computeLapStats, type TimedLap } from "$lib/telemetry/lap-stats";
import { inBoardOrder, qualifyingBoard } from "./qualifying-live";
import { qualifyingTimes } from "./qualifying";

// Checked against the official classification and Q1/Q2/Q3 times (Jolpica).
const SESSIONS = [
	{ name: "Abu Dhabi 2026", file: "static/data/2026/f1_2026_rd23_q" },
	{ name: "Las Vegas 2026", file: "static/data/2026/f1_2026_rd22_q" },
];

describe.each(SESSIONS)("qualifying board ($name)", ({ file }) => {
	let meta: TelemetryMeta;
	let timedLaps: Record<string, TimedLap[]>;

	beforeAll(async () => {
		meta = JSON.parse(fs.readFileSync(path.resolve(`${file}.json`), "utf-8"));
		const buffer = fs.readFileSync(path.resolve(`${file}.parquet`));
		const rows = (await parquetReadObjects({
			file: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
			compressors,
			columns: ["driver_number", "session_time", "lap_number"],
		})) as TelemetryRow[];
		const grouped: Record<string, TelemetryRow[]> = {};
		for (const row of rows) if (row.driver_number) (grouped[String(row.driver_number)] ??= []).push(row);
		for (const trace of Object.values(grouped)) trace.sort((a, b) => a.session_time - b.session_time);
		timedLaps = computeLapStats(grouped, meta).timedLaps;
	}, 60_000);

	const board = (t: number) =>
		qualifyingBoard(timedLaps, t, {
			phases: meta.session_info.qualifying_phases,
			official: meta.qualifying,
		});
	const phases = () => meta.session_info.qualifying_phases!;
	const end = () => phases()[2].end! + 600;

	it("ends in the official order", () => {
		const order = board(end()).map((r) => r.id);
		const official = Object.entries(meta.drivers)
			.filter(([id, d]) => d.pos && d.pos > 0 && order.includes(id))
			.sort((a, b) => a[1].pos! - b[1].pos!)
			.map(([id]) => id);
		expect(order.slice(0, official.length)).toEqual(official);
	});

	it("ends with each driver's official time and gap in the phase they reached", () => {
		const rows = board(end());
		const official = qualifyingTimes(rows.map((r) => r.id), meta.qualifying);
		for (const row of rows) {
			const q = official[row.id];
			if (q.time == null) continue;
			if (!row.best) {
				// Reached a later phase without a time (Bortoleto, Abu Dhabi Q2: the red flag).
				const key = `q${row.phase}` as "q1" | "q2" | "q3";
				expect(meta.qualifying![row.id][key]).toBeNull();
				continue;
			}
			expect(`Q${row.phase}`).toBe(q.phase);
			expect(row.best.lapTime).toBeCloseTo(q.time, 3);
			expect(row.gap).toBeCloseTo(q.gap!, 3);
		}
	});

	it("shows the best lap's splits, adding up to its time", () => {
		for (const row of board(end())) {
			if (!row.best || row.sectors.some((s) => Number.isNaN(s.time))) continue;
			const sum = row.sectors.reduce((a, s) => a + s.time, 0);
			expect(sum).toBeCloseTo(row.best.lapTime, 2);
		}
	});

	it("puts the leaderboard in board order, not car-number order", () => {
		const rows = board(end());
		// The frame's entries come keyed by driver number, so numerically ordered.
		const entries = Object.keys(timedLaps).map((id) => ({ id }));
		expect(inBoardOrder(entries, rows).map((e) => e.id)).toEqual(rows.map((r) => r.id));
	});

	it("never counts a deleted lap", () => {
		for (const row of board(end())) expect(row.best?.deleted ?? false).toBe(false);
	});

	it("mid-Q2: those knocked out in Q1 below everyone still running", () => {
		const rows = board(phases()[1].start + 300);
		const out = rows.filter((r) => r.eliminated);
		expect(rows.slice(0, rows.length - out.length).every((r) => !r.eliminated)).toBe(true);
		expect(out.map((r) => r.phase)).toEqual(out.map(() => 1));
		// Classified in Q1 and drove no lap in Q2.
		const q1Out = Object.entries(meta.qualifying!)
			.filter(([id, q]) => q.q1 != null && q.q2 == null)
			.filter(([id]) => !(timedLaps[id] ?? []).some((lap) => lap.start >= phases()[1].start))
			.map(([id]) => id);
		expect(new Set(out.map((r) => r.id))).toEqual(new Set(q1Out));
		// Q2 times only: nobody shows a Q1 lap as their best.
		for (const row of rows.filter((r) => !r.eliminated && r.best)) {
			expect(row.best!.start).toBeGreaterThanOrEqual(phases()[1].start);
		}
	});
});
