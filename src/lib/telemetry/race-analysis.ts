import type { RaceRow } from "$lib/parquet";
import type { CompoundType, TelemetryMeta, TrackStatusSegment } from "$lib/types";
import { classifiedLaps, relabelLaps } from "./race-laps";
import { statusTimeline, windowFlag, type LapFlag } from "./track-status";

/** Per driver: ends[L] is when lap L was completed; ends[0] is lap 1's start. */
export type LapEnds = Record<string, (number | null)[]>;

export type LapSource = "official" | "crossing";

export interface LapTime {
	time: number;
	source: LapSource;
}

export interface Stint {
	compound: CompoundType;
	firstLap: number;
	lastLap: number;
	/** Tyre life on the first lap: above 1 is a used set. */
	startLife: number;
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

/** A driver's classified laps; before official results are published, their last recorded lap. */
function lastLap(meta: TelemetryMeta, id: string): number | null {
	if (meta.session_results?.length) return classifiedLaps(meta, id);
	const laps = (meta.drivers[id]?.valid_laps ?? []).map((l) => l.lap_number).filter(Number.isFinite);
	return laps.length ? Math.max(...laps) : null;
}

/** Each driver's samples in time order, relabelled (see race-laps.ts). Relabels `rows` in place. */
export function driverTraces(rows: RaceRow[], meta: TelemetryMeta): Map<string, RaceRow[]> {
	const traces = new Map<string, RaceRow[]>();
	for (const row of rows) {
		const id = String(row.driver_number);
		let trace = traces.get(id);
		if (!trace) traces.set(id, (trace = []));
		trace.push(row);
	}
	for (const [id, trace] of traces) {
		trace.sort((a, b) => a.session_time - b.session_time);
		relabelLaps(trace, meta.drivers[id]?.valid_laps ?? [], lastLap(meta, id));
	}
	return traces;
}

/** Lap completion times from line crossings. */
export function lapCrossings(traces: Map<string, RaceRow[]>, meta: TelemetryMeta): LapEnds {
	const ends: LapEnds = {};
	for (const [id, trace] of traces) ends[id] = driverEnds(trace, lastLap(meta, id));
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

/** Order on the road at the flag: more laps first, then whoever finished them first. */
export function roadOrder(ends: LapEnds): string[] {
	const laps = (id: string) => ends[id].length - 1;
	return Object.keys(ends)
		.filter((id) => laps(id) > 0)
		.sort((a, b) => laps(b) - laps(a) || (ends[a].at(-1) ?? 0) - (ends[b].at(-1) ?? 0));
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

const UNKNOWN = "UNKNOWN";

function mostCommon(compounds: CompoundType[]): CompoundType {
	const counts = new Map<CompoundType, number>();
	for (const c of compounds) if (c !== UNKNOWN) counts.set(c, (counts.get(c) ?? 0) + 1);
	let best: CompoundType = UNKNOWN;
	for (const [c, n] of counts) if (n > (counts.get(best) ?? 0)) best = c;
	return best;
}

/**
 * Tyre stints over each driver's completed laps. Tyre data is per lap, read at
 * each lap's first sample. A stint or compound change on the same compound with
 * tyre life up by 0 or 1 is false (e.g. every lap behind the safety car).
 */
export function stints(traces: Map<string, RaceRow[]>, ends: LapEnds): Record<string, Stint[]> {
	const out: Record<string, Stint[]> = {};
	for (const [id, trace] of traces) {
		const firstRow = new Map<number, RaceRow>();
		for (const row of trace) if (!firstRow.has(row.lap_number)) firstRow.set(row.lap_number, row);

		const list: (Stint & { compounds: CompoundType[] })[] = [];
		let prev: RaceRow | undefined;
		for (let lap = 1; lap < (ends[id]?.length ?? 0); lap++) {
			const cur = firstRow.get(lap) ?? prev;
			if (!cur) continue;
			const changed = prev && (cur.stint !== prev.stint || cur.compound !== prev.compound);
			const sameCompound =
				prev && (cur.compound === prev.compound || cur.compound === UNKNOWN || prev.compound === UNKNOWN);
			const lifeUp = prev ? cur.tyre_life - prev.tyre_life : 0;
			if (list.length === 0 || (changed && !(sameCompound && lifeUp >= 0 && lifeUp <= 1))) {
				list.push({ compound: UNKNOWN, firstLap: lap, lastLap: lap, startLife: cur.tyre_life, compounds: [] });
			}
			const stint = list[list.length - 1];
			stint.lastLap = lap;
			stint.compounds.push(cur.compound);
			prev = cur;
		}
		out[id] = list.map(({ compounds, ...s }) => ({ ...s, compound: mostCommon(compounds) }));
	}
	return out;
}

/** Pit stops by in-lap: the last lap of every stint but the final one. */
export function pitLaps(driverStints: Stint[]): number[] {
	return driverStints.slice(0, -1).map((s) => s.lastLap);
}

/** Track status along the winner's trace (or the longest, if there is no winner). */
export function raceTimeline(traces: Map<string, RaceRow[]>, meta: TelemetryMeta): TrackStatusSegment[] {
	const winner = meta.session_results?.find((r) => Number(r.position) === 1)?.driver;
	let trace = winner ? traces.get(winner) : undefined;
	if (!trace) for (const t of traces.values()) if (!trace || t.length > trace.length) trace = t;
	return statusTimeline(trace ?? []);
}

const firstEnd = (ends: LapEnds, lap: number) => {
	let min: number | null = null;
	for (const e of Object.values(ends)) {
		const t = e[lap];
		if (t != null && (min === null || t < min)) min = t;
	}
	return min;
};

/** flags[L]: the most serious flag during the leader's lap L. */
export function fieldLapFlags(timeline: TrackStatusSegment[], ends: LapEnds): LapFlag[] {
	const flags: LapFlag[] = ["green"];
	for (let lap = 1; lap <= lapCount(ends); lap++) {
		const start = firstEnd(ends, lap - 1);
		const end = firstEnd(ends, lap);
		flags.push(start != null && end != null ? windowFlag(timeline, start, end) : "green");
	}
	return flags;
}

const SLOW_FACTOR = 1.07;

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const v = [...values].sort((a, b) => a - b);
	const mid = v.length >> 1;
	return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * slow[id][L]: lap L took over 107% of the median of the driver's clean laps in
 * the same stint (lap 2 on, no SC/VSC/red, not an in- or out-lap). A stint
 * without clean laps uses all the driver's clean laps.
 */
export function slowLaps(
	times: Record<string, (LapTime | null)[]>,
	ends: LapEnds,
	timeline: TrackStatusSegment[],
	driverStints: Record<string, Stint[]>,
): Record<string, boolean[]> {
	const out: Record<string, boolean[]> = {};
	for (const [id, laps] of Object.entries(times)) {
		const e = ends[id] ?? [];
		const list = driverStints[id] ?? [];
		const pits = new Set(pitLaps(list).flatMap((l) => [l, l + 1]));
		const clean = new Map<number, number>();
		laps.forEach((t, lap) => {
			const start = e[lap - 1];
			const end = e[lap];
			if (!t || lap < 2 || pits.has(lap) || start == null || end == null) return;
			const flag = windowFlag(timeline, start, end);
			if (flag === "green" || flag === "yellow") clean.set(lap, t.time);
		});
		const overall = median([...clean.values()]);
		const slow = laps.map(() => false);
		for (const s of list) {
			const ref = median([...clean].filter(([lap]) => lap >= s.firstLap && lap <= s.lastLap).map(([, t]) => t));
			const limit = ref ?? overall;
			if (limit === null) continue;
			for (let lap = s.firstLap; lap <= s.lastLap; lap++) {
				const t = laps[lap];
				if (t && t.time > SLOW_FACTOR * limit) slow[lap] = true;
			}
		}
		out[id] = slow;
	}
	return out;
}
