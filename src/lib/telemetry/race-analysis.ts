import type { RaceRow } from "$lib/parquet";
import type { TelemetryMeta } from "$lib/types";
import { classifiedLaps, relabelLaps } from "./race-laps";

/** Per driver: ends[L] is when lap L was completed; ends[0] is lap 1's start. */
export type LapEnds = Record<string, (number | null)[]>;

export type LapSource = "official" | "crossing";

export interface LapTime {
	time: number;
	source: LapSource;
}

// An inferred first or last lap may take at most this times the lap next to it.
const EDGE_LAP_FACTOR = 2;

function driverEnds(trace: RaceRow[], last: number | null): (number | null)[] {
	const ends: (number | null)[] = [];
	for (let i = 1; i < trace.length; i++) {
		const a = trace[i - 1];
		const b = trace[i];
		if (b.lap_number > a.lap_number && ends[a.lap_number] == null) {
			ends[a.lap_number] = (a.session_time + b.session_time) / 2;
		}
	}
	const duration = (l: number) => {
		const end = ends[l];
		const start = ends[l - 1];
		return end != null && start != null ? end - start : null;
	};

	// FastF1 traces start at lap 1 and stop at the flag, with no label change there.
	const first = trace[0];
	const lap2 = duration(2);
	if (first?.lap_number === 1 && ends[1] != null && ends[0] == null && lap2) {
		if (ends[1] - first.session_time <= EDGE_LAP_FACTOR * lap2) ends[0] = first.session_time;
	}
	const final = trace.at(-1);
	const before = final ? duration(final.lap_number - 1) : null;
	if (final && last && final.lap_number === last && ends[last] == null && before) {
		const start = ends[last - 1]!;
		if (final.session_time - start <= EDGE_LAP_FACTOR * before) ends[last] = final.session_time;
	}
	return Array.from(ends, (v) => v ?? null);
}

/** Lap completion times from line crossings. Relabels `rows` in place. */
export function lapCrossings(rows: RaceRow[], meta: TelemetryMeta): LapEnds {
	const byDriver = new Map<string, RaceRow[]>();
	for (const row of rows) {
		const id = String(row.driver_number);
		let trace = byDriver.get(id);
		if (!trace) byDriver.set(id, (trace = []));
		trace.push(row);
	}
	const ends: LapEnds = {};
	for (const [id, trace] of byDriver) {
		trace.sort((a, b) => a.session_time - b.session_time);
		const last = classifiedLaps(meta, id);
		relabelLaps(trace, meta.drivers[id]?.valid_laps ?? [], last);
		ends[id] = driverEnds(trace, last);
	}
	return ends;
}

/** The official lap time where there is one, else the time between crossings. */
export function lapTimes(meta: TelemetryMeta, ends: LapEnds): Record<string, (LapTime | null)[]> {
	const out: Record<string, (LapTime | null)[]> = {};
	for (const [id, e] of Object.entries(ends)) {
		const official = new Map((meta.drivers[id]?.valid_laps ?? []).map((l) => [l.lap_number, l.lap_time]));
		const times: (LapTime | null)[] = [null];
		for (let lap = 1; lap < e.length; lap++) {
			const time = official.get(lap);
			const end = e[lap];
			const start = e[lap - 1];
			if (time != null) times.push({ time, source: "official" });
			else if (end != null && start != null) times.push({ time: end - start, source: "crossing" });
			else times.push(null);
		}
		out[id] = times;
	}
	return out;
}

const lapCount = (ends: LapEnds) => Math.max(0, ...Object.values(ends).map((e) => e.length - 1));

/** order[L]: drivers who completed lap L, in the order they crossed the line. */
export function runningOrder(ends: LapEnds): string[][] {
	const order: string[][] = [[]];
	for (let lap = 1; lap <= lapCount(ends); lap++) {
		order.push(
			Object.keys(ends)
				.filter((id) => ends[id][lap] != null)
				.sort((a, b) => ends[a][lap]! - ends[b][lap]! || (a < b ? -1 : 1)),
		);
	}
	return order;
}

/** Per driver and lap: seconds behind the first driver to complete that lap. */
export function gapToLeader(ends: LapEnds): LapEnds {
	const n = lapCount(ends);
	const gaps: LapEnds = {};
	for (const id of Object.keys(ends)) gaps[id] = new Array<number | null>(n + 1).fill(null);
	for (let lap = 1; lap <= n; lap++) {
		const times = Object.values(ends)
			.map((e) => e[lap])
			.filter((t): t is number => t != null);
		if (times.length === 0) continue;
		const leader = Math.min(...times);
		for (const [id, e] of Object.entries(ends)) {
			const t = e[lap];
			if (t != null) gaps[id][lap] = t - leader;
		}
	}
	return gaps;
}
