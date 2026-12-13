/**
 * Season standings on real seasons only. tests/fixtures/season/season.json.gz
 * holds every race and sprint of 2025 and 2026 (pinned Hugging Face revision)
 * and the standings computed independently in pandas by
 * tests/fixtures/season/build.py. Rebuild it with that script.
 */
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSeason, type SeasonSession, type Standing } from "./season";

type Expected = Omit<Standing, "label">;
const fixture: Record<string, { sessions: SeasonSession[]; expected: { rounds: number[]; drivers: Expected[]; teams: Expected[] } }> =
	JSON.parse(gunzipSync(readFileSync("tests/fixtures/season/season.json.gz")).toString());

const pick = ({ id, position, points, perRound, cumulative, wins, podiums, team, color }: Expected) => ({
	id,
	position,
	points,
	perRound,
	cumulative,
	wins,
	podiums,
	team,
	color,
});

describe.each(Object.keys(fixture))("%s season", (year) => {
	const { sessions, expected } = fixture[year];
	const season = buildSeason(sessions);

	it("has one round per Grand Prix weekend, in order", () => {
		expect(season.rounds.map((r) => r.round)).toEqual(expected.rounds);
	});

	it("drivers' standings match", () => {
		expect(season.drivers.map(pick)).toEqual(expected.drivers.map(pick));
	});

	it("constructors' standings match", () => {
		expect(season.teams.map(pick)).toEqual(expected.teams.map(pick));
	});

	it("every driver point is a constructor's or listed as unattributed", () => {
		const sum = (xs: { points: number }[]) => xs.reduce((n, x) => n + x.points, 0);
		expect(sum(season.teams) + sum(season.unattributed)).toBe(sum(season.drivers));
	});
});

describe("published results", () => {
	it("2025 ends Norris 423, Verstappen 421, Piastri 410", () => {
		const { drivers } = buildSeason(fixture["2025"].sessions);
		expect(drivers.slice(0, 3).map((d) => [d.id, d.points])).toEqual([
			["NOR", 423],
			["VER", 421],
			["PIA", 410],
		]);
	});

	it("2026 Mexico: Hirakawa's point has no team in the data", () => {
		expect(buildSeason(fixture["2026"].sessions).unattributed).toEqual([{ id: "HIR", points: 1 }]);
	});

	it("2025 constructors: McLaren 833, Mercedes 469, Red Bull 451", () => {
		const { teams } = buildSeason(fixture["2025"].sessions);
		expect(teams.slice(0, 3).map((t) => [t.id, t.points])).toEqual([
			["McLaren", 833],
			["Mercedes", 469],
			["Red Bull Racing", 451],
		]);
	});
});
