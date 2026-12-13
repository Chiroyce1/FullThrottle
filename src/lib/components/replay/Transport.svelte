<script lang="ts">
	import { Pause, Play } from "phosphor-svelte";
	import { formatSessionTime } from "$lib/utils";
	import { PLAYBACK_SPEEDS, type ReplayView } from "$lib/replay/replay-view.svelte";
	import TrackStatusBadge from "./TrackStatusBadge.svelte";

	/**
	 * Play/pause, session clock, track status, lap and playback speed, and
	 * jumps to a lap or to each safety car, VSC and red flag. The scrubber is Timeline.
	 */
	let { view }: { view: ReplayView } = $props();
	const engine = $derived(view.engine);
	const laps = $derived([...view.lapStarts.keys()]);

	const FLAG = {
		sc: { label: "Safety car", dot: "bg-orange-500" },
		vsc: { label: "VSC", dot: "bg-yellow-400" },
		red: { label: "Red flag", dot: "bg-red-600" },
	} as const;

	const selectClass =
		"h-7 cursor-pointer rounded-md border border-border bg-background px-2 text-sm text-foreground tabular-nums focus:ring-1 focus:ring-ring focus:outline-none";
</script>

<!--
	Laid out like DriverPanel beside it: a header strip, then the controls.
	Full width (below xl) everything fits one row; beside the driver panel
	the jumps go under lap and speed. Fixed rows, so it never resizes.
-->
<div class="panel flex flex-col">
	<div class="flex h-10 items-center gap-3 border-b border-border px-4">
		<button
			type="button"
			onclick={view.togglePlay}
			class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-transform hover:scale-105 active:scale-95"
			title={view.isPlaying ? "Pause" : "Play"}
			aria-label={view.isPlaying ? "Pause" : "Play"}
		>
			{#if view.isPlaying}
				<Pause size={12} weight="fill" />
			{:else}
				<Play size={12} weight="fill" />
			{/if}
		</button>
		<span class="font-mono text-lg font-semibold text-foreground tabular-nums">
			{formatSessionTime(view.globalTime)}
		</span>
		<div class="ml-auto min-w-0 overflow-hidden">
			<TrackStatusBadge status={view.trackStatus} />
		</div>
	</div>

	<div
		class="grid grid-cols-[auto_auto_1fr] items-end gap-x-6 gap-y-3 px-4 py-3 max-sm:grid-cols-[auto_1fr] xl:grid-cols-[auto_1fr]"
	>
		<label class="flex flex-col items-start gap-1">
			<span class="text-2xs text-muted-foreground">Lap</span>
			{#if laps.length}
				<span class="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
					<select
						value={view.leaderLap}
						onchange={(e) => view.jumpToLap(Number(e.currentTarget.value))}
						class={selectClass}
						aria-label="Jump to lap"
					>
						{#each laps as lap (lap)}
							<option value={lap}>{lap}</option>
						{/each}
					</select>
					of {engine.totalLaps}
				</span>
			{:else}
				<span class="flex h-7 items-center text-sm text-foreground tabular-nums">
					{view.leaderLap}{#if engine.totalLaps}<span class="ml-1.5 text-muted-foreground">of {engine.totalLaps}</span>{/if}
				</span>
			{/if}
		</label>

		<label class="flex flex-col items-start gap-1">
			<span class="text-2xs text-muted-foreground">Speed</span>
			<select bind:value={view.playbackSpeed} class={selectClass}>
				{#each PLAYBACK_SPEEDS as s (s)}
					<option value={s}>{s}×</option>
				{/each}
			</select>
		</label>

		<div
			class="flex h-7 min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] max-sm:col-span-2 sm:justify-end xl:col-span-2 xl:justify-start"
			role="group"
			aria-label="Jump to a safety car or red flag"
		>
			{#each view.interruptions as i (i.start)}
				{@const active = view.globalTime >= i.start && view.globalTime < i.end}
				<button
					type="button"
					onclick={() => view.seek(i.start)}
					class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap tabular-nums transition-colors {active
						? 'bg-accent text-foreground'
						: 'bg-accent/50 text-muted-foreground hover:bg-accent hover:text-foreground'}"
				>
					<span class="h-1.5 w-1.5 rounded-full {FLAG[i.flag].dot}"></span>
					{FLAG[i.flag].label}{#if i.lap !== null}&nbsp;· Lap {i.lap}{/if}
				</button>
			{:else}
				<span class="text-xs text-muted-foreground">No safety cars or red flags</span>
			{/each}
		</div>
	</div>
</div>
