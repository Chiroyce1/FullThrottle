<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { PageData } from "./$types";
	import SEO from "$lib/components/SEO.svelte";
	import AppHeader from "$lib/components/AppHeader.svelte";
	import SearchableSelect from "$lib/components/SearchableSelect.svelte";
	import { LoadingState, Notice, Toggle } from "$lib/components/app";
	import SeasonChart from "$lib/components/season/SeasonChart.svelte";
	import SeasonPodium from "$lib/components/season/SeasonPodium.svelte";
	import SeasonRounds from "$lib/components/season/SeasonRounds.svelte";
	import SeasonStandings from "$lib/components/season/SeasonStandings.svelte";
	import { formatPoints, SeasonView } from "$lib/season/season-view.svelte";

	let { data }: { data: PageData } = $props();

	const year = $derived(page.params.year ?? "");
	const view = new SeasonView(() => data.years.find((y) => String(y.year) === page.params.year));
	const yearOptions = $derived(data.years.map((y) => ({ value: String(y.year), label: String(y.year) })));
</script>

<SEO
	title="{year} Formula 1 season standings"
	description="The {year} drivers' and constructors' championships: standings, points after every round, and each round's points."
	path={page.url.pathname}
/>

<div class="flex min-h-dvh flex-col bg-background text-foreground">
	<AppHeader variant="compact">
		{#snippet breadcrumb()}
			<span class="text-foreground">{year} season</span>
		{/snippet}
	</AppHeader>

	<main class="flex flex-1 flex-col gap-3 p-3">
		<div class="flex flex-wrap items-center gap-3">
			<div class="w-24">
				<SearchableSelect
					value={year}
					options={yearOptions}
					placeholder={year || "Season"}
					searchPlaceholder="Search season…"
					triggerClass="h-8 w-full rounded-md border-border bg-background text-sm font-normal text-foreground transition-colors hover:border-border-strong"
					onchange={(y) => goto(`/season/${y}`)}
				/>
			</div>
			<div class="flex items-center gap-1" role="group" aria-label="Championship">
				<Toggle pressed={view.kind === "drivers"} onclick={() => view.setKind("drivers")}>Drivers</Toggle>
				<Toggle pressed={view.kind === "teams"} onclick={() => view.setKind("teams")}>Constructors</Toggle>
			</div>
			{#if view.rounds.length}
				<span class="text-xs text-muted-foreground">After {view.rounds.length} {view.rounds.length === 1 ? "round" : "rounds"}</span>
			{/if}
		</div>

		{#if view.pending.length && !view.error}
			<Notice tone="info" class="rounded-md border">
				Results for {view.pending.join(", ")} aren't published yet, so {view.pending.length === 1 ? "it isn't" : "they aren't"} counted.
			</Notice>
		{/if}
		{#if view.kind === "teams" && view.season?.unattributed.length}
			<Notice tone="info" class="rounded-md border">
				{view.season.unattributed.map((u) => `${u.id} (${formatPoints(u.points)} ${u.points === 1 ? "pt" : "pts"})`).join(", ")}
				{view.season.unattributed.length === 1 ? "has" : "have"} no team in the data, so no constructor is credited.
			</Notice>
		{/if}
		{#if view.missing.length && !view.error}
			<Notice class="rounded-md border">
				Couldn't load {view.missing.join(", ")}, so these standings leave {view.missing.length === 1 ? "it" : "them"} out.
			</Notice>
		{/if}

		{#if view.isLoading}
			<LoadingState label="Loading season…" class="panel" />
		{:else if view.error}
			<div class="panel flex flex-1 items-center justify-center py-24">
				<p class="text-sm text-muted-foreground">{view.error}</p>
			</div>
		{:else}
			<SeasonPodium {view} />
			<div class="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
				<SeasonChart {view} />
				<!-- As tall as the chart on wide screens; the table scrolls inside. -->
				<div class="xl:relative">
					<div class="flex xl:absolute xl:inset-0">
						<SeasonStandings {view} />
					</div>
				</div>
			</div>
			<SeasonRounds {view} {year} />
		{/if}
	</main>
</div>
