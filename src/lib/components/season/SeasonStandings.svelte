<script lang="ts">
	import { formatPoints, type SeasonView } from "$lib/season/season-view.svelte";
	import { cn } from "$lib/utils";

	/** The championship table. A row toggles that entry in the chart. */
	let { view }: { view: SeasonView } = $props();

	const cols = "grid-cols-[2rem_minmax(0,1fr)_3.5rem_2.5rem_2.5rem]";
</script>

<section class="panel flex min-w-0 flex-1 flex-col overflow-hidden">
	<div class="flex h-10 items-center border-b border-border px-3">
		<h2 class="text-xs font-medium text-foreground">
			{view.kind === "drivers" ? "Drivers' championship" : "Constructors' championship"}
		</h2>
	</div>
	<div class="grid {cols} gap-x-2 px-3 py-1.5 text-2xs text-muted-foreground">
		<span>Pos</span><span>{view.kind === "drivers" ? "Driver" : "Team"}</span><span class="text-right">Pts</span><span
			class="text-right"
			title="Grand Prix wins">Wins</span
		><span class="text-right" title="Grand Prix podiums">Pod</span>
	</div>
	<ol class="min-h-0 overflow-y-auto">
		{#each view.standings as s (s.id)}
			{@const picked = view.selected.includes(s.id)}
			<li>
				<button
					type="button"
					onclick={() => view.toggle(s.id)}
					aria-pressed={picked}
					class={cn(
						`grid h-8 w-full ${cols} items-center gap-x-2 px-3 text-left text-xs transition-colors`,
						picked ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
					)}
				>
					<span class="font-mono tabular-nums">{s.position}</span>
					<span class="flex min-w-0 items-center gap-2">
						<span class="h-3 w-0.5 shrink-0 rounded-full" style="background:{s.color}"></span>
						<span class={cn("truncate", view.kind === "drivers" && "font-mono")}>{s.label}</span>
						{#if s.team}<span class="truncate text-2xs text-muted-foreground">{s.team}</span>{/if}
					</span>
					<span class="text-right font-mono tabular-nums text-foreground">{formatPoints(s.points)}</span>
					<span class="text-right font-mono tabular-nums">{s.wins || "–"}</span>
					<span class="text-right font-mono tabular-nums">{s.podiums || "–"}</span>
				</button>
			</li>
		{/each}
	</ol>
</section>
