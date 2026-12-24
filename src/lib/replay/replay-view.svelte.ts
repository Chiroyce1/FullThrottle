/**
 * State for the session replay page: data loading via TelemetryEngine,
 * the playback clock, the focused driver, map options, and everything
 * derived from the current frame. Components read from this; the page
 * only arranges them.
 *
 * Must be constructed during component initialisation (registers effects).
 */
import { TelemetryEngine } from "$lib/TelemetryEngine.svelte";
import { generateJsonUrl, generateParquetUrl } from "$lib";
import { loadTrackCorners, type TrackCorner } from "$lib/track-corners";
import { getTelemetryIssue } from "$lib/telemetry-issues";
import type { DriverMeta, LeaderboardEntry, TelemetryFrameRow } from "$lib/types";
import { deriveSessionMode } from "$lib/utils";
import { lapAtTime, leaderLapStarts, raceLaps } from "$lib/telemetry/race-laps";
import { interruptions } from "$lib/telemetry/track-status";
import { fastestLap } from "./qualifying";
import { inBoardOrder, qualifyingBoard, type QualiBoardRow } from "./qualifying-live";
import {
	buildActiveDots,
	buildTrackStatusGradient,
	getFocusedNearbyDrivers,
	getReplayFilename,
	normalizeReplaySessionCode,
	sampleWeatherAtTime,
	sortLiveLeaderboard,
	TRACK_STATUS_SAFE,
} from "./replay-utils";

export interface ReplayParams {
	year?: string;
	round?: string;
	session?: string;
}

export const PLAYBACK_SPEEDS = [1, 2, 5, 10, 20, 50, 100] as const;

export class ReplayView {
	readonly engine = new TelemetryEngine();
	readonly #params: () => ReplayParams;
	readonly #search: () => URLSearchParams;
	#startApplied = false;
	#preparedSessionKey = "";

	// ── Playback ────────────────────────────────────────────────────────
	globalTime = $state(0);
	isPlaying = $state(false);
	playbackSpeed = $state(1);
	#lastFrameTime = 0;
	#lastCommitTime = 0;
	#preciseTime = 0;
	#reqFrameId = 0;

	// ── Focus & map options ─────────────────────────────────────────────
	focusedDriver = $state("");
	mapRotation = $state(0);
	showOnlySelectedOnMap = $state(false);
	showCornersOnMap = $state(false);
	trackCorners = $state<TrackCorner[]>([]);
	#lastCornerLocation = "";

