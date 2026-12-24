/**
 * Which lap a sample belongs to, from the session's own timing.
 *
 * OpenF1 sends telemetry for the whole session window, and the ingest
 * labels every sample before lap 1 starts as lap 1 (out-laps to the grid,
 * the grid, the formation lap) and every sample after the flag as the last
 * lap. Lap 1 then spans ~35 minutes and two laps of track. The data is kept
 * as ingested; this fixes only the labels the app reads, using each lap's
 * `lap_start_time` and the classified lap count, which share the samples'
 * clock. FastF1 sessions have no samples outside their laps and pass
 * through unchanged.
 */
import type { ClassificationEntry, TelemetryMeta, TelemetryRow, ValidLap } from "$lib/types";

/** Label for samples before a driver's lap 1 (grid, formation lap). */
export const BEFORE_START_LAP = 0;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Races and sprints are classified by laps; other sessions have no flag lap. */
function isRace(meta: TelemetryMeta | null | undefined): boolean {
	const code = meta?.session_info?.session_name?.toUpperCase();
	return code === "R" || code === "S";
}

/** A driver's classified laps in a race or sprint, or null. */
export function classifiedLaps(meta: TelemetryMeta | null | undefined, driverId: string): number | null {
	if (!isRace(meta)) return null;
	const entry = meta?.session_results?.find((r: ClassificationEntry) => r.driver === driverId);
	return finite(entry?.laps) && entry.laps > 0 ? entry.laps : null;
}

/** The race distance in laps (the winner's classified laps), or null. */
export function raceLaps(meta: TelemetryMeta | null | undefined): number | null {
	if (!isRace(meta)) return null;
	const laps = (meta?.session_results ?? []).map((r) => r.laps).filter(finite);
	return laps.length > 0 ? Math.max(...laps) : null;
}

/**
 * When a retired (or non-starting) car stopped for good in a race or sprint, or null
 * if it was still running at the end. OpenF1 keeps sending samples, with a position,
 * for a parked car; FastF1's just end.
 */
export function retirementTime(
	trace: Pick<TelemetryRow, "session_time" | "speed">[],
	meta: TelemetryMeta | null | undefined,
	driverId: string,
): number | null {
	if (!isRace(meta)) return null;
	const status = meta?.session_results?.find((r: ClassificationEntry) => r.driver === driverId)?.status;
	if (status !== "Retired" && status !== "Did not start") return null;
	for (let i = trace.length - 1; i >= 0; i--) if (trace[i].speed > 0) return trace[i].session_time;
	return trace[0]?.session_time ?? null;
}

/**
 * FastF1 gives a retired car position 0 for its whole last lap, while it is still
 * running. Fills those in place with the position before it (the grid slot on lap 1).
 */
export function fillLastPosition(trace: Pick<TelemetryRow, "position">[], grid: number | null | undefined): void {
	let last = grid && grid > 0 ? grid : 0;
	for (const row of trace) {
		if (row.position) last = row.position;
		else row.position = last;
	}
}

/**
 * Relabels a driver's samples (sorted by session_time) in place: before lap
 * 1's start → BEFORE_START_LAP; after the classified last lap ends →
 * that lap + 1, the run back after the flag.
 */
export function relabelLaps(
	trace: Pick<TelemetryRow, "session_time" | "lap_number">[],
	validLaps: ValidLap[],
	lastLap: number | null,
): void {
	const lap1Start = validLaps.find((l) => l.lap_number === 1)?.lap_start_time;
	const final = lastLap === null ? undefined : validLaps.find((l) => l.lap_number === lastLap);
	const finish =
		final && finite(final.lap_start_time) && finite(final.lap_time) ? final.lap_start_time + final.lap_time : null;

	for (const row of trace) {
		if (finite(lap1Start) && row.session_time < lap1Start) {
			row.lap_number = BEFORE_START_LAP;
		} else if (lastLap !== null && ((finish !== null && row.session_time >= finish) || row.lap_number > lastLap)) {
			row.lap_number = lastLap + 1;
		}
	}
}

/**
 * When the leader started each lap, 1 to `laps`: the first sample of that
 * lap across the field. Laps nobody's samples reach are left out.
 */
export function leaderLapStarts(
	traces: Record<string, Pick<TelemetryRow, "session_time" | "lap_number">[]>,
	laps: number,
): Map<number, number> {
	const starts = new Map<number, number>();
	for (const trace of Object.values(traces)) {
		let prev = -1;
		for (const row of trace) {
			const lap = row.lap_number;
			if (lap === prev) continue;
			prev = lap;
			if (lap < 1 || lap > laps) continue;
			const known = starts.get(lap);
			if (known === undefined || row.session_time < known) starts.set(lap, row.session_time);
		}
	}
	return new Map([...starts].sort((a, b) => a[0] - b[0]));
}

/** The lap the leader was on at `time`, or null before lap 1. */
export function lapAtTime(starts: Map<number, number>, time: number): number | null {
	let lap: number | null = null;
	for (const [n, start] of starts) {
		if (start > time) break;
		lap = n;
	}
	return lap;
}
