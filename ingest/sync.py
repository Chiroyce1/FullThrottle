"""
Orchestrator for the telemetry ingest pipeline.
Runs the steps in order:
  1. ingest_openf1.py    - fetch and convert new sessions (defaults to OpenF1, zero credentials)
  2. backfill.py         - enrich saved sessions (quali phases, weather, classification)
  3. build_metadata.py   - compile static/metadata.json
     build_season.py     - the season page's one-file summary
  4. upload.py           - (optional) commit to Hugging Face CDN

Usage:
  python ingest/sync.py 2026 --upload
  python ingest/sync.py 2026 --round 18 --session r --upload
"""

import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def run_step(label, cmd, stop=True):
    """Runs a step; a failure stops the sync unless `stop` is False. True if it succeeded."""
    print(f"\n===== {label} =====")
    print(f"$ {' '.join(cmd)}")
    result = subprocess.run(cmd, cwd=HERE)
    if result.returncode != 0 and stop:
        print(f"Step failed ({label}), stopping.")
        sys.exit(result.returncode)
    return result.returncode == 0


def fetch_awaiting_results(year, data_dir):
    """Saves recent sessions that are still missing official results into data_dir,
    so backfill fills them and the upload publishes them again."""
    from check_pending import check_pending

    _, _, awaiting = check_pending(year)
    for name, meta in awaiting.items():
        path = os.path.join(data_dir, f"{name}.json")
        if os.path.exists(path):
            continue
        os.makedirs(data_dir, exist_ok=True)
        with open(path, "w") as f:
            json.dump(meta, f, indent=4)
        print(f"fetched {name} from Hugging Face: no official results yet")


def main():
    parser = argparse.ArgumentParser(description="Sync local F1 data end to end.")
    parser.add_argument("year", nargs="?", type=int, default=2026)
    parser.add_argument("--round", dest="rounds", action="append", type=int, default=[])
    parser.add_argument("--session", dest="sessions", action="append", default=[])
    parser.add_argument("--fastf1", action="store_true", help="Use FastF1 instead of default OpenF1.")
    parser.add_argument("--openf1", action="store_true", default=True, help=argparse.SUPPRESS)
    parser.add_argument("--skip-ingest", action="store_true")
    parser.add_argument("--skip-backfill", action="store_true")
    parser.add_argument("--skip-patches", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--skip-metadata", action="store_true")
    parser.add_argument("--upload", action="store_true", help="Push to Hugging Face at the end.")
    parser.add_argument("--force", action="store_true", help="Force re-ingest even if already processed.")
    parser.add_argument("--force-backfill", action="store_true", help="Re-apply all enrichments.")
    parser.add_argument("--force-patches", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    py = sys.executable
    # A failed ingest still lets the sessions that worked through; the sync fails at the end.
    ingest_ok = True

    # 1. New sessions.
    if not args.skip_ingest and not args.dry_run:
        if args.fastf1:
            cmd = [py, "ingest.py", str(args.year)]
            for r in args.rounds or []:
                cmd += ["--round", str(r)]
            for s in args.sessions or []:
                cmd += ["--session", s]
            print(f"\n===== ingest new sessions (FastF1) =====")
            print(f"$ {' '.join(cmd)}")
            result = subprocess.run(cmd, cwd=HERE)
            if result.returncode != 0:
                print("\nFastF1 failed (likely F1 TV 401 gate). Automatically falling back to OpenF1 pipeline...")
                cmd_openf1 = [py, "ingest_openf1.py", str(args.year)]
                for r in args.rounds or []:
                    cmd_openf1 += ["--round", str(r)]
                for s in args.sessions or []:
                    cmd_openf1 += ["--session", s]
                if args.force:
                    cmd_openf1 += ["--force"]
                ingest_ok = run_step("ingest new sessions (OpenF1 fallback)", cmd_openf1, stop=False)
        else:
            cmd = [py, "ingest_openf1.py", str(args.year)]
            for r in args.rounds or []:
                cmd += ["--round", str(r)]
            for s in args.sessions or []:
                cmd += ["--session", s]
            if args.force:
                cmd += ["--force"]
            ingest_ok = run_step("ingest new sessions (OpenF1)", cmd, stop=False)
    else:
        print("\n===== ingest new sessions (skipped) =====")

    # 2. Enrich saved sessions, including anything just ingested.
    if not (args.skip_backfill or args.skip_patches):
        print("\n===== enrich saved sessions =====")
        from backfill import backfill_all

        repo_root = os.path.dirname(HERE)
        data_dir = os.path.join(repo_root, "static", "data", str(args.year))
        if not args.dry_run:
            fetch_awaiting_results(args.year, data_dir)
        if os.path.isdir(data_dir):
            backfill_all(
                data_dir,
                force=(args.force_backfill or args.force_patches),
                dry_run=args.dry_run,
                year=args.year,
                rounds=args.rounds or None,
            )
        else:
            print(f"No local data dir yet: {data_dir}")
    else:
        print("\n===== enrich saved sessions (skipped) =====")

    # 3. Rebuild the session index.
    if not args.skip_metadata and not args.dry_run:
        run_step("rebuild metadata", [py, "build_metadata.py"])
        run_step("rebuild season summary", [py, "build_season.py", str(args.year)])
    else:
        print("\n===== rebuild metadata (skipped) =====")

    # 4. Upload. Explicit only, since this publishes to the live CDN.
    if args.upload and not args.dry_run:
        run_step("upload to Hugging Face", [py, "upload.py"])
    else:
        print("\n===== upload to Hugging Face (skipped, pass --upload) =====")

    if not ingest_ok:
        print("\nSync finished, but some sessions failed to ingest (see above).")
        sys.exit(1)
    print("\nSync complete.")


if __name__ == "__main__":
    main()
