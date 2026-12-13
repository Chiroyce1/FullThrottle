<script lang="ts">
	import { page } from "$app/state";
	import type { PageData } from "./$types";
	import SEO from "$lib/components/SEO.svelte";
	import AppHeader from "$lib/components/AppHeader.svelte";
	import { LoadingState, Notice } from "$lib/components/app";
	import RaceChart from "$lib/components/race/RaceChart.svelte";
	import RaceClassification from "$lib/components/race/RaceClassification.svelte";
	import SessionRoutePicker from "$lib/components/SessionRoutePicker.svelte";
	import { RaceView } from "$lib/race/race-view.svelte";

	let { data }: { data: PageData } = $props();

	const view = new RaceView(() => page.params);
	const meta = $derived(data?.sessionMeta);
</script>

<SEO
	title={meta ? `${meta.year} ${meta.roundName} ${meta.sessionLabel.toLowerCase()} analysis` : "Race analysis"}
	description="Lap-by-lap pace for the whole field, broken down by tyre stint: lap times, gaps, positions and strategy."
	path={page.url.pathname}
/>

<div class="flex min-h-dvh flex-col bg-background text-foreground">
	<AppHeader variant="compact">
		{#snippet breadcrumb()}
			<span class="text-foreground">{page.params.year} · {view.sessionName}</span>
		{/snippet}
	</AppHeader>

	<main class="flex flex-1 flex-col gap-3 p-3">
		<SessionRoutePicker
			base="/race"
			years={data.years}
			year={page.params.year ?? ""}
			round={page.params.round ?? ""}
			session={page.params.session?.toLowerCase() ?? ""}
		/>
		{#if view.telemetryIssue}
			<Notice class="rounded-md border">
				{view.telemetryIssue.message ||
					`Telemetry data has known issues for ${view.telemetryIssue.name || "this session"}.`}
			</Notice>
		{/if}

		{#if view.isLoading}
			<LoadingState label="Loading race…" class="panel" />
		{:else if view.error}
			<div class="panel flex flex-1 items-center justify-center py-24">
				<p class="text-sm text-muted-foreground">{view.error}</p>
			</div>
		{:else}
			{#if !view.hasResults}
				<Notice tone="info" class="rounded-md border">
					Official results aren't published yet, so drivers are listed in the order they finished on the road.
				</Notice>
			{/if}
			{#if !view.hasStatus}
				<Notice tone="info" class="rounded-md border">
					No safety car, VSC or red flag periods in this race's data, so no laps are shaded.
				</Notice>
			{/if}
			<div class="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
				<RaceChart {view} />
				<RaceClassification {view} />
			</div>
		{/if}
	</main>
</div>
