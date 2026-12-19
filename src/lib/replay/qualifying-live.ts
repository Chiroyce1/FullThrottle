/**
 * The qualifying timing board at a moment in the session, as live timing
 * shows it: each phase (Q1, Q2, Q3) starts from no times, drivers knocked
 * out drop below the rest when their phase ends, and everything in a row
 * describes the same lap: the best time, its gap and its sectors.
 *
 * Deleted laps count for nothing, and nor do laps faster than the official
 * time for their phase: race control doesn't announce every deletion
 * (Bearman's Q2 lap at Imola 2025 was only "under review"). Without phase
 * times (sessions not yet backfilled) the board keeps the official order
 * over the whole session.
 */
import type { QualiPhaseEntry, QualifyingPhase, SectorStatus } from "$lib/types";
import type { TimedLap } from "$lib/telemetry/lap-stats";

export interface QualiSector {
	time: number;
	state: SectorStatus;
}

export interface QualiBoardRow {
	id: string;
	/** The phase whose times the row shows (1-3), or null without phases. */
	phase: number | null;
	eliminated: boolean;
	best: TimedLap | null;
	/** Seconds behind the fastest lap of the same phase; 0 for the fastest. */
	gap: number | null;
	sectors: QualiSector[];
}

// Sector and lap times are whole milliseconds.
const TOLERANCE = 5e-4;
const NO_PHASES: QualifyingPhase[] = [{ phase: 0, start: -Infinity, end: null }];

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Index of the phase under way at `t`: the last one to have started. */
function phaseAt(phases: QualifyingPhase[], t: number): number {
	let index = 0;
	for (let i = 0; i < phases.length; i++) if (phases[i].start <= t) index = i;
	return index;
}

/** When phase `index` is over: its finish, else the next phase's start. */
function phaseEnd(phases: QualifyingPhase[], index: number): number {
	return phases[index].end ?? phases[index + 1]?.start ?? Infinity;
}

const PHASE_KEYS = { 1: "q1", 2: "q2", 3: "q3" } as const;

/** The last phase a driver reached: the later of their official times and the laps they drove. */
function reachedPhase(phases: QualifyingPhase[], official: QualiPhaseEntry | undefined, laps: TimedLap[]): number {
	let reached = laps.reduce((max, lap) => Math.max(max, phaseAt(phases, lap.start)), 0);
	phases.forEach((p, i) => {
		const key = PHASE_KEYS[p.phase as 1 | 2 | 3];
		if (official && key && finite(official[key])) reached = Math.max(reached, i);
	});
	return reached;
}

/** Whether a lap's time stands: not deleted, and not faster than the official time for its phase. */
function counts(lap: TimedLap, phase: number, official: QualiPhaseEntry | undefined): boolean {
	if (lap.deleted || !finite(lap.lapTime)) return false;
	const key = PHASE_KEYS[phase as 1 | 2 | 3];
	// No official times at all (missing from the classification): nothing to check against.
	if (!official || !key || ![official.q1, official.q2, official.q3].some(finite)) return true;
	const time = official[key];
	return finite(time) && lap.lapTime >= time - TOLERANCE;
}

