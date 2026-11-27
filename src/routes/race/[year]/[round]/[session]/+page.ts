import type { PageLoad } from "./$types";
import { loadSessionMeta } from "$lib/metadata";

export const load: PageLoad = async ({ params, fetch }) => ({
	sessionMeta: await loadSessionMeta(fetch, params),
});
