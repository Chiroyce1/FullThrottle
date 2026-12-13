<script lang="ts">
	import type { ReplayView } from "$lib/replay/replay-view.svelte";
	import { formatSessionTime } from "$lib/utils";

	/** Session time scrubber over the track status history, as wide as the page. */
	let { view }: { view: ReplayView } = $props();
	const engine = $derived(view.engine);
</script>

<div class="flex flex-col gap-2 px-4 py-3">
	<input
		type="range"
		step="any"
		aria-label="Session time"
		min={engine.minSessionTime}
		max={engine.maxSessionTime}
		value={view.globalTime}
		aria-valuetext={formatSessionTime(view.globalTime)}
		oninput={(e) => view.seek(parseFloat(e.currentTarget.value))}
		class="scrubber h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border-strong"
	/>
	<div
		class="h-1.5 w-full overflow-hidden rounded-full opacity-80"
		style={view.trackStatusGradient}
		role="img"
		aria-label="Track status over the session"
	></div>
</div>

<style>
	.scrubber::-webkit-slider-thumb {
		appearance: none;
		width: 14px;
		height: 14px;
		border: 0;
		border-radius: 9999px;
		background: var(--primary);
	}
	.scrubber::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: 0;
		border-radius: 9999px;
		background: var(--primary);
	}
</style>
