/**
 * State for the race analysis page: loads a race's lap columns and metadata,
 * runs the analysis once, and derives everything the chart, tyre strip and
 * classification show. Components read from this; the page only arranges them.
 *
 * Must be constructed during component initialisation (registers effects).
 */
import posthog from "posthog-js";
import { generateJsonUrl, generateParquetUrl } from "$lib";
import type { ChartHighlight, ChartSeries } from "$lib/components/SyncedTelemetryChart.svelte";
import { loadRaceColumns } from "$lib/parquet";
import { getReplayFilename, normalizeReplaySessionCode } from "$lib/replay/replay-utils";
import { getTelemetryIssue } from "$lib/telemetry-issues";
import {
	driverTraces,
	fieldLapFlags,
	gapToLeader,
	lapCrossings,
	lapTimes,
	raceTimeline,
	roadOrder,
	runningOrder,
	slowLaps,
	stints,
	type LapEnds,
	type LapTime,
	type Stint,
} from "$lib/telemetry/race-analysis";
import { hasTrackStatus, type LapFlag } from "$lib/telemetry/track-status";
import type { CompoundType, TelemetryMeta } from "$lib/types";
import { formatLapTime } from "$lib/utils";

export type RaceMetric = "lap" | "gap" | "position";

export const METRICS: { id: RaceMetric; label: string }[] = [
	{ id: "lap", label: "Lap times" },
	{ id: "gap", label: "Gap to leader" },
	{ id: "position", label: "Position" },
];

export interface RacePoint {
	lap: number;
	value: number;
}

export interface RaceDriver {
	id: string;
	abbr: string;
	name: string;
	color: string;
	/** Grid slot; 0 is a pit-lane start, null when the source has no grid. */
	grid: number | null;
	position: number | null;
	/** DNF, DNS or DSQ for drivers out of the race, else null. */
	out: string | null;
	stops: number;
	bestLap: number | null;
	stints: Stint[];
}

interface Analysis {
	laps: number;
	ends: LapEnds;
	times: Record<string, (LapTime | null)[]>;
	gaps: LapEnds;
	positions: Record<string, (number | null)[]>;
	stints: Record<string, Stint[]>;
	flags: LapFlag[];
	slow: Record<string, boolean[]>;
	hasStatus: boolean;
}

function outOfRace(status: string | null): string | null {
	const s = (status ?? "").toLowerCase();
	if (!s || s === "finished" || s === "lapped" || /^\+\d+ laps?$/.test(s)) return null;
	if (s.includes("not start")) return "DNS";
	if (s.includes("disqualified")) return "DSQ";
	return "DNF";
}

/** Classified position for sorting; unranked entries go last. */
const rank = (position: unknown) => Number(position) || Infinity;

const FLAG_LABEL: Partial<Record<LapFlag, string>> = { sc: "SC", vsc: "VSC", red: "Red flag" };
const MUTED = "var(--border-strong)";

function analyse(rows: Awaited<ReturnType<typeof loadRaceColumns>>, meta: TelemetryMeta): Analysis {
	const traces = driverTraces(rows, meta);
	const ends = lapCrossings(traces, meta);
	const times = lapTimes(meta, ends);
	const driverStints = stints(traces, ends);
	const timeline = raceTimeline(traces, meta);
	const order = runningOrder(ends);
	const positions: Record<string, (number | null)[]> = {};
	for (const id of Object.keys(ends)) positions[id] = order.map(() => null);
	order.forEach((ids, lap) => ids.forEach((id, i) => (positions[id][lap] = i + 1)));
	// Lap 0 is the grid; pit-lane starts (grid 0) have no slot.
	for (const id of Object.keys(positions)) positions[id][0] = meta.drivers[id]?.grid || null;
	return {
		laps: order.length - 1,
		ends,
		times,
		gaps: gapToLeader(ends),
		positions,
		stints: driverStints,
		flags: fieldLapFlags(timeline, ends),
		slow: slowLaps(times, ends, timeline, driverStints),
		hasStatus: hasTrackStatus(timeline),
	};
}

export interface RaceParams {
	year?: string;
	round?: string;
	session?: string;
}

export class RaceView {
	readonly #params: () => RaceParams;

	meta = $state.raw<TelemetryMeta | null>(null);
	analysis = $state.raw<Analysis | null>(null);
	isLoading = $state(true);
	error = $state<string | null>(null);

	metric = $state<RaceMetric>("lap");
	selected = $state<string[]>([]);
	showSlow = $state(false);
	hoverLap = $state<number | null>(null);
	/** A clicked lap: the readout keeps it, with links to replay and telemetry. */
	pinnedLap = $state<number | null>(null);
	xDomain = $state<[number, number] | null>(null);