	constructor(params: () => ReplayParams, search: () => URLSearchParams = () => new URLSearchParams()) {
		this.#params = params;
		this.#search = search;

		// Load the session whenever the route params change
		$effect(() => {
			const { year, round, session } = this.#params();
			if (!year || !round || !session) return;
			const sessionKey = `${year}/${round}/${session}`;
			if (this.#preparedSessionKey && this.#preparedSessionKey !== sessionKey) {
				this.teardown();
			}
			this.#preparedSessionKey = sessionKey;
			const filename = getReplayFilename(year, round, session);
			this.engine.prepare(
				generateParquetUrl(year, filename),
				generateJsonUrl(year, filename),
			);
		});

		$effect(() => {
			if (this.engine.awaitingPreset && !this.engine.isLoading && typeof window !== "undefined") {
				import("$lib/settings").then(({ settings }) => {
					this.engine.load(settings.dataFrequency);
				});
			}
		});

		// Start the clock at the first sample once data is in
		$effect(() => {
			if (
				this.engine.minSessionTime !== Infinity &&
				this.globalTime === 0 &&
				!this.engine.isLoading
			) {
				this.globalTime = this.engine.minSessionTime;
			}
		});

		// ?lap=N&driver=ID (from race analysis): start at that driver's lap N
		$effect(() => {
			if (this.#startApplied || this.engine.isLoading || !this.hasData || !this.focusedDriver) return;
			this.#startApplied = true;
			const lap = Number(this.#search().get("lap"));
			if (!lap) return;
			const driver = this.#search().get("driver");
			if (driver && this.engine.driverList.includes(driver)) this.focusedDriver = driver;
			const start = this.engine.getLapTelemetry(this.focusedDriver, lap)[0]?.session_time;
			if (start != null) this.globalTime = start;
		});

		// Focus the winner (or first driver) once metadata loads
		$effect(() => {
			if (this.engine.metadata?.drivers && this.focusedDriver === "") {
				const drivers: DriverMeta[] = Object.values(this.engine.metadata.drivers);
				const winner = drivers.find((d) => d.pos === 1);
				this.focusedDriver = winner
					? winner.driver_number.toString()
					: this.engine.driverList[0];
			}
		});

		$effect(() => {
			const location = this.engine.metadata?.session_info?.location || "";
			if (!location || location === this.#lastCornerLocation) return;
			this.#lastCornerLocation = location;
			loadTrackCorners(location).then((data) => {
				this.trackCorners = data?.corners ?? [];
				// Start in the circuit's usual orientation; the slider adjusts from there.
				this.mapRotation = Math.round(data?.rotation ?? 0) % 360;
			});
		});
	}

	// ── Session ─────────────────────────────────────────────────────────
	readonly sessionMode = $derived.by(() =>
		deriveSessionMode(this.engine.metadata?.session_info?.type, this.#params().session),
	);
	readonly isQualifying = $derived.by(() => this.sessionMode === "qualifying");
	readonly sessionName = $derived.by(
		() =>
			this.engine.metadata?.session_info?.name ||
			(this.#params().session ?? "").toUpperCase(),
	);
	readonly telemetryIssue = $derived.by(() => {
		const { year, round, session } = this.#params();
		return getTelemetryIssue(year, round, session);
	});
	readonly hasData = $derived.by(() => this.engine.totalRows > 0);

	// ── Current frame ───────────────────────────────────────────────────
	/** All drivers at `globalTime`. */
	readonly frame = $derived.by(() => this.engine.getFrame(this.globalTime));

	readonly weather = $derived.by(() =>
		sampleWeatherAtTime(this.engine.metadata?.session_info, this.globalTime),
	);

	readonly mapDots = $derived.by(() => {
		const dots = buildActiveDots(this.frame, this.engine.metadata);
		return this.showOnlySelectedOnMap && this.focusedDriver
			? dots.filter((dot) => dot.id === this.focusedDriver)
			: dots;
	});

	readonly visibleCorners = $derived.by(() =>
		this.showCornersOnMap ? this.trackCorners : [],
	);

	readonly leaderboard = $derived.by((): LeaderboardEntry[] => {
		const entries = Object.entries(this.frame).map(
			([id, row]: [string, TelemetryFrameRow]) => ({
				id,
				row,
				meta: this.engine.metadata?.drivers?.[id],
			}),
		);
		if (this.isQualifying) return inBoardOrder(entries, this.qualiBoardRows);
		return sortLiveLeaderboard(entries, this.sessionMode, this.isQualifying);
	});

	/** The leader's lap, held at the race distance during the run back after the flag. */
	readonly leaderLap = $derived.by(() => {
		const lap = this.leaderboard[0]?.row?.lap_number || 1;
		const total = this.engine.totalLaps;
		return total ? Math.min(lap, total) : lap;
	});

	/** Flags are global, so the leader's track status stands for the session. */
	readonly trackStatus = $derived.by(
		() => this.leaderboard[0]?.row.track_status ?? TRACK_STATUS_SAFE,
	);

	readonly trackStatusGradient = $derived.by(() =>
		buildTrackStatusGradient(
			this.engine.trackStatusTimeline,
			this.engine.minSessionTime,
			this.engine.maxSessionTime,
		),
	);

	/** When the leader started each lap, in races and sprints; empty otherwise. */
	readonly lapStarts = $derived.by(() => {
		const laps = raceLaps(this.engine.metadata);
		return laps ? leaderLapStarts(this.engine.driverData, laps) : new Map<number, number>();
	});

	/** Safety cars, VSCs and red flags, with the lap each started on (races and sprints). */
	readonly interruptions = $derived.by(() =>
		interruptions(this.engine.trackStatusTimeline).map((i) => ({ ...i, lap: lapAtTime(this.lapStarts, i.start) })),
	);

	/** The qualifying timing board at the current time, in board order (see qualifying-live.ts). */
	readonly qualiBoardRows = $derived.by((): QualiBoardRow[] => {
		if (!this.isQualifying) return [];
		const meta = this.engine.metadata;
		const positions = Object.fromEntries(Object.entries(meta?.drivers ?? {}).map(([id, d]) => [id, d.pos]));
		return qualifyingBoard(this.engine.timedLaps, this.globalTime, {
			phases: meta?.session_info?.qualifying_phases,
			official: meta?.qualifying,
			positions,
		});
	});

	/** The same rows by driver. */
	readonly qualiBoard = $derived(Object.fromEntries(this.qualiBoardRows.map((row) => [row.id, row])));

	/** The focused driver's fastest lap: its number and when it starts, or null. */
	readonly focusedFastestLap = $derived.by(() => {
		const lap = fastestLap(this.focusedMeta?.valid_laps);
		if (!lap) return null;
		const start =
			lap.lap_start_time ??
			this.engine.driverData[this.focusedDriver]?.find((r) => r.lap_number === lap.lap_number)?.session_time;
		return start === undefined ? null : { lap: lap.lap_number, start };
	});

	/** The focused driver's current lap in the telemetry comparison (lap 1 before the start, their last lap after the flag). */
	readonly telemetryLink = $derived.by(() => {
		const id = this.focusedDriver;
		const laps = (this.focusedMeta?.valid_laps ?? []).map((l) => l.lap_number);
		if (!id || laps.length === 0) return null;
		const lap = Math.min(Math.max(this.focusedTelemetry?.lap_number || 1, 1), Math.max(...laps));
		const { year, round, session } = this.#params();
		return { lap, href: `/telemetry?s=${year}~${round}~${normalizeReplaySessionCode(session ?? "")}~${id}~${lap}` };
	});

	jumpToLap = (lap: number) => {
		const start = this.lapStarts.get(lap);
		if (start !== undefined) this.seek(start);
	};

	// ── Focused driver ──────────────────────────────────────────────────
	/** Races and sprints: the focused car has stopped for good (see retirementTime). */
	readonly focusedRetired = $derived.by(
		() => this.sessionMode === "race" && this.focusedTelemetry?.position === 0,
	);

	readonly nearby = $derived.by(() => {
		if (this.focusedRetired) return { ahead: null, behind: null };
		const running =
			this.sessionMode === "race" ? this.leaderboard.filter((e) => e.row.position !== 0) : this.leaderboard;
		return getFocusedNearbyDrivers(running, this.focusedDriver);
	});

	// getFrame() mutates frame rows in place for performance, so shallow-copy
	// to give Svelte a new reference each commit (~30 Hz after throttling).
	readonly focusedTelemetry = $derived.by(() => {
		const row = this.frame[this.focusedDriver];
		return row ? { ...row } : undefined;
	});

	readonly focusedMeta = $derived.by(() =>
		this.focusedDriver && this.engine.metadata?.drivers
			? (this.engine.metadata.drivers[this.focusedDriver] ?? null)
			: null,
	);

	readonly focusedLapData = $derived.by(() => {
		if (!this.focusedDriver) return [];
		const lap = this.focusedTelemetry?.lap_number || 1;
		return this.engine.getNormalizedLapTelemetry(this.focusedDriver, lap);
	});

	// ── Playback loop ───────────────────────────────────────────────────
	// State commits are throttled to ~30 Hz: getFrame() re-derives every
	// driver cursor + neighbour gaps per commit, so 60 fps commits are pure
	// GC churn. Session time stays exact; only the reactive commit coalesces.
	#loop = (timestamp: number) => {
		if (!this.isPlaying) return;
		if (this.#lastFrameTime === 0) this.#lastFrameTime = timestamp;
		const deltaSeconds = (timestamp - this.#lastFrameTime) / 1000;
		this.#lastFrameTime = timestamp;

		this.#preciseTime += deltaSeconds * this.playbackSpeed;

		if (this.#preciseTime >= this.engine.maxSessionTime) {
			this.#preciseTime = this.engine.maxSessionTime;
			this.globalTime = this.#preciseTime;
			this.isPlaying = false;
			return;
		}

		if (timestamp - this.#lastCommitTime >= 33 || this.playbackSpeed > 2) {
			this.globalTime = this.#preciseTime;
			this.#lastCommitTime = timestamp;
		}

		if (this.isPlaying) this.#reqFrameId = requestAnimationFrame(this.#loop);
	};

	togglePlay = () => {
		this.isPlaying = !this.isPlaying;
		if (this.isPlaying) {
			this.#preciseTime = this.globalTime;
			this.#lastCommitTime = performance.now();
			this.#lastFrameTime = performance.now();
			this.#reqFrameId = requestAnimationFrame(this.#loop);
		} else {
			cancelAnimationFrame(this.#reqFrameId);
		}
	};

	seek = (time: number) => {
		this.globalTime = time;
		this.#preciseTime = time;
	};

	focus = (driverId: string) => {
		this.focusedDriver = driverId;
	};

	teardown = () => {
		this.isPlaying = false;
		if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.#reqFrameId);
		this.#lastFrameTime = 0;
		this.#lastCommitTime = 0;
		this.#preciseTime = 0;
		this.globalTime = 0;
		this.focusedDriver = "";
		this.#startApplied = false;
		this.engine.dispose();
	};
}
