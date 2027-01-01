#!/usr/bin/env python3
"""Keep track of when each country profile and each conflict was last checked.

  python3 scripts/rotation.py next 20        print the 20 least recently checked countries
  python3 scripts/rotation.py mark KEN FRA   mark countries as checked today
  python3 scripts/rotation.py status         summary of how stale the profiles and conflicts are
  python3 scripts/rotation.py conflicts 4    print the 4 least recently checked conflicts
  python3 scripts/rotation.py mark-conflict sudan-saf-rsf ...   mark conflicts as checked today
  python3 scripts/rotation.py behind 8       countries whose text the news has most overtaken
  python3 scripts/rotation.py overdue        text that still treats a past date as the future
  python3 scripts/rotation.py regions 7      stories per region over the last 7 days
"""
import json
import re
import sys
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "content" / "rotation.yaml"
TENURE = ROOT / "content" / "tenure.yaml"


def load():
    ids = sorted((yaml.safe_load(TENURE.read_text()) or {}).keys())
    data = (yaml.safe_load(PATH.read_text()) or {}) if PATH.exists() else {}
    return {cid: str(data.get(cid, "2000-01-01")) for cid in ids}


def save(data):
    lines = ["# Last date each country profile was checked by the daily update (see UPDATING.md).",
             "# Managed by scripts/rotation.py."]
    lines += [f"{cid}: '{d}'" for cid, d in sorted(data.items())]
    PATH.write_text("\n".join(lines) + "\n")


def conflicts():
    """[(last looked at, id, file)], stalest first. `updated` or `checked`, whichever is later."""
    out = []
    for path in sorted((ROOT / "content" / "military").glob("*.yaml")):
        for c in yaml.safe_load(path.read_text()).get("conflicts") or []:
            out.append((max(str(c.get("updated") or "2000-01-01"), str(c.get("checked") or "2000-01-01")), c["id"], path))
    return sorted(out, key=lambda x: (x[0], x[1]))


def mark_conflicts(names):
    today, known = date.today().isoformat(), {cid: path for _, cid, path in conflicts()}
    for cid in names:
        if cid not in known:
            sys.exit(f"unknown conflict {cid}")
        lines = known[cid].read_text().split("\n")
        at = next(i for i, ln in enumerate(lines) if re.match(rf"\s*- id: [\"']?{re.escape(cid)}[\"']?\s*$", ln))
        pad = " " * (len(lines[at]) - len(lines[at].lstrip()) + 2)
        if at + 1 < len(lines) and lines[at + 1].startswith(pad + "checked:"):
            lines.pop(at + 1)
        lines.insert(at + 1, f'{pad}checked: "{today}"')
        known[cid].write_text("\n".join(lines))
    print(f"marked {len(names)} conflicts as checked on {today}")


FAST = getattr(yaml, "CSafeLoader", yaml.SafeLoader)


@lru_cache(None)
def news():
    return (yaml.load((ROOT / "content" / "news.yaml").read_text(), FAST) or {}).get("news") or []


def profiles():
    """{ISO3: profile}, from every region file."""
    out = {}
    for path in sorted((ROOT / "content" / "profiles").glob("*.yaml")):
        out.update(yaml.load(path.read_text(), FAST) or {})
    return out


def behind(n):
    """Stories where the country is named first, published after its text was last written."""
    full = "2026-10-12"  # when the long accounts were written
    checked, rows = load(), []
    for cid, p in profiles().items():
        at = str(p.get("update_date") or (max(full, checked.get(cid, full)) if p.get("baseline") else full))
        newer = [x for x in news() if x["countries"][0] == cid and str(x["date"]) > at]
        if len(newer) >= 3:
            rows.append((len(newer), cid, at))
    for count, cid, at in sorted(rows, key=lambda r: (-r[0], r[1]))[:n]:
        print(f"{cid}  {count} newer stories; text dates from {at}")
    if not rows:
        print("no country is behind the news")


MONTHS = "January February March April May June July August September October November December".split()
AHEAD = re.compile(r"\b(due|scheduled|planned|set (?:for|to)|will|expected|ahead of|before the|upcoming|watch|deadline)\b", re.I)


