#!/usr/bin/env python3
"""Refresh public/colinslist.json: the slices of colinslist.org shown on the front page.

Bounties and jobs are read from colinslist's public feeds. Startup programs are a fixed list kept in the
colinslist repo, so they are re-read only when that repo sits next to this one (it does on Colin's machine,
not on the daily runner). A part that fails to load keeps its previous copy.
"""
import json, pathlib, re, sys, urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
from paths import DATA  # noqa: E402

OUT = DATA / "colinslist.json"
SITE = "https://colinslist.org"
PROGRAMS_SRC = ROOT.parent / "colinslist" / "client" / "src" / "data" / "startupPrograms.ts"
MAX_BYTES = 8 * 1024 * 1024


def get(path):
    req = urllib.request.Request(SITE + path, headers={"Accept": "application/json", "User-Agent": "buildweek-sync"})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise RuntimeError("feed is too large")
    return json.loads(body)


def text(v, n):
    return " ".join(v.split())[:n] if isinstance(v, str) else ""


def link(v):
    return v if isinstance(v, str) and v.startswith("https://") and len(v) <= 500 else ""


def bounties():
    rows = [b for b in get("/api/bounties")["bounties"] if isinstance(b, dict) and link(b.get("url"))]
    tasks = [b for b in rows if b.get("kind") == "bounty"]
    # dated ones first, soonest deadline on top; then the open-ended ones by reward
    tasks.sort(key=lambda b: (b.get("deadline") is None, b.get("deadline") or "", -(b.get("reward") or 0)))
    bugs = [b for b in rows if b.get("kind") == "bug bounty"]
    return {
        "total": len(rows), "tasks": len(tasks), "bugs": len(bugs),
        "items": [{"title": text(b.get("title"), 160), "sponsor": text(b.get("sponsor"), 80),
                   "source": text(b.get("source"), 40), "reward": text(b.get("rewardLabel"), 40),
                   "deadline": text(b.get("deadline"), 30) or None, "url": link(b["url"])} for b in tasks[:10]],
    }


def jobs():
    rows = [j for j in get("/api/jobs")["jobs"] if isinstance(j, dict) and link(j.get("url"))]
    bay = [j for j in rows if j.get("bayArea")]
    bay.sort(key=lambda j: j.get("postedAt") or "", reverse=True)
    return {
        "total": len(rows), "bay": len(bay),
        "items": [{"title": text(j.get("title"), 160), "company": text(j.get("company"), 80),
                   "locations": [text(x, 40) for x in (j.get("locations") or [])[:3]], "remote": bool(j.get("remote")),
                   "posted": text(j.get("postedAt"), 30) or None, "url": link(j["url"])} for j in bay[:10]],
    }


def amount(offer):
    """The first money figure an offer names, for ranking: "$350,000", "$200K", "€100,000"."""
    m = re.search(r"[$€]\s?([\d,.]+)\s?([KkMm])?", offer)
    if not m:
        return 0
    try:
        return float(m.group(1).replace(",", "").rstrip(".")) * {"k": 1e3, "m": 1e6}.get(m.group(2).lower() if m.group(2) else "", 1)
    except ValueError:
        return 0


def programs():
    if not PROGRAMS_SRC.exists():
        return None
    src = PROGRAMS_SRC.read_text()
    rows = json.loads(src.split("export const PROGRAMS: StartupProgram[] = ", 1)[1].rstrip().rstrip(";"))
    checked = re.search(r'export const CHECKED = "([^"]+)"', src)
    rows = [p for p in rows if link(p.get("url"))]
    featured = [p for p in rows if p.get("featured")]
    rest = sorted((p for p in rows if not p.get("featured")), key=lambda p: -amount(p["offer"]))
    return {
        "total": len(rows), "checked": checked.group(1) if checked else "",
        "items": [{"name": text(p["name"], 80), "category": text(p["category"], 30), "offer": text(p["offer"], 220),
                   "who": text(p.get("eligibility"), 200), "url": link(p["url"])} for p in featured + rest[:8]],
    }


def main():
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    out = {"site": SITE}
    for name, load in (("programs", programs), ("bounties", bounties), ("jobs", jobs)):
        try:
            part = load()
            if part is None:  # nothing to read here: keep what we have
                part = old.get(name)
            else:
                print(f"{name}: {part['total']} in all, {len(part['items'])} shown")
        except Exception as e:  # keep yesterday's copy rather than empty the section
            print(f"{name}: failed ({type(e).__name__})", file=sys.stderr)
            part = old.get(name)
        if part:
            out[name] = part
    if not any(k in out for k in ("programs", "bounties", "jobs")):
        sys.exit("Nothing loaded; leaving colinslist.json alone.")
    same = {k: v for k, v in old.items() if k != "updated_at"} == out
    out["updated_at"] = old.get("updated_at") if same else datetime.now(timezone.utc).isoformat(timespec="seconds")
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
