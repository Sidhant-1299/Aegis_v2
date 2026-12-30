"""Capture release evidence from public GitHub data. Read-only; uses the gh CLI.

GitHub deletes check results after 90 days, so the snapshot is the record.
Field meanings differ from the synthetic cases: see the "proxies" key.
"""
import json
import math
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

# repo -> the label its maintainers use for release-blocking or top-priority issues.
REPOS = {
    "prometheus/prometheus": "priority/P0",
    "apache/airflow": "priority:critical",
    "pandas-dev/pandas": "Blocker",
    "grafana/grafana": "prio/critical",
    "vitejs/vite": "p5-urgent",
}
PROXIES = {
    "passed_total": "CI check runs on the tagged commit completed by publish time: success / (success + failure + timed_out). "
                    "Jobs, not individual tests. Skipped, cancelled and neutral runs are excluded. Commit statuses are not counted.",
    "critical": "Issues carrying the blocker label that were open at publish time, judged by today's label.",
    "qa": "Review of the pull request behind the tagged commit: true if approved, false if changes were requested, else null.",
    "age": "Hours from the last counted check to publish time, rounded up.",
}

def gh(path, *args):
    out = subprocess.run(["gh", "api", path, *args], capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError(f"{path}: {out.stderr.strip()[:200]}")
    return json.loads(out.stdout)

def when(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))

def checks(repo, sha):
    runs, page = [], 1
    while True:
        data = gh(f"repos/{repo}/commits/{sha}/check-runs?per_page=100&page={page}&filter=latest")
        runs += data["check_runs"]
        if not data["check_runs"] or len(runs) >= data["total_count"]:
            return runs
        page += 1

def issues(repo, query):
    time.sleep(2.1)  # search API allows 30 requests a minute
    q = quote(f"repo:{repo} is:issue {query}")
    return gh(f"search/issues?q={q}&per_page=1")["total_count"]

def qa(repo, sha):
    states = []
    for pr in gh(f"repos/{repo}/commits/{sha}/pulls"):
        latest = {}
        for r in gh(f"repos/{repo}/pulls/{pr['number']}/reviews?per_page=100"):
            if r["state"] in ("APPROVED", "CHANGES_REQUESTED"):
                latest[(r["user"] or {}).get("id")] = r["state"]
        states += latest.values()
    if "CHANGES_REQUESTED" in states:
        return False
    return True if states else None

def snapshot(repo, label, release):
    tag, published = release["tag_name"], when(release["published_at"])
    sha = gh(f"repos/{repo}/commits/{quote(tag, safe='')}")["sha"]
    counts, late, last = {}, 0, None
    for run in checks(repo, sha):
        done = run.get("completed_at")
        if not done or when(done) > published:
            late += 1
            continue
        counts[run["conclusion"]] = counts.get(run["conclusion"], 0) + 1
        if run["conclusion"] in ("success", "failure", "timed_out"):
            last = max(last or when(done), when(done))
    passed = counts.get("success", 0)
    total = passed + counts.get("failure", 0) + counts.get("timed_out", 0)
    if not total:
        return None
    stamp = release["published_at"]
    name = quote(label, safe="")
    critical = (issues(repo, f'label:"{label}" created:<={stamp} is:open')
                + issues(repo, f'label:"{label}" created:<={stamp} closed:>{stamp}'))
    return {
        "repo": repo, "tag": tag, "sha": sha, "publishedAt": stamp,
        "evidence": {"passed": passed, "total": total, "critical": critical, "qa": qa(repo, sha),
                     "age": math.ceil((published - last).total_seconds() / 3600)},
        "raw": {"checkConclusions": counts, "checksAfterPublish": late, "blockerLabel": label},
        "sources": [release["html_url"], f"https://github.com/{repo}/commit/{sha}/checks",
                    f"https://github.com/{repo}/issues?q=label%3A%22{name}%22"],
    }

def main(out, per_repo=10):
    cutoff = datetime.now(timezone.utc) - timedelta(days=88)
    rows, skipped = [], []
    for repo, label in REPOS.items():
        gh(f"repos/{repo}/labels/{quote(label, safe='')}")  # a wrong label would silently count zero
        releases = [r for r in gh(f"repos/{repo}/releases?per_page=60")
                    if not r["draft"] and when(r["published_at"]) > cutoff]
        for release in releases[:per_repo]:
            row = snapshot(repo, label, release)
            (rows if row else skipped).append(row or f"{repo} {release['tag_name']}: no completed checks at publish")
            print(repo, release["tag_name"], row["evidence"] if row else "skipped", file=sys.stderr)
    with out.open("x", encoding="utf8") as f:
        json.dump({"capturedAt": datetime.now(timezone.utc).isoformat(), "proxies": PROXIES,
                   "snapshots": rows, "skipped": skipped}, f, indent=2)
    print(f"{len(rows)} snapshots, {len(skipped)} skipped -> {out}", file=sys.stderr)

if __name__ == "__main__":
    main(Path(sys.argv[1]))