def overdue():
    """Sentences that look ahead to a day that has passed. A prompt to look, not proof of an error."""
    today = date.today()
    texts = [(f"conflict {c['id']}", f, c.get(f)) for path in sorted((ROOT / "content" / "military").glob("*.yaml"))
             for c in yaml.safe_load(path.read_text()).get("conflicts") or [] for f in ("summary", "situation", "outlook")]
    texts += [(f"country {cid}", f, p.get(f)) for cid, p in profiles().items() for f in ("snapshot", "update", "baseline", "watch")]
    found = 0
    for where, field, value in texts:
        value = " ".join(value) if isinstance(value, list) else str(value or "")
        for sentence in re.split(r"(?<=[.!?;])\s+", value):
            for hit in re.finditer(rf"\b(\d{{1,2}}) ({'|'.join(MONTHS)})(?: (\d{{4}}))?", sentence):
                if not AHEAD.search(sentence[max(0, hit.start() - 70):hit.start()]):
                    continue
                d, m, y = hit.groups()
                try:
                    day = date(int(y or today.year), MONTHS.index(m) + 1, int(d))
                except ValueError:
                    continue
                # an undated day long past is probably next year's; a dated one is not
                if day < today and (y or (today - day).days < 60) and (today - day).days < 120:
                    print(f"{where} ({field}): {sentence.strip()[:220]}")
                    found += 1
                    break
    print(f"{found} to check")


def regions(days):
    """How many stories each region got, so a thin one stands out."""
    index = {e["id"]: e for e in json.loads((ROOT / "data" / "index.json").read_text())["entities"]}
    cut = (date.today() - timedelta(days=days)).isoformat()
    count = dict.fromkeys(sorted({e["region"] for e in index.values() if e.get("region")}), 0)
    for x in news():
        if str(x["date"]) >= cut:
            for r in {index[c]["region"] for c in x["countries"] if c in index}:
                count[r] += 1
    for r, k in sorted(count.items(), key=lambda kv: kv[1]):
        print(f"{k:4}  {r}")
    cats = dict.fromkeys(("culture", "science"), 0)
    for x in news():
        if str(x["date"]) >= cut:
            cats[x.get("category")] = cats.get(x.get("category"), 0) + 1
    print("\nby category")
    for c, k in sorted(cats.items(), key=lambda kv: kv[1]):
        print(f"{k:4}  {c}")


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    data = load()
    cmd = sys.argv[1]
    if cmd == "next":
        n = int(sys.argv[2]) if len(sys.argv) > 2 else 20
        for cid, d in sorted(data.items(), key=lambda kv: (kv[1], kv[0]))[:n]:
            print(cid, d)
    elif cmd == "mark":
        today = date.today().isoformat()
        for cid in sys.argv[2:]:
            if cid not in data:
                sys.exit(f"unknown country code {cid}")
            data[cid] = today
        save(data)
        print(f"marked {len(sys.argv) - 2} as checked on {today}")
    elif cmd == "conflicts":
        n = int(sys.argv[2]) if len(sys.argv) > 2 else 4
        for d, cid, path in conflicts()[:n]:
            print(cid, d, path.name)
    elif cmd == "mark-conflict":
        mark_conflicts(sys.argv[2:])
    elif cmd == "behind":
        behind(int(sys.argv[2]) if len(sys.argv) > 2 else 8)
    elif cmd == "overdue":
        overdue()
    elif cmd == "regions":
        regions(int(sys.argv[2]) if len(sys.argv) > 2 else 7)
    elif cmd == "status":
        today = date.today()
        ages = sorted((today - date.fromisoformat(d)).days for d in data.values())
        print(f"{len(ages)} countries; oldest check {ages[-1]} days ago; median {ages[len(ages) // 2]} days")
        stale = conflicts()
        print(f"{len(stale)} conflicts; {sum(1 for x in stale if (today - date.fromisoformat(x[0])).days > 21)} not looked at in three weeks")
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
