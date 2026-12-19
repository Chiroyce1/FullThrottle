"""
Backfill the session JSONs on Hugging Face, from CI (.github/workflows/backfill.yml).

Downloads every session JSON of the given years at the dataset's current
revision, runs backfill.py over them, and commits only the files that
changed, with that revision as the parent: if anything else was pushed in
the meantime the commit is refused rather than overwriting it.

Usage: python backfill_hf.py --year 2025 --year 2026 [--dry-run]
"""

import argparse
import hashlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import fastf1
from huggingface_hub import CommitOperationAdd, HfApi, snapshot_download

from backfill import backfill_all

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "static", "data")


def digest(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def session_files(year: int) -> dict:
    folder = os.path.join(DATA, str(year))
    if not os.path.isdir(folder):
        return {}
    return {
        f"{year}/{name}": digest(os.path.join(folder, name))
        for name in sorted(os.listdir(folder))
        if name.endswith(".json") and "_season" not in name
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", dest="years", action="append", type=int, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Backfill, list the changes, commit nothing.")
    args = parser.parse_args()

    repo = os.getenv("HF_REPO") or "fullthrottlef1/fullthrottle"
    api = HfApi(token=os.getenv("HF_TOKEN") or os.getenv("HF_WRITE_KEY"))
    revision = api.dataset_info(repo).sha
    print(f"{repo} at {revision}")

    snapshot_download(
        repo_id=repo,
        repo_type="dataset",
        revision=revision,
        allow_patterns=[f"{y}/f1_*.json" for y in args.years],
        local_dir=DATA,
    )
    before = {k: v for y in args.years for k, v in session_files(y).items()}
    print(f"Downloaded {len(before)} session JSONs")

    cache = os.environ.get("FASTF1_CACHE", os.path.join(HERE, "..", ".fastf1_cache"))
    os.makedirs(cache, exist_ok=True)
    fastf1.Cache.enable_cache(cache)

    failed = 0
    for year in args.years:
        failed += backfill_all(os.path.join(DATA, str(year)), year=year)[2]

    after = {k: v for y in args.years for k, v in session_files(y).items()}
    changed = sorted(k for k in after if before.get(k) != after[k])
    print(f"\n{len(changed)} files changed, {failed} sessions failed")
    for path in changed:
        print(f"  {path}")

    if args.dry_run or not changed:
        print("Nothing committed." if changed else "Nothing to commit.")
    else:
        commit = api.create_commit(
            repo_id=repo,
            repo_type="dataset",
            operations=[CommitOperationAdd(path_in_repo=p, path_or_fileobj=os.path.join(DATA, p)) for p in changed],
            commit_message=f"data: backfill {', '.join(map(str, args.years))} session JSONs",
            parent_commit=revision,
        )
        print(f"Committed {commit.oid}")

    # Report failures after committing what worked: re-running only retries those.
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
