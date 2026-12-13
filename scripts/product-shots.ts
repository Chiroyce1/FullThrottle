import { test, type Browser, type Page } from "@playwright/test";

// Brazil 2026 race, lap 67: VER against NOR.
const COMPARISON = "/telemetry?s=2026~20~r~3~67,2026~20~r~1~67";

async function capture(page: Page, path: string) {
	await page.goto(COMPARISON);
	await page.locator("svg path[stroke]").first().waitFor({ timeout: 30_000 });
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => document.fonts.ready);
	// Hover T12 so the shot shows the live readout, map cursor and corner summary.
	await page.getByRole("button", { name: /^T12\b/ }).hover();
	await page.waitForTimeout(600);
	await page.screenshot({ path });
}

test("landing preview (static/dashboard_preview.png)", async ({ browser }) => {
	const page = await browser.newPage({ viewport: { width: 1391, height: 781 }, deviceScaleFactor: 2 });
	await capture(page, "static/dashboard_preview.png");
});

// Landing carousel: replay and race analysis of Las Vegas 2026 (it has safety car data), dark.
async function darkPage(browser: Browser) {
	const page = await browser.newPage({ viewport: { width: 1391, height: 781 }, deviceScaleFactor: 2, colorScheme: "dark" });
	await page.addInitScript(() => localStorage.setItem("mode-watcher-mode", "dark"));
	return page;
}

test("replay preview (static/replay_preview.png)", async ({ browser }) => {
	test.setTimeout(120_000);
	const page = await darkPage(browser);
	await page.goto("/replay/2026/21/r");
	const scrubber = page.getByLabel("Session time");
	await scrubber.waitFor({ timeout: 60_000 });
	// Before the safety car (field spread out), Verstappen focused, lap traces open.
	await scrubber.evaluate((el: HTMLInputElement) => {
		el.value = String(Number(el.min) + (Number(el.max) - Number(el.min)) * 0.35);
		el.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await page.getByRole("button", { name: /Verstappen/ }).first().click();
	const traces = page.getByRole("button", { name: "Show lap traces" });
	if (await traces.isVisible()) await traces.click();
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(800);
	await page.screenshot({ path: "static/replay_preview.png" });
});

test("race analysis preview (static/race_preview.png)", async ({ browser }) => {
	test.setTimeout(120_000);
	const page = await darkPage(browser);
	await page.goto("/race/2026/21/r");
	const chart = page.getByRole("group", { name: "Race chart" }).locator("svg").first();
	await chart.locator("path[stroke]").first().waitFor({ timeout: 60_000 });
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => document.fonts.ready);
	// Pin a lap after the safety car so the readout shows values and links.
	const box = (await chart.boundingBox())!;
	await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.5);
	await page.waitForTimeout(600);
	await page.screenshot({ path: "static/race_preview.png" });
});

// 2025: a full season with a three-way title fight.
test("season preview (static/season_preview.png)", async ({ browser }) => {
	test.setTimeout(120_000);
	const page = await darkPage(browser);
	await page.goto("/season/2025");
	const chart = page.getByRole("group", { name: "Season chart" }).locator("svg").first();
	await chart.locator("path[stroke]").first().waitFor({ timeout: 60_000 });
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => document.fonts.ready);
	const box = (await chart.boundingBox())!;
	await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5);
	await page.waitForTimeout(600);
	await page.screenshot({ path: "static/season_preview.png" });
});

// Link previews (og:image): the landing hero's wordmark and pitch over the
// product shot above, in the app's own fonts and colours. Run after the
// landing preview so it shows the fresh shot.
test("social card (static/og.png)", async ({ browser }) => {
	const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
	await page.goto("/");
	await page.evaluate(async () => {
		document.documentElement.classList.add("dark");
		document.body.innerHTML = `
			<div style="position:fixed;inset:0;overflow:hidden;background:var(--background);font-family:var(--font-sans)">
				<div style="position:absolute;left:64px;top:56px;right:64px;display:flex;align-items:flex-end;justify-content:space-between;gap:48px">
					<div>
						<p style="margin:0;font-size:18px;color:var(--muted-foreground)">Built by <span style="color:var(--foreground);font-weight:500">chiroyce</span></p>
						<h1 style="margin:10px 0 0;font-size:104px;line-height:0.9;font-weight:800;letter-spacing:-0.045em;color:var(--foreground)">Full<span style="color:var(--primary)">Throttle</span></h1>
					</div>
					<p style="margin:0 0 6px;max-width:420px;font-size:24px;line-height:1.35;color:var(--muted-foreground)">F1 telemetry, session replays, race analysis and season standings in your browser.</p>
				</div>
				<div style="position:absolute;left:64px;top:232px;width:1180px;padding:6px;border:1px solid var(--border-strong);border-radius:12px;background:var(--card)">
					<img src="/dashboard_preview.png" style="display:block;width:100%;border-radius:6px">
				</div>
			</div>`;
		await document.fonts.ready;
		await Promise.all([...document.images].map((img) => img.decode()));
	});
	await page.screenshot({ path: "static/og.png" });
});
