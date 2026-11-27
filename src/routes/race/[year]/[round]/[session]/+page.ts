import type { PageLoad } from "./$types";
import { findSessionMeta, loadYears, raceYears } from "$lib/metadata";

export const load: PageLoad = async ({ params, fetch }) => {
	const years = await loadYears(fetch);
	return {
		years: raceYears(years),
		sessionMeta: findSessionMeta(years, params.year, params.round, params.session),
	};
};
