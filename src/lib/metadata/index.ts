import type { YearEntry } from "./types";

export * from "./types";
export * from "./seo";

export interface ReplaySessionMeta {
	year: number;
	round: number;
	roundName: string;
	country?: string;
	location?: string;
	circuit?: string;
	date?: string;
	sessionCode: string;
	sessionLabel: string;
}

export function findSessionMeta(
	years: YearEntry[] | undefined,
	year: string | number,
	round: string | number,
	sessionCode: string,
): ReplaySessionMeta | null {
	const y = years?.find((item) => String(item.year) === String(year));
	const r = y?.rounds.find((item) => String(item.round) === String(round));
	const s = r?.sessions.find(
		(item) => item.code.toLowerCase() === String(sessionCode).toLowerCase(),
	);

	if (!y || !r || !s) return null;

	return {
		year: y.year,
		round: r.round,
		roundName: r.name,
		country: r.country,
		location: r.location,
		circuit: r.circuit,
		date: r.date,
		sessionCode: s.code,
		sessionLabel: s.label,
	};
}

/** The session index (metadata.json); empty if it can't be fetched. */
export async function loadYears(fetch: typeof globalThis.fetch): Promise<YearEntry[]> {
	try {
		const res = await fetch("/metadata.json");
		if (!res.ok) return [];
		return ((await res.json()) as { years: YearEntry[] }).years ?? [];
	} catch (e) {
		console.error("Failed to fetch metadata.json:", e);
		return [];
	}
}

/** A session's metadata.json entry, for page titles. Null if it can't be found. */
export async function loadSessionMeta(
	fetch: typeof globalThis.fetch,
	{ year, round, session }: { year: string; round: string; session: string },
): Promise<ReplaySessionMeta | null> {
	return findSessionMeta(await loadYears(fetch), year, round, session);
}

/** Only rounds with a race or sprint, and only those sessions. */
export function raceYears(years: YearEntry[]): YearEntry[] {
	return years
		.map((y) => ({
			...y,
			rounds: y.rounds
				.map((r) => ({ ...r, sessions: r.sessions.filter((s) => s.code === "r" || s.code === "s") }))
				.filter((r) => r.sessions.length > 0),
		}))
		.filter((y) => y.rounds.length > 0);
}
