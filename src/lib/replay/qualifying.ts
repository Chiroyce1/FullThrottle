/**
 * Qualifying classification times and gaps, and each driver's fastest lap.
 *
 * A driver shows the official time of the last phase they reached and the
 * gap to the fastest time set in that phase. Without official Q1/Q2/Q3
 * times there is nothing to show: fastest laps include deleted laps and
 * don't follow the classification.
 */
import type { QualiPhaseEntry, ValidLap } from "$lib/types";

export type QualiPhase = "Q1" | "Q2" | "Q3";

export interface QualiTime {
	phase: QualiPhase | null;
	time: number | null;
	/** Seconds behind the fastest time of the same phase; 0 for the fastest. */
	gap: number | null;
}

const PHASES = [
	["Q3", "q3"],
	["Q2", "q2"],
	["Q1", "q1"],
] as const;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The driver's fastest timed lap, or null. */
export function fastestLap(laps: ValidLap[] | undefined): ValidLap | null {
	let best: ValidLap | null = null;
	for (const lap of laps ?? []) {
		if (finite(lap.lap_time) && (!best || lap.lap_time < best.lap_time)) best = lap;
	}
	return best;
}

export function qualifyingTimes(
	driverIds: string[],
	phases?: Record<string, QualiPhaseEntry> | null,
): Record<string, QualiTime> {
	const out: Record<string, QualiTime> = {};
	const all = Object.values(phases ?? {});
	const fastest = Object.fromEntries(PHASES.map(([, key]) => [key, Math.min(...all.map((p) => p[key]).filter(finite))]));
	for (const id of driverIds) {
		const p = phases?.[id];
		const hit = p ? PHASES.find(([, key]) => finite(p[key])) : undefined;
		if (!p || !hit) {
			out[id] = { phase: null, time: null, gap: null };
			continue;
		}
		const time = p[hit[1]] as number;
		out[id] = { phase: hit[0], time, gap: time - fastest[hit[1]] };
	}
	return out;
}
