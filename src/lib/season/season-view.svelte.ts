/**
 * State for the season page: loads every race and sprint of a year, builds
 * the standings once, and derives what the podium, chart, standings and
 * round-by-round table show. Components read from this.
 *
 * Must be constructed during component initialisation (registers effects).
 */
import { generateJsonUrl } from "$lib";
import type { ChartSeries } from "$lib/components/SyncedTelemetryChart.svelte";
import type { YearEntry } from "$lib/metadata/types";
import { buildSeason, type Season, type SeasonSession, type Standing } from "./season";

export type SeasonKind = "drivers" | "teams";
export type SeasonMetric = "total" | "round";

export const METRICS: { id: SeasonMetric; label: string }[] = [
	{ id: "total", label: "Points" },
	{ id: "round", label: "Points per round" },
];

/** A chart point: x is the round's place in the season (1 = first), 0 the start. */
export interface SeasonPoint {
	x: number;
	value: number;
}

const MUTED = "var(--border-strong)";

/** static/data/<year>/f1_<year>_season.json, written by ingest/build_season.py. */
interface SeasonFile {
	year: number;
	sessions: { round: number; code: "r" | "s"; drivers: SeasonSession["drivers"]; results: SeasonSession["results"] }[];
}

export class SeasonView {
	#year: () => YearEntry | undefined;

	season = $state.raw<Season | null>(null);
	isLoading = $state(true);
	error = $state<string | null>(null);
	/** Sessions that failed to load: the standings leave them out. */
	missing = $state<string[]>([]);
	/** Sessions uploaded before their results: no points yet. */
	pending = $state<string[]>([]);
	kind = $state<SeasonKind>("drivers");
	metric = $state<SeasonMetric>("total");
	selected = $state<string[]>([]);
	hoverX = $state<number | null>(null);

	constructor(year: () => YearEntry | undefined) {
		this.#year = year;
		$effect(() => {
			const entry = this.#year();
			if (!entry) {
				this.season = null;
				this.missing = [];
				this.pending = [];
				this.selected = [];
				this.hoverX = null;
				this.error = "No races for this season yet.";
				this.isLoading = false;
				return;
			}
			const controller = new AbortController();
			this.#load(entry, controller.signal);
			return () => controller.abort();
		});
	}

