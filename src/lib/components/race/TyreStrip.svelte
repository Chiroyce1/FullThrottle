<script lang="ts">
	import { CHART_INSET } from "$lib/components/SyncedTelemetryChart.svelte";
	import { COMPOUND_COLORS } from "$lib/types";
	import type { RaceView } from "$lib/race/race-view.svelte";

	/** Every driver's tyre stints on the chart's lap axis, in classified order. */
	let { view }: { view: RaceView } = $props();

	let width = $state(0);
	const plot = $derived(Math.max(0, width - CHART_INSET.left - CHART_INSET.right));
	const domain = $derived(view.xDomain ?? [0, Math.max(1, view.laps)]);
	const x = (lap: number) => ((lap - domain[0]) / (domain[1] - domain[0])) * plot;

	function bar(first: number, last: number) {
		const a = Math.max(0, x(first - 0.5));
		const b = Math.min(plot, x(last + 0.5));
		return b > a ? { left: a, width: b - a } : null;
	}

	const hover = $derived(view.hoverLap !== null ? x(view.hoverLap) : null);
</script>

<div class="relative px-0 pb-3" bind:clientWidth={width}>
	{#each view.drivers as d (d.id)}
		{@const picked = view.selected.includes(d.id)}
		<button
			type="button"
			class="group flex h-3.5 w-full items-center"
			onclick={() => view.toggle(d.id)}
			aria-pressed={picked}
			aria-label="{d.abbr} tyre stints"
		>
			<span
				class="shrink-0 pr-2 text-right font-mono text-2xs leading-none {picked
					? 'text-foreground'
					: 'text-muted-foreground group-hover:text-foreground'}"
				style="width:{CHART_INSET.left}px">{d.abbr}</span
			>
			<span class="relative h-2 flex-1" style="margin-right:{CHART_INSET.right}px">
				{#each d.stints as s (s.firstLap)}
					{@const b = bar(s.firstLap, s.lastLap)}
					{#if b}
						<span
							class="absolute inset-y-0 rounded-full"
							style="left:{b.left}px;width:{Math.max(1, b.width - 1)}px;background:{COMPOUND_COLORS[
								s.compound
							] ?? COMPOUND_COLORS.UNKNOWN};opacity:{picked ? 1 : 0.35}"
							title="{s.compound.toLowerCase()} · laps {s.firstLap}–{s.lastLap}"
						></span>
					{/if}
				{/each}
			</span>
		</button>
	{/each}
	{#if hover !== null && hover >= 0 && hover <= plot}
		<span
			class="pointer-events-none absolute inset-y-0 w-px bg-foreground/35"
			style="left:{CHART_INSET.left + hover}px"
		></span>
	{/if}
</div>
