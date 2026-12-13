import type { PageLoad } from "./$types";
import { loadYears, raceYears } from "$lib/metadata";

export const load: PageLoad = async ({ fetch }) => ({ years: raceYears(await loadYears(fetch)) });
