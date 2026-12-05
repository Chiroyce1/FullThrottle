<script lang="ts">
	import type { RaceView } from "$lib/race/race-view.svelte";
	import { cn, formatLapTime } from "$lib/utils";

	/** Final order with grid, stops and best lap. A row toggles that driver in the chart. */
	let { view }: { view: RaceView } = $props();

	const fastest = $derived(
		Math.min(...view.drivers.map((d) => d.bestLap ?? Infinity).filter(Number.isFinite)),
	);
</script>

<section class="panel flex min-w-0 flex-col overflow-hidden">
	<div class="flex h-10 items-center border-b border-border px-3">
		<h2 class="text-xs font-medium text-foreground">Classification</h2>
	</div>
	<div class="grid grid-cols-[2rem_minmax(0,1fr)_3.5rem_3rem_4.5rem] gap-x-2 px-3 py-1.5 text-2xs text-muted-foreground">
		<span>Pos</span><span>Driver</span><span class="text-right">Grid</span><span class="text-right">Stops</span><span class="text-right">Best</span>
	</div>
	<ol class="min-h-0 overflow-y-auto">
		{#each view.drivers as d (d.id)}
			{@const picked = view.selected.includes(d.id)}
			{@const gained = d.grid && d.position && !d.out ? d.grid - d.position : 0}
			<li>
				<button
					type="button"
					onclick={() => view.toggle(d.id)}
					aria-pressed={picked}
					class={cn(
						"grid h-8 w-full grid-cols-[2rem_minmax(0,1fr)_3.5rem_3rem_4.5rem] items-center gap-x-2 px-3 text-left text-xs transition-colors",
						picked ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
					)}
				>
					<span class="font-mono tabular-nums">{d.out || d.position === null ? "–" : d.position}</span>
					<span class="flex min-w-0 items-center gap-2">
						<span class="h-3 w-0.5 shrink-0 rounded-full" style="background:{d.color}"></span>
						<span class="font-mono">{d.abbr}</span>
						{#if d.out}<span class="text-2xs text-muted-foreground">{d.out}</span>{/if}
					</span>
					<span class="text-right font-mono tabular-nums">
						{d.grid === null ? "–" : d.grid === 0 ? "Pit" : d.grid}{#if gained !== 0}<span class="ml-1 text-2xs text-muted-foreground"
								>{gained > 0 ? `+${gained}` : gained}</span
							>{/if}
					</span>
					<span class="text-right font-mono tabular-nums">{d.stops}</span>
					<span class={cn("text-right font-mono tabular-nums", d.bestLap === fastest && "text-foreground")}>
						{formatLapTime(d.bestLap)}
					</span>
				</button>
			</li>
		{/each}
	</ol>
</section>
