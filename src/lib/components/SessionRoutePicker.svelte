<script lang="ts">
	import { goto } from "$app/navigation";
	import SessionSelects from "$lib/components/SessionSelects.svelte";
	import type { YearEntry } from "$lib/metadata/types";

	/**
	 * Season, Grand Prix and session selects that open `${base}/year/round/session`.
	 * On a new season or Grand Prix it keeps the current session type when that
	 * round has it, else the race, else the first session.
	 */
	let {
		years,
		year,
		round,
		session,
		base,
	}: { years: YearEntry[]; year: string; round: string; session: string; base: "/race" | "/replay" } = $props();

	function open(y: string, r?: string, s?: string) {
		const yearData = years.find((x) => String(x.year) === y);
		const roundData = r
			? yearData?.rounds.find((x) => String(x.round) === r)
			: [...(yearData?.rounds ?? [])].sort((a, b) => b.round - a.round)[0];
		const codes = roundData?.sessions.map((x) => x.code) ?? [];
		const code = s ?? [session, "r"].find((c) => codes.includes(c)) ?? codes[0];
		if (yearData && roundData && code) goto(`${base}/${y}/${roundData.round}/${code}`);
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
	class="grid w-full max-w-lg grid-cols-[6rem_minmax(0,1fr)_8rem] gap-2"
/>
