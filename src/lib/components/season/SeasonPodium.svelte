<script lang="ts">
	import { formatPoints, type SeasonView } from "$lib/season/season-view.svelte";

	/** The top three, with each one's gap to the leader. */
	let { view }: { view: SeasonView } = $props();

	const top = $derived(view.standings.slice(0, 3));
</script>

<ol class="grid gap-3 sm:grid-cols-3">
	{#each top as s (s.id)}
		<li class="panel flex items-center gap-3 px-4 py-3">
			<span class="font-mono text-2xl tabular-nums text-muted-foreground">{s.position}</span>
			<span class="h-8 w-1 shrink-0 rounded-full" style="background:{s.color}"></span>
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="truncate text-base font-medium text-foreground">{s.label}</span>
				<span class="truncate text-xs text-muted-foreground">
					{s.team ?? `${s.wins} ${s.wins === 1 ? "win" : "wins"}`}
				</span>
			</span>
			<span class="flex flex-col items-end">
				<span class="font-mono text-xl tabular-nums text-foreground">{formatPoints(s.points)}</span>
				<span class="font-mono text-xs tabular-nums text-muted-foreground">
					{s.position === 1 ? "pts" : `−${formatPoints(top[0].points - s.points)}`}
				</span>
			</span>
		</li>
	{/each}
</ol>
