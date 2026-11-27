<script lang="ts">
	import { goto } from "$app/navigation";
	import SessionSelects from "$lib/components/SessionSelects.svelte";
	import type { YearEntry } from "$lib/metadata/types";

	/** Season, Grand Prix and race/sprint; a change opens that race. `years` holds only races and sprints. */
	let { years, year, round, session }: { years: YearEntry[]; year: string; round: string; session: string } =
		$props();

	function open(y: string, r?: string, s?: string) {
		const yearData = years.find((x) => String(x.year) === y);
		const roundData = r
			? yearData?.rounds.find((x) => String(x.round) === r)
			: [...(yearData?.rounds ?? [])].sort((a, b) => b.round - a.round)[0];
		const code = s ?? roundData?.sessions.find((x) => x.code === "r")?.code ?? roundData?.sessions[0]?.code;
		if (yearData && roundData && code) goto(`/race/${y}/${roundData.round}/${code}`);
	}
</script>

<SessionSelects
	{years}
	{year}
	{round}
	{session}
	onyear={(y) => open(y)}
	onround={(r) => open(year, r)}
	onsession={(s) => open(year, round, s)}
	class="grid w-full max-w-lg grid-cols-[5rem_minmax(0,1fr)_6rem] gap-2"
/>
