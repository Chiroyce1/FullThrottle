<script lang="ts">
	import SyncedTelemetryChart from "$lib/components/SyncedTelemetryChart.svelte";
	import { Toggle } from "$lib/components/app";
	import { COMPOUND_COLORS } from "$lib/types";
	import { METRICS, type RacePoint, type RaceView } from "$lib/race/race-view.svelte";
	import TyreStrip from "./TyreStrip.svelte";

	/** The field's laps on one lap axis (lap time, gap or position), with the tyre strip under it. */
	let { view }: { view: RaceView } = $props();
</script>

<section
	class="panel flex min-w-0 flex-col overflow-hidden"
	role="group"
	aria-label="Race chart"
	onmouseleave={() => view.setHover(null)}
	ontouchcancel={() => view.setHover(null)}
>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-1.5">
		<div class="flex items-center gap-1" role="group" aria-label="Chart">
			{#each METRICS as m (m.id)}
				<Toggle pressed={view.metric === m.id} onclick={() => (view.metric = m.id)}>{m.label}</Toggle>
			{/each}
		</div>
		{#if view.metric === "lap"}
			<div class="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
				{#if view.hiddenCount > 0}<span class="tabular-nums">+{view.hiddenCount} slow laps hidden</span>{/if}
				<Toggle pressed={view.showSlow} onclick={() => (view.showSlow = !view.showSlow)}>Show slow laps</Toggle>
			</div>
		{/if}
	</div>

	<div class="flex h-8 items-center gap-x-4 overflow-hidden px-3 text-xs text-muted-foreground">
		{#if view.readout}
			<span class="shrink-0 font-medium text-foreground">
				{view.readout.lap === 0 ? "Grid" : `Lap ${view.readout.lap}`}{#if view.readout.flag}<span class="font-normal text-muted-foreground">
						· {view.readout.flag}</span
					>{/if}
			</span>
			<span class="flex min-w-0 flex-1 items-center gap-x-4 overflow-hidden">
			{#each view.readout.rows as r (r.id)}
				<span class="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
					<span class="h-0.5 w-3 rounded-full" style="background:{r.color}"></span>
					{r.abbr}
					<span class="text-foreground">{r.value}</span>
					{#if r.compound}
						<span
							class="h-1.5 w-1.5 rounded-full"
							style="background:{COMPOUND_COLORS[r.compound] ?? COMPOUND_COLORS.UNKNOWN}"
							title={r.compound.toLowerCase()}
						></span>
					{/if}
				</span>
			{/each}
			</span>
			{#if view.readout.lap > 0 && view.selected.length > 0}
				<span class="flex shrink-0 items-center gap-3">
					<a href={view.replayUrl(view.readout.lap)} class="hover:text-foreground">Replay lap {view.readout.lap}</a>
					<a href={view.telemetryUrl(view.readout.lap)} class="hover:text-foreground">Telemetry</a>
				</span>
			{/if}
		{:else}
			<span>Hover for lap details, click to pin a lap. Click a driver to compare.</span>
		{/if}
	</div>

	<div class="relative h-72 sm:h-96">
		<div class="absolute inset-0">
			<SyncedTelemetryChart
				fill
				isLast
				compact
				series={view.series}
				xAccessor={(d: RacePoint) => d.lap}
				yAccessor={(d: RacePoint) => d.value}
				label=""
				xDomain={view.xDomain}
				onZoom={(d) => (view.xDomain = d)}
				hoverX={view.hoverLap}
				onHover={(x) => (x !== null || view.pinnedLap !== null) && view.setHover(x)}
				onClick={view.pin}
				highlights={view.highlights}
				highlightOpacity={0.06}
				yDomain={view.yDomain}
				yReversed={view.metric !== "lap"}
				lockYAxis={view.metric === "position"}
				points={view.metric === "lap"}
				xTickFormat={(v) => (v === 0 ? "Grid" : Number.isInteger(v) ? `L${v}` : "")}
				yTickFormat={view.formatTick}
				formatValue={view.formatValue}
				showLegend={false}
				showReadout={false}
			/>
		</div>
	</div>

	<TyreStrip {view} />
</section>
