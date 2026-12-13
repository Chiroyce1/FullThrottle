<script lang="ts">
	import { formatPoints, type SeasonView } from "$lib/season/season-view.svelte";

	/** Points per round for every entry, in standings order. A round header opens its race analysis. */
	let { view, year }: { view: SeasonView; year: string } = $props();
</script>

<section class="panel flex min-w-0 flex-col overflow-hidden">
	<div class="flex h-10 items-center border-b border-border px-3">
		<h2 class="text-xs font-medium text-foreground">Points by round</h2>
		<span class="ml-auto text-2xs text-muted-foreground">Sprint and race points together</span>
	</div>
	<div class="overflow-x-auto">
		<table class="w-full border-collapse text-xs">
			<thead>
				<tr class="text-2xs text-muted-foreground">
					<th class="sticky left-0 z-10 bg-card px-3 py-1.5 text-left font-normal">
						{view.kind === "drivers" ? "Driver" : "Team"}
					</th>
					{#each view.rounds as r (r.round)}
						<th class="px-1.5 py-1.5 text-right font-normal">
							<a
								href="/race/{year}/{r.round}/{r.hasRace ? 'r' : 's'}"
								title="{r.name}{r.hasSprint ? ' (sprint weekend)' : ''}"
								class="hover:text-foreground">R{r.round}{r.hasSprint ? "*" : ""}</a
							>
						</th>
					{/each}
					<th class="px-3 py-1.5 text-right font-normal">Pts</th>
				</tr>
			</thead>
			<tbody>
				{#each view.standings as s (s.id)}
					<tr class="border-t border-border">
						<th class="sticky left-0 z-10 bg-card px-3 py-1 text-left font-normal">
							<span class="flex items-center gap-2 whitespace-nowrap">
								<span class="h-3 w-0.5 shrink-0 rounded-full" style="background:{s.color}"></span>
								<span class="text-foreground {view.kind === 'drivers' ? 'font-mono' : ''}">{s.label}</span>
							</span>
						</th>
						{#each s.perRound as p, i (i)}
							<td class="px-1.5 py-1 text-right font-mono tabular-nums {p ? 'text-foreground' : 'text-muted-foreground/50'}">
								{p ? formatPoints(p) : "·"}
							</td>
						{/each}
						<td class="px-3 py-1 text-right font-mono tabular-nums text-foreground">{formatPoints(s.points)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if view.rounds.some((r) => r.hasSprint)}
		<p class="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">* Sprint weekend</p>
	{/if}
</section>
