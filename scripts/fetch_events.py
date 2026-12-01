"""Pull upcoming Bay Area events from eventhunt.ai's public ask endpoint into public/events.json.

The public endpoint is rate limited per hour; questions that get a 429 are skipped
and the previous events.json entries are kept.
"""
import json
import pathlib
import re
import urllib.error
import urllib.request

from fetch_calendars import is_dupe, kind_of, web_link

OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "events.json"
API = "https://eventhunt.ai/api/ask/public"
BAY = re.compile(r"San Francisco|Berkeley|Oakland|Palo Alto|Mountain View|Sunnyvale|San Jose|Menlo|Redwood|San Mateo", re.I)

QUESTIONS = [
    ("hackathon", "Hackathons this weekend"),
    ("hackathon", "Hackathons in San Francisco in the next two weeks"),
    ("demo", "Demo days and pitch nights in San Francisco in the next month"),
    ("talk", "AI talks and meetups in San Francisco next week"),
    ("social", "Tech parties, mixers and happy hours in San Francisco in the next two weeks"),
]
# eventhunt lists every kind of party; keep the ones with a tie to the tech scene
TECH = re.compile(r"\bAI\b|tech|startup|founder|builder|engineer|developer|\bdevs?\b|hack|\bVCs?\b|\bYC\b|SaaS|product|"
                  r"design|crypto|web3|robot|data|cloud|\bcode|agent|\bLLM|open source|demo day", re.I)


def ask(q):
    req = urllib.request.Request(API, data=json.dumps({"question": q}).encode(),
                                 headers={"content-type": "application/json", "user-agent": "agent-city-sf"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        print(f"  {e.code} for {q!r}, skipped")
        return None
    except (urllib.error.URLError, TimeoutError, OSError) as e:  # slow endpoint: skip this question, keep the rest
        print(f"  {e} for {q!r}, skipped")
        return None


def main():
    old = {e["link"]: e for e in json.loads(OUT.read_text())} if OUT.exists() else {}
    events = dict(old)
    for kind, q in QUESTIONS:
        j = ask(q)
        if not j:
            continue
        n = 0
        for e in j.get("events", []):
            if not BAY.search(e.get("location") or "") or not web_link(e.get("link")):
                continue
            if e["link"] not in events and is_dupe(e, events):  # already listed from a host calendar
                continue
            social = kind_of(e["name"]) == "social"
            if kind == "social" and e["link"] not in events and not (
                    social and TECH.search(" ".join([e["name"], e.get("source") or "", *e.get("hosts", [])]))):
                continue
            n += 1
            events[e["link"]] = {
                **events.get(e["link"], {}),  # keep the venue, map pin and flyer found earlier
                "name": e["name"], "date": e["date"], "time": e.get("time"),
                "location": e["location"], "hosts": e.get("hosts", [])[:4],
                "link": e["link"], "source": e.get("source"), "score": e.get("score", 0),
                "kind": "social" if social else events.get(e["link"], {}).get("kind", "talk" if kind == "social" else kind),
            }
        print(f"  {n:3d} Bay Area events for {q!r}")
    rows = sorted((e for e in events.values() if web_link(e["link"])), key=lambda e: (e["date"], e["time"] or ""))
    OUT.write_text(json.dumps(rows, indent=1, ensure_ascii=False))
    print(f"{len(rows)} events -> {OUT}")


if __name__ == "__main__":
    main()
