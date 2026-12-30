"""Capture release evidence from public GitHub data. Read-only; uses the gh CLI.

GitHub deletes check results after 90 days, so the snapshot is the record.
Field meanings differ from the synthetic cases: see the "proxies" key.
"""
import json
import math
import subprocess
import sys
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
                    "The last attempt of each job by then. Jobs, not individual tests. Skipped, cancelled and neutral runs are excluded. Commit statuses are not counted.",
    "critical": "Issues open at publish time, rebuilt from close and reopen events, that carry the blocker label today.",
    "qa": "Review of the pull request behind the tagged commit, by publish time: true if approved, false if changes were requested, else null.",
    "age": "Hours from the last counted check to publish time, rounded up.",
}

def gh(path, *args):
    out = subprocess.run(["gh", "api", path, *args], capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError(f"{path}: {out.stderr.strip()[:200]}")
    return json.loads(out.stdout)

def when(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))

def pages(path, key=None):
    out, page = [], 1
    while True:
        data = gh(f"{path}{'&' if '?' in path else '?'}per_page=100&page={page}")
        batch = data[key] if key else data
        out += batch
        if len(batch) < 100:
            return out
        page += 1

def checks_at(runs, published):
    """Latest attempt of each check finished by publication, plus how many had none."""
    best, names = {}, set()
    for run in runs:
        key = (run["check_suite"]["id"], run["name"])
        names.add(key)
        done = run.get("completed_at")
        if done and when(done) <= published and (key not in best or when(done) > when(best[key]["completed_at"])):
            best[key] = run
    return list(best.values()), len(names) - len(best)

def verdict_at(reviews, published):
    latest = {}
    for r in sorted((r for r in reviews if r.get("submitted_at")), key=lambda r: when(r["submitted_at"])):
        if when(r["submitted_at"]) <= published and r["state"] in ("APPROVED", "CHANGES_REQUESTED"):
            latest[(r["user"] or {}).get("id")] = r["state"]
    if "CHANGES_REQUESTED" in latest.values():
        return False
    return True if latest else None

def open_at(events, published):
    state = True
    for e in sorted(events, key=lambda e: when(e["created_at"])):
        if when(e["created_at"]) <= published and e["event"] in ("closed", "reopened"):
            state = e["event"] == "reopened"
    return state

def qa(repo, sha, published):
    votes = [verdict_at(pages(f"repos/{repo}/pulls/{pr['number']}/reviews"), published)
             for pr in pages(f"repos/{repo}/commits/{sha}/pulls")]
    return False if False in votes else True if True in votes else None

EVENTS = {}
def blockers(repo, issues, published):
    count = 0
    for i in issues:
        # Closed for the last time before publication: cannot have been open then.
        if when(i["created_at"]) > published or (i["closed_at"] and when(i["closed_at"]) <= published):
            continue
        key = (repo, i["number"])
        if key not in EVENTS:
            EVENTS[key] = pages(f"repos/{repo}/issues/{i['number']}/events")
        count += open_at(EVENTS[key], published)
    return count

def snapshot(repo, label, issues, release):
    tag, published = release["tag_name"], when(release["published_at"])
    sha = gh(f"repos/{repo}/commits/{quote(tag, safe='')}")["sha"]
    counts, last = {}, None
    kept, late = checks_at(pages(f"repos/{repo}/commits/{sha}/check-runs?filter=all", "check_runs"), published)
    for run in kept:
        done = run["completed_at"]
        counts[run["conclusion"]] = counts.get(run["conclusion"], 0) + 1
        if run["conclusion"] in ("success", "failure", "timed_out"):
            last = max(last or when(done), when(done))
    passed = counts.get("success", 0)
    total = passed + counts.get("failure", 0) + counts.get("timed_out", 0)
    if not total:
        return None
    stamp = release["published_at"]
    name = quote(label, safe="")
    critical = blockers(repo, issues, published)
    return {
        "repo": repo, "tag": tag, "sha": sha, "publishedAt": stamp,
        "evidence": {"passed": passed, "total": total, "critical": critical, "qa": qa(repo, sha, published),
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
        issues = [i for i in pages(f"repos/{repo}/issues?state=all&labels={quote(label, safe='')}") if "pull_request" not in i]
        releases = [r for r in gh(f"repos/{repo}/releases?per_page=60")
                    if not r["draft"] and when(r["published_at"]) > cutoff]
        for release in releases[:per_repo]:
            row = snapshot(repo, label, issues, release)
            (rows if row else skipped).append(row or f"{repo} {release['tag_name']}: no completed checks at publish")
            print(repo, release["tag_name"], row["evidence"] if row else "skipped", file=sys.stderr)
    with out.open("x", encoding="utf8") as f:
        json.dump({"capturedAt": datetime.now(timezone.utc).isoformat(), "proxies": PROXIES,
                   "snapshots": rows, "skipped": skipped}, f, indent=2)
    print(f"{len(rows)} snapshots, {len(skipped)} skipped -> {out}", file=sys.stderr)

if __name__ == "__main__":
    main(Path(sys.argv[1]))
