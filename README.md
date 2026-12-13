[![Svelte](https://img.shields.io/badge/Svelte-%23f1413d.svg?style=for-the-badge&logo=svelte&logoColor=white)](https://svelte.dev) [![Formula 1](https://img.shields.io/badge/Formula%201-E10600.svg?style=for-the-badge&logo=f1&logoColor=white)](https://openf1.org/) [![GitHub stars](https://img.shields.io/github/stars/Chiroyce1/FullThrottle.svg?style=for-the-badge&logo=github)](https://github.com/Chiroyce1/FullThrottle/stargazers)

[![FullThrottle](/static/og.png)](https://fullthrottle.chiroyce.dev/)

**[FullThrottle](https://fullthrottle.chiroyce.dev/)** is a fast, free and open-source Formula 1 analysis app that runs entirely in your browser: telemetry, session replays, race analysis and season standings, linked together.

---

## Features

- **Telemetry:** scrub along a lap to see speed, throttle, braking, RPM and gear, with a track map that follows the cursor and the delta to another lap.
- **Head-to-head comparisons:** overlay up to 4 laps across drivers, tyre compounds, sessions and seasons to see where lap time was won or lost.
- **Corner analysis and lift & coast:** minimum speeds and head-to-head deltas for every corner, and the segments where a driver lifts early to save tyres or energy.
- **Session replays:** every race, qualifying, practice and pre-season test, with live timing, the whole field on the track map and lap traces. Jump to any lap, safety car, VSC or red flag, or to a driver's fastest lap, and switch sessions without leaving the page.
- **Qualifying:** the official order with each driver's Q1/Q2/Q3 time and the gap to the fastest time in their phase.
- **Race analysis:** lap times, gaps and positions for the whole field on one lap axis, with every tyre stint and the safety car periods.
- **Season standings:** the drivers' and constructors' championships, with points after every round and each round's points.
- **Linked throughout:** open the lap you're watching in telemetry, or watch a telemetry lap in the replay, in one click.

---

## How it works under the hood

FullThrottle is built **edge-first and client-driven**. There is no server slicing data per request: the browser downloads a session once and does the work itself.

- **Frontend:** [SvelteKit](https://kit.svelte.dev/) (Svelte 5), hosted on Cloudflare Pages.
- **Visualizations:** [D3.js](https://d3js.org/) for the charts and track maps.
- **Data:**
  - Telemetry comes from [OpenF1](https://openf1.org), an open REST API for Formula 1 data. Official classifications, grids and Q1/Q2/Q3 times come from [Jolpica](https://github.com/jolpica/jolpica-f1).
  - Car data and position streams are aligned with time-weighted interpolation and saved as zstd-compressed Parquet at about 8 Hz, with a JSON file of session metadata alongside.
  - Everything is published to a [Hugging Face dataset](https://huggingface.co/datasets/fullthrottlef1/fullthrottle) and served from its CDN. A race is about 20–25 MB of Parquet; practice and qualifying are smaller.
- **In the browser:**
  - Parquet is decoded with [`hyparquet`](https://github.com/hyparam/hyparquet). Once a session is loaded, switching drivers and laps is instant.
  - Session files are kept in the browser's Cache API, so a second visit only checks they are still current.
  - Replay and telemetry share the session in memory: moving between them for the same session doesn't download or parse anything again.
  - Race analysis reads only the columns it needs, and the season page reads one small summary file per year (a few KB) rather than every race.

## Data Pipeline

New sessions are ingested automatically. A GitHub Actions job runs hourly over race weekends (Friday to Monday morning, UTC): it ingests each session once it has finished, fills in official results and Q times once Jolpica publishes them, rebuilds the session index and season summaries, and uploads the changed files to Hugging Face. If a driver's telemetry can't be processed, the session isn't saved and the job fails, so nothing goes missing silently.

To run the same pipeline yourself, using OpenF1 (no F1 TV subscription needed):

```bash
cd ingest
pip install -r requirements.txt

# Ingest new sessions, add official results, rebuild metadata and season summaries
python3 sync.py 2026
```

### Using FastF1 Locally

If you have an active F1 TV subscription and prefer sourcing telemetry via [FastF1](https://github.com/theOehrly/Fast-F1), you can run the pipeline locally with the `--fastf1` flag:

```bash
# Ingest using FastF1 (automatically falls back to OpenF1 if F1 TV auth fails)
python3 sync.py 2026 --fastf1
```

> **Note:** FastF1 access for recent sessions requires F1 TV authentication. Automated CI runs always default to OpenF1 as it needs no authentication.

To backfill enrichments (weather time series, official results, Q times) on sessions you already have, without re-downloading them:

```bash
python3 backfill.py --year 2026
```

---

## Running Locally

### Prerequisites

- [Bun](https://bun.sh/)
- Python 3.10+ (only for the ingest scripts or downloading the dataset)

### Setup

1. **Clone the repository:**

   ```bash
   git clone https://github.com/Chiroyce1/FullThrottle.git
   cd FullThrottle
   ```

2. **Install dependencies:**

   ```bash
   bun install
   ```

3. **Get the data.** In development the app reads sessions from `static/data`. Download the season you want (2026 is about 2 GB, 2025 about 1 GB):

   ```bash
   pip install huggingface_hub
   hf download fullthrottlef1/fullthrottle --repo-type dataset --include "2026/*" --local-dir ./static/data
   ```

   Or skip the download and read straight from Hugging Face, as the live site does:

   ```bash
   VITE_DATA=hf bun run dev
   ```

4. **Start the local dev server:**

   ```bash
   bun run dev
   ```

   Open `http://localhost:5173` in your browser.

### Tests

The app's tests run on real session data (Vitest):

```bash
bun run test
```

Type checks and UI lint:

```bash
bun run check
```

The ingest pipeline's tests:

```bash
python3 -m unittest discover ingest
```

---

## Contributing & Community

FullThrottle is an open project built by [chiroyce](https://chiroyce.dev).

If you spot bugs, want to improve the telemetry systems, or have an idea for a cool new metric, feedback and contributions are very welcome!

- Found a bug or have a suggestion? Open an [issue](https://github.com/Chiroyce1/FullThrottle/issues/new).
- Want to contribute code? Feel free to submit a PR!

---

## Disclaimer

FullThrottle is an unofficial, non-commercial fan project. It is not associated, endorsed, or affiliated in any way with Formula 1, FIA, Liberty Media, or Formula One Management. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are registered trademarks of Formula One Licensing B.V.

## License

- **Code:** [AGPLv3](LICENSE).
- **Data:** sessions ingested from [OpenF1](https://openf1.org) are derived from OpenF1 data and shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), as OpenF1 is. Earlier sessions were built with [FastF1](https://github.com/theOehrly/Fast-F1) (MIT).