	constructor(params: () => RaceParams) {
		this.#params = params;
		$effect(() => {
			const { year, round, session } = this.#params();
			if (!year || !round || !session) return;
			// A new race (or leaving the page) cancels the previous load's downloads.
			const controller = new AbortController();
			this.#load(year, round, session, controller.signal);
			return () => controller.abort();
		});
	}

	async #load(year: string, round: string, session: string, signal: AbortSignal) {
		this.isLoading = true;
		this.error = null;
		this.meta = null;
		this.analysis = null;
		this.hoverLap = null;
		this.pinnedLap = null;
		this.xDomain = null;
		if (!["r", "s"].includes(normalizeReplaySessionCode(session))) {
			this.error = "Race analysis covers races and sprints.";
			this.isLoading = false;
			return;
		}
		const filename = getReplayFilename(year, round, session);
		const t0 = performance.now();
		try {
			const [meta, rows] = await Promise.all([
				fetch(generateJsonUrl(year, filename), { signal }).then((r) => {
					if (!r.ok) throw new Error(`No session data (${r.status})`);
					return r.json() as Promise<TelemetryMeta>;
				}),
				loadRaceColumns(generateParquetUrl(year, filename), signal),
			]);
			if (signal.aborted) return;
			const analysis = analyse(rows, meta);
			this.meta = meta;
			this.analysis = analysis;
			this.selected = this.drivers.slice(0, 3).map((d) => d.id);
			posthog.capture("race_loaded", {
				session: filename,
				drivers: this.drivers.length,
				totalMs: Math.round(performance.now() - t0),
			});
		} catch (e) {
			if (signal.aborted) return;
			console.error("Race analysis failed to load", e);
			this.error = e instanceof Error ? e.message : String(e);
		} finally {
			if (!signal.aborted) this.isLoading = false;
		}
	}

	readonly sessionName = $derived.by(() => {
		const info = this.meta?.session_info;
		const kind = normalizeReplaySessionCode(this.#params().session ?? "") === "s" ? "Sprint" : "Race";
		return info?.name ? `${info.name} · ${kind}` : kind;
	});

	readonly telemetryIssue = $derived.by(() => {
		const { year, round, session } = this.#params();
		return getTelemetryIssue(year, round, session);
	});

	/** False until the official classification is published: drivers are then in road order. */
	readonly hasResults = $derived((this.meta?.session_results?.length ?? 0) > 0);

	/** Classified order, with each driver's grid, stops and best lap. */
	readonly drivers = $derived.by<RaceDriver[]>(() => {
		const meta = this.meta;
		const a = this.analysis;
		if (!meta || !a) return [];
		const hasGrid = Object.values(meta.drivers).some((d) => d.grid > 0);
		const order = this.hasResults
			? [...meta.session_results!]
					.sort((x, y) => rank(x.position) - rank(y.position))
					.map((r) => ({ id: r.driver, position: Number(r.position) || null, out: outOfRace(r.status) }))
			: roadOrder(a.ends).map((id, i) => ({ id, position: i + 1, out: null }));
		return order.flatMap(({ id, position, out }) => {
			const d = meta.drivers[id];
			if (!d) return [];
			const times = (a.times[id] ?? []).filter((t): t is LapTime => t !== null);
			const list = a.stints[id] ?? [];
			return [
				{
					id,
					abbr: d.abbreviation ?? id,
					name: d.name ?? "",
					color: d.color || MUTED,
					grid: hasGrid ? d.grid : null,
					position,
					out,
					stops: Math.max(0, list.length - 1),
					bestLap: times.length ? Math.min(...times.map((t) => t.time)) : null,
					stints: list,
				},
			];
		});
	});

	readonly laps = $derived(this.analysis?.laps ?? 0);
	readonly hasStatus = $derived(this.analysis?.hasStatus ?? true);

	toggle = (id: string) => {
		this.selected = this.selected.includes(id) ? this.selected.filter((x) => x !== id) : [...this.selected, id];
	};

	#lapAt = (x: number) => Math.min(this.laps, Math.max(0, Math.round(x)));

	setHover = (x: number | null) => {
		this.hoverLap = x === null ? null : this.#lapAt(x);
	};

	pin = (x: number) => {
		const lap = this.#lapAt(x);
		this.pinnedLap = lap === this.pinnedLap || lap === 0 ? null : lap;
	};

	/** Replay from the start of the first selected driver's lap. */
	replayUrl = (lap: number): string => {
		const { year, round, session } = this.#params();
		const driver = this.selected[0];
		return `/replay/${year}/${round}/${session}?lap=${lap}${driver ? `&driver=${driver}` : ""}`;
	};

	/** The selected drivers' lap (up to four) in the telemetry comparison. */
	telemetryUrl = (lap: number): string => {
		const { year, round, session } = this.#params();
		const code = normalizeReplaySessionCode(session ?? "");
		const slots = this.selected.slice(0, 4).map((id) => `${year}~${round}~${code}~${id}~${lap}`);
		return `/telemetry?s=${slots.join(",")}`;
	};

	#value(id: string, lap: number, includeSlow = this.showSlow): number {
		const a = this.analysis!;
		if (this.metric === "gap") return a.gaps[id]?.[lap] ?? NaN;
		if (this.metric === "position") return a.positions[id]?.[lap] ?? NaN;
		const t = a.times[id]?.[lap];
		if (!t || (!includeSlow && a.slow[id]?.[lap])) return NaN;
		return t.time;
	}

	/** Teammates share a colour: the second selected one is dashed. */
	readonly #dashed = $derived.by(() => {
		const seen = new Set<string>();
		const dashed = new Set<string>();
		for (const id of this.selected) {
			const color = this.drivers.find((d) => d.id === id)?.color;
			if (!color) continue;
			if (seen.has(color)) dashed.add(id);
			seen.add(color);
		}
		return dashed;
	});

	/** The field in grey underneath, selected drivers on top in team colours. */
	readonly series = $derived.by<ChartSeries<RacePoint>[]>(() => {
		if (!this.analysis) return [];
		const make = (d: RaceDriver, muted: boolean): ChartSeries<RacePoint> => ({
			label: d.abbr,
			color: muted ? MUTED : d.color,
			muted,
			dashed: this.#dashed.has(d.id),
			data: Array.from({ length: this.laps + 1 }, (_, lap) => ({ lap, value: this.#value(d.id, lap) })),
		});
		const picked = this.selected.flatMap((id) => this.drivers.filter((d) => d.id === id));
		return [
			...this.drivers.filter((d) => !this.selected.includes(d.id)).map((d) => make(d, true)),
			...picked.map((d) => make(d, false)),
		];
	});

	/** Slow laps (pit, SC, lap 1) left out of the lap-time chart. */
	readonly hiddenCount = $derived.by(() => {
		if (!this.analysis || this.metric !== "lap" || this.showSlow) return 0;
		const { slow, times } = this.analysis;
		return Object.keys(slow).reduce((n, id) => n + slow[id].filter((s, lap) => s && times[id]?.[lap]).length, 0);
	});

	readonly yDomain = $derived.by<[number, number]>(() => {
		if (this.metric === "position") return [1, Math.max(2, this.drivers.length)];
		const values = this.series
			.filter((s) => this.metric === "lap" || !s.muted)
			.flatMap((s) => s.data.map((p) => p.value))
			.filter((v) => Number.isFinite(v));
		if (values.length === 0) return [0, 1];
		const lo = Math.min(...values);
		const hi = Math.max(...values);
		if (this.metric === "gap") return [0, Math.max(5, hi)];
		return [Math.floor(lo), Math.ceil(hi)];
	});

	/** SC, VSC and red-flag laps as shaded bands. */
	readonly highlights = $derived.by<ChartHighlight[]>(() => {
		const flags = this.analysis?.flags ?? [];
		const out: ChartHighlight[] = [];
		for (let lap = 1; lap < flags.length; lap++) {
			const label = FLAG_LABEL[flags[lap]];
			if (!label) continue;
			const prev = out.at(-1);
			if (prev && prev.label === label && prev.end === lap - 0.5) prev.end = lap + 0.5;
			else out.push({ start: lap - 0.5, end: lap + 0.5, color: "var(--foreground)", label });
		}
		return out;
	});

	formatValue = (v: number): string => {
		if (this.metric === "position") return `P${Math.round(v)}`;
		if (this.metric === "gap") return v === 0 ? "Leader" : `+${v.toFixed(1)}`;
		return formatLapTime(v);
	};

	formatTick = (v: number): string => {
		if (this.metric === "lap") return formatLapTime(v).replace(/\.\d+$/, "");
		if (this.metric === "position") return Number.isInteger(v) ? String(v) : "";
		return String(v);
	};

	/** The hovered lap's flag and each selected driver's value and tyre. */
	readonly readout = $derived.by(() => {
		const lap = this.hoverLap ?? this.pinnedLap;
		if (lap === null || !this.analysis) return null;
		const flag = FLAG_LABEL[this.analysis.flags[lap]];
		const rows = this.selected.flatMap((id) => {
			const d = this.drivers.find((x) => x.id === id);
			if (!d) return [];
			const v = this.#value(id, lap, true);
			const stint = d.stints.find((s) => lap >= s.firstLap && lap <= s.lastLap);
			const compound: CompoundType | null = stint?.compound ?? null;
			return [{ id, abbr: d.abbr, color: d.color, value: Number.isFinite(v) ? this.formatValue(v) : "–", compound }];
		});
		return { lap, flag, rows };
	});
}
