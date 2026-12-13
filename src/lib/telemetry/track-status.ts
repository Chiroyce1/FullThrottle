import type { TelemetryRow, TrackStatusSegment } from "$lib/types";

export type LapFlag = "green" | "yellow" | "vsc" | "sc" | "red";

const RANK: Record<LapFlag, number> = { green: 0, yellow: 1, vsc: 2, sc: 3, red: 4 };

// Track status codes: 1 green, 2 yellow, 4 SC, 5 red, 6 VSC, 7 VSC ending.
export function flagOf(code: number): LapFlag {
	if (code === 2) return "yellow";
	if (code === 4) return "sc";
	if (code === 5) return "red";
	if (code === 6 || code === 7) return "vsc";
	return "green";
}

/** Runs of equal track status along one trace (sorted by time). */
export function statusTimeline(trace: Pick<TelemetryRow, "session_time" | "track_status">[]): TrackStatusSegment[] {
	if (trace.length === 0) return [];
	const segments: TrackStatusSegment[] = [];
	let status = trace[0].track_status ?? 1;
	let start = trace[0].session_time;
	for (let i = 1; i < trace.length; i++) {
		const s = trace[i].track_status ?? 1;
		if (s !== status) {
			segments.push({ start, end: trace[i].session_time, status });
			status = s;
			start = trace[i].session_time;
		}
	}
	segments.push({ start, end: trace[trace.length - 1].session_time, status });
	return segments;
}

/** The most serious flag shown at any point between start and end. */
export function windowFlag(timeline: TrackStatusSegment[], start: number, end: number): LapFlag {
	let flag: LapFlag = "green";
	for (const seg of timeline) {
		if (seg.start >= end || seg.end <= start) continue;
		const f = flagOf(seg.status);
		if (RANK[f] > RANK[flag]) flag = f;
	}
	return flag;
}

/** False when the source sent no status at all (every sample green). */
export function hasTrackStatus(timeline: TrackStatusSegment[]): boolean {
	return timeline.some((seg) => seg.status !== 1);
}

export type Interruption = { flag: "sc" | "vsc" | "red"; start: number; end: number };

/** Safety cars, virtual safety cars and red flags, in order. A VSC's "ending" phase is part of it. */
export function interruptions(timeline: TrackStatusSegment[]): Interruption[] {
	const found: Interruption[] = [];
	for (const seg of timeline) {
		const flag = flagOf(seg.status);
		if (flag !== "sc" && flag !== "vsc" && flag !== "red") continue;
		const last = found.at(-1);
		if (last && last.flag === flag && last.end === seg.start) last.end = seg.end;
		else found.push({ flag, start: seg.start, end: seg.end });
	}
	return found;
}
