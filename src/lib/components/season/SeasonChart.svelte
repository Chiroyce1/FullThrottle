<script lang="ts">
	import SyncedTelemetryChart from "$lib/components/SyncedTelemetryChart.svelte";
	import { Toggle } from "$lib/components/app";
	import { formatPoints, METRICS, type SeasonPoint, type SeasonView } from "$lib/season/season-view.svelte";

	/** Points over the season, one round per step: running total or each round's haul. */
	let { view }: { view: SeasonView } = $props();
</script>

<section
	class="panel flex min-w-0 flex-col overflow-hidden"
	role="group"
	aria-label="Season chart"
	onmouseleave={() => view.setHover(null)}
	ontouchcancel={() => view.setHover(null)}
>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-1.5">
		<div class="flex items-center gap-1" role="group" aria-label="Chart">
			{#each METRICS as m (m.id)}
				<Toggle pressed={view.metric === m.id} onclick={() => (view.metric = m.id)}>{m.label}</Toggle>
			{/each}
		</div>
	</div>

	<div class="flex h-8 items-center gap-x-4 overflow-hidden px-3 text-xs text-muted-foreground">
		{#if view.readout}
			<span class="shrink-0 font-medium text-foreground">
				R{view.readout.round.round} · {view.readout.round.name}
			</span>
			<span class="flex min-w-0 flex-1 items-center gap-x-4 overflow-hidden">
				{#each view.readout.values as v (v.id)}
					<span class="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
						<span class="h-0.5 w-3 rounded-full" style="background:{v.color}"></span>
						{v.label}
						<span class="text-foreground">{v.value}</span>
					</span>
				{/each}
			</span>
		{:else}
			<span>Hover for a round's points. Click a name in the standings to compare.</span>
		{/if}
	</div>

	<div class="relative h-72 sm:h-96">
		<div class="absolute inset-0">
			<SyncedTelemetryChart
				fill
				isLast
				compact
				series={view.series}
				xAccessor={(d: SeasonPoint) => d.x}
				yAccessor={(d: SeasonPoint) => d.value}
				label=""
				xDomain={view.xDomain}
				onZoom={() => {}}
				hoverX={view.hoverX}
				onHover={view.setHover}
				yDomain={view.yDomain}
				lockYAxis
				points={view.metric === "round"}
				xTickFormat={view.formatTick}
				yTickFormat={(v) => formatPoints(v)}
				formatValue={(v) => formatPoints(v)}
				showLegend={false}
				showReadout={false}
			/>
		</div>
	</div>
</section>
