import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";
import { latestRound, latestYear, loadYears, raceYears } from "$lib/metadata";

/** /race opens the latest race. */
export const load: PageLoad = async ({ fetch }) => {
	const year = latestYear(raceYears(await loadYears(fetch)));
	const round = latestRound(year);
	const session = round?.sessions.find((s) => s.code === "r") ?? round?.sessions[0];
	if (year && round && session) redirect(307, `/race/${year.year}/${round.round}/${session.code}`);
	redirect(307, "/");
};