	async #load(entry: YearEntry, signal: AbortSignal) {
		this.isLoading = true;
		this.error = null;
		this.missing = [];
		this.pending = [];
		this.season = null;
		this.hoverX = null;
		const year = String(entry.year);
		const jobs = entry.rounds.flatMap((r) =>
			r.sessions
				.filter((s) => s.code === "r" || s.code === "s")
				.map((s) => ({ round: r.round, name: r.name, code: s.code as "r" | "s", label: `${r.name} ${s.label.toLowerCase()}` })),
		);
		// One summary file per season (ingest/build_season.py), not every race JSON.
		let summary: SeasonFile;
		try {
			const res = await fetch(generateJsonUrl(year, `f1_${year}_season`), { signal });
			if (!res.ok) throw new Error(`${res.status}`);
			summary = (await res.json()) as SeasonFile;
		} catch {
			if (signal.aborted) return;
			this.error = "Couldn't load this season's results.";
			this.isLoading = false;
			return;
		}
		if (signal.aborted) return;
		const byKey = new Map(summary.sessions.map((s) => [`${s.round}_${s.code}`, s]));
		const sessions: SeasonSession[] = [];
		const missing: string[] = [];
		const pending: string[] = [];
		for (const j of jobs) {
			const s = byKey.get(`${j.round}_${j.code}`);
			if (!s) missing.push(j.label);
			// Saved before the classification is published: not a failure, just no points yet.
			else if (!s.results.length) pending.push(j.label);
			else sessions.push({ round: j.round, name: j.name, code: j.code, drivers: s.drivers, results: s.results });
		}
		this.missing = missing;
		this.pending = pending;
		if (!sessions.length) {
			this.error =
				this.pending.length && !this.missing.length
					? "Results for this season aren't published yet."
					: "Couldn't load this season's results.";
		} else {
			this.season = buildSeason(sessions);
			this.selected = this.standings.slice(0, 3).map((s) => s.id);
		}
		this.isLoading = false;
	}

	readonly standings = $derived<Standing[]>(this.season ? this.season[this.kind] : []);
	readonly rounds = $derived(this.season?.rounds ?? []);

	setKind = (kind: SeasonKind) => {
		if (kind === this.kind) return;
		this.kind = kind;
		this.selected = this.standings.slice(0, 3).map((s) => s.id);
	};

	toggle = (id: string) => {
		this.selected = this.selected.includes(id) ? this.selected.filter((x) => x !== id) : [...this.selected, id];
	};

	/** Teammates share a colour: the second selected one is dashed. */
	readonly #dashed = $derived.by(() => {
		const seen = new Set<string>();
		const dashed = new Set<string>();
		for (const id of this.selected) {
			const color = this.standings.find((s) => s.id === id)?.color;
			if (!color) continue;
			if (seen.has(color)) dashed.add(id);
			seen.add(color);
		}
		return dashed;
	});

	#points(s: Standing): SeasonPoint[] {
		return this.metric === "total"
			? [{ x: 0, value: 0 }, ...s.cumulative.map((value, i) => ({ x: i + 1, value }))]
			: s.perRound.map((value, i) => ({ x: i + 1, value }));
	}

	/** The field in grey underneath, selected entries on top in team colours. */
	readonly series = $derived.by<ChartSeries<SeasonPoint>[]>(() => {
		const make = (s: Standing, muted: boolean): ChartSeries<SeasonPoint> => ({
			label: s.label,
			color: muted ? MUTED : s.color,
			muted,
			dashed: this.#dashed.has(s.id),
			data: this.#points(s),
		});
		const picked = this.selected.flatMap((id) => this.standings.filter((s) => s.id === id));
		return [
			...this.standings.filter((s) => !this.selected.includes(s.id)).map((s) => make(s, true)),
			...picked.map((s) => make(s, false)),
		];
	});

	readonly yDomain = $derived.by<[number, number]>(() => {
		const values = this.standings.flatMap((s) => (this.metric === "total" ? s.cumulative : s.perRound));
		return [0, Math.max(10, ...values)];
	});

	readonly xDomain = $derived<[number, number]>([this.metric === "total" ? 0 : 1, Math.max(1, this.rounds.length)]);

	/** "R5" for the fifth round in the data; "Start" before the first. */
	formatTick = (v: number): string => {
		if (!Number.isInteger(v)) return "";
		if (v === 0) return "Start";
		const r = this.rounds[v - 1];
		return r ? `R${r.round}` : "";
	};

	setHover = (x: number | null) => {
		if (x === null) {
			this.hoverX = null;
			return;
		}
		const lo = this.xDomain[0];
		this.hoverX = Math.min(this.rounds.length, Math.max(lo, Math.round(x)));
	};

	/** The hovered round's name and each selected entry's value there. */
	readonly readout = $derived.by(() => {
		const x = this.hoverX;
		if (x === null || x < 1) return null;
		const round = this.rounds[x - 1];
		if (!round) return null;
		const values = this.selected.flatMap((id) => {
			const s = this.standings.find((e) => e.id === id);
			if (!s) return [];
			const v = this.metric === "total" ? s.cumulative[x - 1] : s.perRound[x - 1];
			return [{ id, label: s.label, color: s.color, value: formatPoints(v) }];
		});
		return { round, values };
	});
}

/** 25, 12.5 (half points), "–" for none. */
export function formatPoints(v: number | undefined): string {
	if (v === undefined || !Number.isFinite(v)) return "–";
	return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
