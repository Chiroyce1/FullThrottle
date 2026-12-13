/**
 * A season's standings from its race and sprint results: drivers' and
 * constructors' points, round by round. Points are the ones each session's
 * results give; a team scores what its drivers scored for it in that
 * session, so a mid-season seat swap credits the right team.
 */

export interface SeasonResult {
	driver: string | number;
	position: string | number | null;
	points: number | null;
}

export interface SeasonDriverInfo {
	abbreviation: string;
	team?: string | null;
	color?: string | null;
}

/** One race or sprint, as its session JSON gives it. */
export interface SeasonSession {
	round: number;
	name: string;
	code: "r" | "s";
	drivers: Record<string, SeasonDriverInfo>;
	results: SeasonResult[];
}

export interface SeasonRound {
	round: number;
	name: string;
	hasRace: boolean;
	hasSprint: boolean;
}

export interface Standing {
	/** Driver abbreviation, or team name. */
	id: string;
	label: string;
	/** A driver's last team; null for teams. */
	team: string | null;
	color: string;
	position: number;
	points: number;
	/** Points scored in each round (sprint and race together), in `rounds` order. */
	perRound: number[];
	/** Running total after each round. */
	cumulative: number[];
	/** Grand Prix wins and podiums (sprints not counted). */
	wins: number;
	podiums: number;
}

export interface Season {
	rounds: SeasonRound[];
	drivers: Standing[];
	teams: Standing[];
	/** Points the data gives no team for, so no constructor has them. */
	unattributed: { id: string; points: number }[];
}

const FALLBACK_COLOR = "#888888";

const finish = (r: SeasonResult) => {
	const p = Number(r.position);
	return Number.isFinite(p) && p > 0 ? p : null;
};

interface Tally {
	id: string;
	label: string;
	team: string | null;
	color: string;
	perRound: number[];
	/** Grand Prix finishes, for the countback that breaks ties. */
	finishes: number[];
}

/** Most points first; ties go to the most wins, then second places, and so on. */
function rank(tallies: Tally[]): Standing[] {
	const total = (t: Tally) => t.perRound.reduce((a, b) => a + b, 0);
	const countback = (a: Tally, b: Tally) => {
		const worst = Math.max(0, ...a.finishes, ...b.finishes);
		for (let p = 1; p <= worst; p++) {
			const d = b.finishes.filter((f) => f === p).length - a.finishes.filter((f) => f === p).length;
			if (d) return d;
		}
		return a.label.localeCompare(b.label);
	};
	return [...tallies]
		.sort((a, b) => total(b) - total(a) || countback(a, b))
		.map((t, i) => {
			let run = 0;
			return {
				id: t.id,
				label: t.label,
				team: t.team,
				color: t.color,
				position: i + 1,
				points: total(t),
				perRound: t.perRound,
				cumulative: t.perRound.map((p) => (run += p)),
				wins: t.finishes.filter((f) => f === 1).length,
				podiums: t.finishes.filter((f) => f <= 3).length,
			};
		});
}

export function buildSeason(input: SeasonSession[]): Season {
	const sessions = [...input].sort((a, b) => a.round - b.round || (a.code === b.code ? 0 : a.code === "s" ? -1 : 1));
	const rounds: SeasonRound[] = [];
	for (const s of sessions) {
		let r = rounds.find((x) => x.round === s.round);
		if (!r) rounds.push((r = { round: s.round, name: s.name, hasRace: false, hasSprint: false }));
		if (s.code === "r") r.hasRace = true;
		else r.hasSprint = true;
	}
	const roundIndex = new Map(rounds.map((r, i) => [r.round, i]));

	// Who each car number is, latest session last: a session's own list can miss a driver.
	const known = new Map<string, SeasonDriverInfo>();
	for (const s of sessions) for (const [n, d] of Object.entries(s.drivers)) known.set(n, { ...known.get(n), ...d });
	// A team's colour and a driver's team: the latest ones seen.
	const teamColor = new Map<string, string>();
	const lastTeam = new Map<string, string>();
	for (const s of sessions)
		for (const d of Object.values(s.drivers)) {
			if (d.team && d.color) teamColor.set(d.team, d.color);
			if (d.team) lastTeam.set(d.abbreviation, d.team);
		}

	const drivers = new Map<string, Tally>();
	const teams = new Map<string, Tally>();
	const unattributed = new Map<string, number>();
	const tally = (map: Map<string, Tally>, id: string, make: () => Omit<Tally, "perRound" | "finishes">) => {
		let t = map.get(id);
		if (!t) map.set(id, (t = { ...make(), perRound: rounds.map(() => 0), finishes: [] }));
		return t;
	};

	for (const s of sessions) {
		const i = roundIndex.get(s.round)!;
		for (const r of s.results) {
			const n = String(r.driver);
			const info = s.drivers[n] ?? known.get(n);
			const id = info?.abbreviation ?? `#${n}`;
			const team = s.drivers[n]?.team ?? lastTeam.get(id) ?? null;
			const points = r.points ?? 0;
			const pos = finish(r);
			const driver = tally(drivers, id, () => {
				const t = lastTeam.get(id) ?? null;
				return { id, label: id, team: t, color: (t && teamColor.get(t)) || FALLBACK_COLOR };
			});
			driver.perRound[i] += points;
			if (s.code === "r" && pos !== null) driver.finishes.push(pos);
			if (!team) {
				if (points) unattributed.set(id, (unattributed.get(id) ?? 0) + points);
				continue;
			}
			const t = tally(teams, team, () => ({ id: team, label: team, team: null, color: teamColor.get(team) ?? FALLBACK_COLOR }));
			t.perRound[i] += points;
			if (s.code === "r" && pos !== null) t.finishes.push(pos);
		}
	}

	return {
		rounds,
		drivers: rank([...drivers.values()]),
		teams: rank([...teams.values()]),
		unattributed: [...unattributed].map(([id, points]) => ({ id, points })),
	};
}