export function qualifyingBoard(
	timedLaps: Record<string, TimedLap[]>,
	t: number,
	{
		phases,
		official,
		positions,
	}: {
		phases?: QualifyingPhase[] | null;
		official?: Record<string, QualiPhaseEntry> | null;
		/** Official classification, for the order without phases. */
		positions?: Record<string, number | undefined>;
	} = {},
): QualiBoardRow[] {
	const live = (phases?.length ?? 0) > 0;
	const windows = live ? phases! : NO_PHASES;
	const current = phaseAt(windows, t);

	// The laps that count, per driver: finished by now and not deleted, with their phase.
	const counted: Record<string, { lap: TimedLap; phase: number }[]> = {};
	for (const [id, laps] of Object.entries(timedLaps)) {
		counted[id] = laps
			.filter((lap) => lap.end <= t)
			.map((lap) => ({ lap, phase: phaseAt(windows, lap.start) }))
			.filter(({ lap, phase }) => counts(lap, live ? windows[phase].phase : 0, official?.[id]));
	}

	// Bests per phase, in one pass: [lap, sector 1, sector 2, sector 3], for
	// the field and per driver.
	const field = new Map<number, number[]>();
	const own = new Map<string, number[]>();
	const lower = (map: Map<string | number, number[]>, key: string | number, values: number[]) => {
		const bests = map.get(key) ?? [Infinity, Infinity, Infinity, Infinity];
		values.forEach((v, i) => {
			if (finite(v) && v < bests[i]) bests[i] = v;
		});
		map.set(key, bests);
	};
	for (const [id, laps] of Object.entries(counted)) {
		for (const { lap, phase } of laps) {
			const values = [lap.lapTime, ...lap.sectors];
			lower(field as Map<string | number, number[]>, phase, values);
			lower(own as Map<string | number, number[]>, `${id}:${phase}`, values);
		}
	}
	const fastest = (phase: number, index: number, id?: string) =>
		(id === undefined ? field.get(phase) : own.get(`${id}:${phase}`))?.[index] ?? Infinity;

	const bestIn = (id: string, phase: number) => {
		let best: TimedLap | null = null;
		for (const { lap, phase: p } of counted[id] ?? []) {
			if (p === phase && (!best || lap.lapTime < best.lapTime)) best = lap;
		}
		return best;
	};

	const rows = Object.keys(timedLaps).map((id): QualiBoardRow & { reached: number; previous: number } => {
		const reached = live ? reachedPhase(windows, official?.[id], timedLaps[id]) : 0;
		const eliminated = live && reached < windows.length - 1 && t >= phaseEnd(windows, reached);
		const phase = eliminated ? reached : current;
		const best = bestIn(id, phase);
		const sectors = (best?.sectors ?? []).map((time, part): QualiSector => {
			if (!finite(time)) return { time: Number.NaN, state: "none" };
			const state: SectorStatus =
				time <= fastest(phase, part + 1) + TOLERANCE
					? "purple"
					: time <= fastest(phase, part + 1, id) + TOLERANCE
						? "green"
						: "yellow";
			return { time, state };
		});
		const phaseBest = fastest(phase, 0);
		return {
			id,
			phase: live ? windows[phase].phase : null,
			eliminated,
			best,
			gap: best && finite(phaseBest) ? best.lapTime - phaseBest : null,
			sectors,
			reached,
			previous: phase > 0 ? (bestIn(id, phase - 1)?.lapTime ?? Infinity) : Infinity,
		};
	});

	const time = (row: { best: TimedLap | null }) => row.best?.lapTime ?? Infinity;
	rows.sort((a, b) => {
		if (!live) {
			const pa = positions?.[a.id] || Infinity;
			const pb = positions?.[b.id] || Infinity;
			return pa !== pb ? pa - pb : time(a) - time(b);
		}
		// Still running above knocked out; later knock-outs above earlier ones.
		if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
		if (a.eliminated && a.reached !== b.reached) return b.reached - a.reached;
		if (time(a) !== time(b)) return time(a) - time(b);
		// No time yet this phase: the order of the phase before.
		if (a.previous !== b.previous) return a.previous - b.previous;
		return Number(a.id) - Number(b.id);
	});
	return rows.map(({ reached: _reached, previous: _previous, ...row }) => row);
}

/**
 * `entries` in the board's order; drivers not on the board go last. Orders
 * from the rows array: object keys that look like numbers (driver numbers)
 * iterate in numeric order, which would sort by car number.
 */
export function inBoardOrder<T extends { id: string }>(entries: T[], rows: QualiBoardRow[]): T[] {
	const order = new Map(rows.map((row, i) => [row.id, i]));
	return [...entries].sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
}
