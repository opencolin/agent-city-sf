#!/usr/bin/env python3
"""Refresh public/repos.json: the open-source projects on the front page, with stars and the latest update.

Reads the public GitHub API. Set GITHUB_TOKEN to raise the rate limit (the daily workflow does).
A repo that fails to load keeps its previous entry, so one bad response never empties the section.
"""
import json, os, pathlib, sys, urllib.request, urllib.error
from datetime import datetime, timezone

OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "repos.json"

# (name on the page, owner/repo). Add a line to add a project.
REPOS = [
    ("OpenClaw", "openclaw/openclaw"),
    ("Hermes", "NousResearch/hermes-agent"),
    ("Paperclip", "paperclipai/paperclip"),
    ("Open Design", "nexu-io/open-design"),
    ("Archify", "tt-a1i/archify"),
    ("Coolify", "coollabsio/coolify"),
    ("Claude SEO", "AgriciDaniel/claude-seo"),
]


def get(path):
    req = urllib.request.Request("https://api.github.com" + path, headers={
        "Accept": "application/vnd.github+json", "User-Agent": "buildweek-repos",
        "X-GitHub-Api-Version": "2022-11-28"})
    if os.environ.get("GITHUB_TOKEN"):
        req.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def clip(s, n):
    s = " ".join((s or "").split())
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def github(url):
    return url if (url or "").startswith("https://github.com/") else ""


def latest(repo):
    """The newest release, or the newest commit when the project doesn't publish releases."""
    rel = get(f"/repos/{repo}/releases/latest")
    if rel:
        tag = clip(rel.get("tag_name"), 30)
        title = clip(rel.get("name"), 80)
        return {"kind": "release", "label": tag, "title": "" if title == tag else title,
                "at": rel.get("published_at"), "url": github(rel.get("html_url"))}
    commits = get(f"/repos/{repo}/commits?per_page=1") or []
    if commits:
        c = commits[0]
        return {"kind": "commit", "label": c["sha"][:7], "title": clip(c["commit"]["message"].split("\n")[0], 80),
                "at": c["commit"]["committer"]["date"], "url": github(c.get("html_url"))}
    return None


def main():
    old = {}
    if OUT.exists():
        old = {r["repo"]: r for r in json.loads(OUT.read_text()).get("repos", [])}
    rows = []
    for name, repo in REPOS:
        try:
            d = get(f"/repos/{repo}")
            if not d:
                raise RuntimeError("not found")
            rows.append({
                "name": name, "repo": d["full_name"], "url": "https://github.com/" + d["full_name"],
                "description": clip(d.get("description"), 180), "stars": d["stargazers_count"],
                "language": d.get("language") or "", "license": (d.get("license") or {}).get("spdx_id") or "",
                "pushed_at": d.get("pushed_at"), "latest": latest(d["full_name"]),
            })
            print(f"{repo}: ★{d['stargazers_count']:,}")
        except Exception as e:  # keep yesterday's entry rather than drop the project
            print(f"{repo}: failed ({e})", file=sys.stderr)
            if repo in old:
                rows.append(old[repo])
    if not rows:
        sys.exit("No repos loaded; leaving repos.json alone.")
    rows.sort(key=lambda r: -r["stars"])
    OUT.write_text(json.dumps({"updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "repos": rows},
                              indent=1, ensure_ascii=False) + "\n")
    print(f"Wrote {len(rows)} repos to {OUT}")


if __name__ == "__main__":
    main()
