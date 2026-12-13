import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";
import { latestYear, loadYears, raceYears } from "$lib/metadata";

/** /season opens the latest season. */
export const load: PageLoad = async ({ fetch }) => {
	const year = latestYear(raceYears(await loadYears(fetch)));
	redirect(307, year ? `/season/${year.year}` : "/");
};
