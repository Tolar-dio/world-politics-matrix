"""Build the site's extra layers: indicators, storylines, forecasts, corrections, and the
per-country people, history, voice and connection sections.

Called from build.py. Each content file is optional; a missing file just means that
layer is empty. Raises BuildError on malformed content so a bad daily edit fails loudly.
"""
from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

import yaml


class BuildError(Exception):
    pass


ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _load_yaml(path: Path):
    if not path.exists():
        return None
    try:
        return yaml.safe_load(path.read_text()) or None
    except yaml.YAMLError as err:
        raise BuildError(f"{path.relative_to(path.parents[1])}: {err}")


def _load_dir(folder: Path) -> dict:
    """Merge every YAML file in a folder into one {ISO3: entry} map."""
    out: dict = {}
    if not folder.exists():
        return out
    for f in sorted(folder.glob("*.yaml")):
        data = _load_yaml(f) or {}
        if not isinstance(data, dict):
            raise BuildError(f"{f.name}: expected a mapping of country codes")
        for k, v in data.items():
            if k in out:
                raise BuildError(f"{f.name}: {k} appears in more than one file")
            out[k] = v
    return out


def _sources(lst, where: str) -> list[dict]:
    out = []
    for s in lst or []:
        if not isinstance(s, dict) or not s.get("url", "").startswith("http"):
            raise BuildError(f"{where}: every source needs a label and an http(s) url")
        out.append({"label": str(s.get("label") or s["url"]), "url": s["url"]})
    return out


def build(content: Path, data: Path, ids: set[str], md, paras, pretty_date) -> dict:
    """Write global extra files and return {ISO3: {section: payload}} for country details."""
    per_country: dict[str, dict] = {cid: {} for cid in ids}

    # Indicators: fetched by scripts/indicators.py, copied through untouched.
    ind = content / "indicators.json"
    if ind.exists():
        (data / "indicators.json").write_text(ind.read_text())

    # Corrections log.
    corr = _load_yaml(content / "corrections.yaml") or {}
    out = []
    for c in corr.get("corrections") or []:
        where = f"corrections.yaml: {c.get('what')}"
        if not ISO_DATE.match(str(c.get("date") or "")) or not c.get("what"):
            raise BuildError(f"{where}: needs a YYYY-MM-DD date and a 'what'")
        w = c.get("where") or {}
        out.append({
            "date": str(c["date"]), "pretty": pretty_date(str(c["date"])),
            "type": w.get("type") or "", "id": str(w.get("id") or ""),
            "what": str(c["what"]), "was": md(str(c.get("was") or ""))[0], "now": md(str(c.get("now") or ""))[0],
            "why": md(str(c.get("why") or ""))[0], "sources": _sources(c.get("sources"), where),
        })
    out.sort(key=lambda x: x["date"], reverse=True)
    (data / "corrections.json").write_text(json.dumps({"corrections": out}, ensure_ascii=False, separators=(",", ":")))
    for c in out:
        if c["type"] == "country" and c["id"] in per_country:
            per_country[c["id"]].setdefault("corrections", []).append({"date": c["pretty"], "what": c["what"]})

    # When each profile was last checked by the daily rotation.
    rot = _load_yaml(content / "rotation.yaml") or {}
    for cid, d in rot.items():
        if cid in per_country and d:
            per_country[cid]["checked"] = pretty_date(str(d))

    # Storylines.
    build_tours(content, data, ids)
    build_outlook(content, data, ids, per_country, md, paras, pretty_date)
    build_many(content, data, ids, pretty_date)
    build_threads(content, data, ids, per_country, md, pretty_date)

    # Forecasts.
    fdoc = _load_yaml(content / "forecasts.yaml") or {}
    thread_ids = {t["id"] for t in json.loads((data / "threads.json").read_text())["threads"]}
    fout = []
    for f in fdoc.get("forecasts") or []:
        where = f"forecasts.yaml: {f.get('id')}"
        mk = f.get("market") or {}
        if not f.get("id") or not f.get("question") or mk.get("source") not in ("polymarket", "manifold") or not mk.get("slug"):
            raise BuildError(f"{where}: needs id, question and market {{source: polymarket|manifold, slug}}")
        if not ISO_DATE.match(str(f.get("closes") or "")):
            raise BuildError(f"{where}: closes must be YYYY-MM-DD")
        if f.get("thread") and f["thread"] not in thread_ids:
            raise BuildError(f"{where}: unknown storyline {f['thread']}")
        snap = f.get("snapshot") or {}
        fout.append({
            "id": f["id"], "question": str(f["question"]), "closes": str(f["closes"]), "pretty": pretty_date(str(f["closes"])),
            "countries": [c for c in f.get("countries") or [] if c in ids], "thread": f.get("thread"),
            "why": str(f.get("why") or ""), "market": {"source": mk["source"], "slug": str(mk["slug"])},
            "snapshot": {"prob": float(snap.get("prob", 0)), "as_of": str(snap.get("as_of") or "")},
            "resolution": {True: "yes", False: "no"}.get(f.get("resolution"), f.get("resolution")) if f.get("resolution") in ("yes", "no", True, False) else None,
        })
    (data / "forecasts.json").write_text(json.dumps({"as_of": str(fdoc.get("as_of") or ""), "featured": [x for x in fdoc.get("featured") or [] if x in {f["id"] for f in fout}], "forecasts": fout}, ensure_ascii=False, separators=(",", ":")))
    for f in fout:
        for cid in f["countries"]:
            per_country[cid].setdefault("forecasts", []).append(f["id"])

    # Connections: alliances, trade, arms, sanctions.
    build_connections(content, data, ids, per_country, pretty_date)

    # People: food, music, arguments, phrases. Background, so no citations.
    for cid, p in _load_dir(content / "people").items():
        where = f"people/{cid}"
        if cid not in ids:
            raise BuildError(f"{where}: unknown country code")
        say = p.get("say") or {}
        phrases = say.get("phrases") or []
        if phrases and (not say.get("lang") or any(not isinstance(x, list) or len(x) != 3 for x in phrases)):
            raise BuildError(f"{where}: say needs lang, name and phrases as [phrase, meaning, how to say it]")
        per_country[cid]["people"] = {
            "eat": [md(str(x))[0] for x in p.get("eat") or []],
            "listen": [md(str(x))[0] for x in p.get("listen") or []],
            "argue": [md(str(x))[0] for x in p.get("argue") or []],
            "say": {"lang": str(say.get("lang") or ""), "name": str(say.get("name") or ""), "phrases": [[str(a), str(b), str(c)] for a, b, c in phrases]} if phrases else None,
        }

    # How we got here: a short history and a timeline.
    for cid, h in _load_dir(content / "past").items():
        where = f"past/{cid}"
        if cid not in ids:
            raise BuildError(f"{where}: unknown country code")
        tl = h.get("timeline") or []
        if not h.get("story") or any(not isinstance(x, list) or len(x) != 2 for x in tl):
            raise BuildError(f"{where}: needs story and timeline as [year, event]")
        per_country[cid]["past"] = {"story": paras(str(h["story"])), "timeline": [[str(y), md(str(e))[0]] for y, e in tl]}

    # In its own voice: what the country says about itself, what its press says, how others see it. Sourced.
    for cid, v in _load_dir(content / "voices").items():
        where = f"voices/{cid}"
        if cid not in ids:
            raise BuildError(f"{where}: unknown country code")
        out = {}
        for key in ("leader", "press", "abroad"):
            items = []
            for it in v.get(key) or []:
                if not ISO_DATE.match(str(it.get("date") or "")) or not it.get("text") or not str(it.get("url") or "").startswith("http"):
                    raise BuildError(f"{where}.{key}: each item needs date (YYYY-MM-DD), who, text and url")
                items.append({"date": str(it["date"]), "pretty": pretty_date(str(it["date"])), "who": str(it.get("who") or ""),
                              "text": md(str(it["text"]))[0], "url": it["url"], "src": str(it.get("source") or "")})
            out[key] = sorted(items, key=lambda x: x["date"], reverse=True)
        per_country[cid]["voices"] = out

    return {"per_country": per_country}


BLOC_KINDS = {"military", "union", "economic", "political"}


def build_connections(content: Path, data: Path, ids: set[str], per_country: dict, pretty_date) -> None:
    conn: dict[str, dict] = {}
    get = lambda cid: conn.setdefault(cid, {})

    doc = _load_yaml(content / "blocs.yaml") or {}
    blocs = []
    for b in doc.get("blocs") or []:
        where = f"blocs.yaml: {b.get('id')}"
        if not b.get("id") or not b.get("name") or b.get("kind") not in BLOC_KINDS:
            raise BuildError(f"{where}: needs id, name and kind ({', '.join(sorted(BLOC_KINDS))})")
        bad = [m for m in b.get("members") or [] if m not in ids]
        if bad:
            raise BuildError(f"{where}: unknown country codes {bad}")
        status = b.get("status") or {}
        blocs.append({"id": b["id"], "name": b["name"], "short": b.get("short") or b["name"], "kind": b["kind"],
                      "what": str(b.get("what") or ""), "note": str(b.get("note") or ""), "members": b["members"],
                      "status": status, "sources": _sources(b.get("sources"), where)})
        for m in b["members"]:
            get(m).setdefault("blocs", []).append([b["id"], status.get(m, "")])
    as_of = str(doc.get("as_of") or "")

    trade = json.loads((content / "trade.json").read_text()) if (content / "trade.json").exists() else {}
    for cid, t in (trade.get("countries") or {}).items():
        if cid in ids:
            get(cid)["trade"] = t

    arms = _load_yaml(content / "arms.yaml") or {}
    for key, out in (("importers", "arms_in"), ("exporters", "arms_out")):
        for cid, a in (arms.get(key) or {}).items():
            if cid not in ids:
                raise BuildError(f"arms.yaml: unknown country {cid}")
            get(cid)[out] = a

    sanc = json.loads((content / "sanctions.json").read_text()) if (content / "sanctions.json").exists() else {}
    for cid, lst in (sanc.get("countries") or {}).items():
        if cid in ids:
            get(cid)["sanctions"] = lst

    meta = {
        "blocs_as_of": pretty_date(as_of) if as_of else "",
        "trade": {"source": "UN Comtrade", "url": "https://comtradeplus.un.org/", "fetched": trade.get("fetched", "")},
        "arms": {"period": arms.get("period", ""), "previous": arms.get("previous", ""), "source": arms.get("source"), "note": arms.get("note", "")},
        "sanctions": {"source": "EU Sanctions Map", "url": "https://www.sanctionsmap.eu/", "fetched": sanc.get("fetched", "")},
    }
    (data / "connections.json").write_text(json.dumps({"meta": meta, "blocs": blocs}, ensure_ascii=False, separators=(",", ":")))
    for cid, c in conn.items():
        if cid in per_country:
            per_country[cid]["connections"] = c


THREAD_STATUS = {"escalating", "grinding", "talks", "shifting", "cooling"}


def build_threads(content: Path, data: Path, ids: set[str], per_country: dict, md, pretty_date) -> None:
    doc = _load_yaml(content / "threads.yaml") or {}
    news_path = data / "news-full.json"
    news = json.loads(news_path.read_text()) if news_path.exists() else {"items": []}
    mil_path = data / "military.json"
    conflicts = {c["id"] for c in json.loads(mil_path.read_text())["conflicts"]} if mil_path.exists() else set()
    out = []
    for th in doc.get("threads") or []:
        tid = th.get("id") or ""
        where = f"threads.yaml: {tid or th.get('title')}"
        if not re.match(r"^[a-z0-9-]+$", tid) or not th.get("title"):
            raise BuildError(f"{where}: needs a kebab-case id and a title")
        if th.get("status") not in THREAD_STATUS:
            raise BuildError(f"{where}: status must be one of {', '.join(sorted(THREAD_STATUS))}")
        links = []
        for ln in th.get("links") or []:
            if ln.get("from") not in ids or ln.get("to") not in ids:
                raise BuildError(f"{where}: link {ln.get('from')} to {ln.get('to')} uses an unknown country code")
            links.append({"from": ln["from"], "to": ln["to"], "label": str(ln.get("label") or "")})
        tc = [c for c in th.get("conflicts") or [] if c in conflicts]
        unknown = [c for c in th.get("conflicts") or [] if c not in conflicts]
        if unknown:
            raise BuildError(f"{where}: unknown conflict ids {unknown}")
        m = th.get("match") or {}
        mc = set(m.get("countries") or [])
        kw = [k.lower() for k in m.get("keywords") or []]

        def matches(n):
            if n.get("thread") == tid or (n.get("conflict") and n["conflict"] in tc):
                return True
            # Keyword matches skip items filed under some other war, to keep threads from swallowing each other.
            if n.get("conflict") and n["conflict"] not in tc:
                return False
            if mc & set(n.get("countries") or []):
                hay = (n["headline"] + " " + re.sub("<[^>]+>", "", n.get("summary") or "")).lower()
                return any(k in hay for k in kw)
            return False

        hits = [n for n in news["items"] if matches(n)]
        for n in hits:
            n.setdefault("threads", [])
            if tid not in n["threads"]:
                n["threads"].append(tid)
        key = []
        for k in th.get("key") or []:
            if not ISO_DATE.match(str(k.get("date") or "")):
                raise BuildError(f"{where}: milestone needs a YYYY-MM-DD date")
            item = {"date": str(k["date"]), "pretty": pretty_date(str(k["date"])), "text": md(str(k.get("text") or ""))[0]}
            if k.get("conflict"):
                if k["conflict"] not in conflicts:
                    raise BuildError(f"{where}: milestone links unknown conflict {k['conflict']}")
                item["conflict"] = k["conflict"]
            elif k.get("news"):
                ref = str(k["news"])
                d, _, start = ref.partition(" ")
                found = next((n for n in news["items"] if n["date"] == d and n["headline"].lower().startswith(start.lower())), None)
                if not found:
                    raise BuildError(f"{where}: milestone news '{ref}' matches no news item (use 'YYYY-MM-DD start of headline')")
                item["news"] = found["id"]
                item["sources"] = found["sources"][:2]
            else:
                item["sources"] = _sources(k.get("sources"), where)
                if not item["sources"]:
                    raise BuildError(f"{where}: milestone '{k.get('text')}' needs a conflict, news or sources reference")
            key.append(item)
        key.sort(key=lambda x: x["date"])
        countries = sorted(mc | {x for ln in links for x in (ln["from"], ln["to"])})
        out.append({
            "id": tid, "title": str(th["title"]), "dek": str(th.get("dek") or ""), "status": th["status"],
            "why": md(" ".join(str(th.get("why") or "").split()))[0], "watch": md(" ".join(str(th.get("watch") or "").split()))[0],
            "links": links, "conflicts": tc, "countries": countries, "key": key,
            "news": [n["id"] for n in hits[:30]], "latest": hits[0]["date"] if hits else None,
            "count7": sum(1 for n in hits if n["date"] >= _days_ago(news, 7)),
        })
        for cid in countries:
            if cid in per_country:
                per_country[cid].setdefault("threads", []).append({"id": tid, "title": str(th["title"])})
    (data / "threads.json").write_text(json.dumps({"threads": out}, ensure_ascii=False, separators=(",", ":")))
    write_news(data, news)
    news_path.unlink(missing_ok=True)


FULL_DAYS = 5


def write_news(data: Path, news: dict) -> None:
    """The globe loads news.json: every headline, with full text only for the last few days.
    Full stories live in one file per month, which the news page and story panels fetch on demand."""
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
    folder = data / "news"
    folder.mkdir(exist_ok=True)
    months: dict[str, list] = {}
    for n in news["items"]:
        months.setdefault(n["date"][:7], []).append(n)
    for old in folder.glob("*.json"):
        if old.stem not in months:
            old.unlink()
    for m, items in months.items():
        (folder / f"{m}.json").write_text(dump({"month": m, "items": items}))
    cut = _days_ago(news, FULL_DAYS)
    light = []
    for n in news["items"]:
        if n["date"] < cut:
            n = {k: v for k, v in n.items() if k not in ("summary", "sources", "pretty") and v not in (None, False, [])}
        light.append(n)
    out = {**news, "items": light, "months": [{"id": m, "n": len(v)} for m, v in sorted(months.items(), reverse=True)]}
    (data / "news.json").write_text(dump(out))


def build_tours(content: Path, data: Path, ids: set[str]) -> None:
    doc = _load_yaml(content / "tours.yaml") or {}
    news_path = data / "news-full.json"
    news_ids = {n["id"] for n in json.loads(news_path.read_text())["items"]} if news_path.exists() else set()
    threads = {t["id"] for t in (_load_yaml(content / "threads.yaml") or {}).get("threads") or []}
    mil = json.loads((data / "military.json").read_text())
    conflicts = {c["id"] for c in mil["conflicts"]}
    out = []
    for t in doc.get("tours") or []:
        stops = []
        for s in t.get("stops") or []:
            where = f"tours.yaml: {t.get('id')}: {s.get('title')}"
            for k in ("date", "title", "text", "at"):
                if not s.get(k):
                    raise BuildError(f"{where}: needs {k}")
            bad = [c for c in s.get("countries") or [] if c not in ids]
            if bad:
                raise BuildError(f"{where}: unknown countries {bad}")
            link = str(s.get("open") or "")
            kind, _, ref = link.lstrip("#").partition("/")
            ok = (not link or (not ref and kind in ids) or (kind == "c" and ref in conflicts)
                  or (kind == "t" and ref in threads) or (kind == "n" and ref in news_ids))
            if not ok:
                raise BuildError(f"{where}: `open: {link}` points nowhere")
            stops.append({"date": str(s["date"]), "title": str(s["title"]), "text": " ".join(str(s["text"]).split()),
                          "countries": s.get("countries") or [], "lat": float(s["at"][0]), "lng": float(s["at"][1]),
                          **({"alt": float(s["altitude"])} if s.get("altitude") else {}), "open": link})
        out.append({"id": str(t["id"]), "title": str(t["title"]), "dek": str(t.get("dek") or ""), "stops": stops})
    (data / "tours.json").write_text(json.dumps({"tours": out}, ensure_ascii=False, separators=(",", ":")))


def _links(content: Path, data: Path, ids: set[str]):
    """A checker for in-site links such as #KEN, #c/taiwan-strait, #t/hormuz-shock and #n/<story>."""
    news_path = data / "news-full.json"
    news_ids = {n["id"] for n in json.loads(news_path.read_text())["items"]} if news_path.exists() else set()
    threads = {t["id"] for t in (_load_yaml(content / "threads.yaml") or {}).get("threads") or []}
    conflicts = {c["id"] for c in json.loads((data / "military.json").read_text())["conflicts"]}

    def ok(link: str) -> bool:
        kind, _, ref = link.lstrip("#").partition("/")
        return (not link or link in ("#conflicts", "#forecasts", "#threads") or (not ref and kind in ids) or (kind == "c" and ref in conflicts)
                or (kind == "t" and ref in threads) or (kind == "n" and ref in news_ids))
    return ok, conflicts, threads


def build_outlook(content: Path, data: Path, ids: set[str], per_country: dict, md, paras, pretty_date) -> None:
    """The year ahead: open questions, how they connect, the ways they could go and the signs to watch for."""
    doc = _load_yaml(content / "outlook.yaml")
    if not doc:
        return
    year = str(doc["year"])
    link_ok, conflicts, threads = _links(content, data, ids)
    fc = {f["id"] for f in (_load_yaml(content / "forecasts.yaml") or {}).get("forecasts") or []}
    known = {q["id"] for q in doc["questions"]}

    def link(value, where):
        value = str(value or "")
        if not (link_ok(value) or (value.startswith(f"#{year}/") and value.split("/")[1] in known)):
            raise BuildError(f"{where}: `open: {value}` points nowhere")
        return value

    def codes(lst, where):
        bad = [c for c in lst or [] if c not in ids]
        if bad:
            raise BuildError(f"{where}: unknown countries {bad}")
        return list(lst or [])

    out = []
    for q in doc["questions"]:
        where = f"outlook.yaml: {q.get('id')}"
        for k in ("id", "title", "short", "countries", "read", "chain", "paths", "dispute"):
            if not q.get(k):
                raise BuildError(f"{where}: needs {k}")
        if q.get("thread") and q["thread"] not in threads:
            raise BuildError(f"{where}: unknown thread {q['thread']}")
        for c in q.get("conflicts") or []:
            if c not in conflicts:
                raise BuildError(f"{where}: unknown conflict {c}")
        for f in q.get("forecasts") or []:
            if f not in fc:
                raise BuildError(f"{where}: unknown forecast {f}")
        paths = []
        for p in q["paths"]:
            signs = []
            for s in p.get("signs") or []:
                seen = str(s["seen"]) if s.get("seen") else None
                signs.append({"text": str(s["text"]), "open": link(s.get("open"), where),
                              **({"seen": seen, "pretty": pretty_date(seen)} if seen else {})})
            if len(signs) < 2:
                raise BuildError(f"{where}: path {p.get('name')} needs at least two signs")
            paths.append({"name": str(p["name"]), "text": str(p["text"]), "gains": codes(p.get("gains"), where),
                          "loses": codes(p.get("loses"), where), "signs": signs})
        out.append({"id": q["id"], "title": str(q["title"]), "short": str(q["short"]), "countries": codes(q["countries"], where),
                    "thread": q.get("thread"), "conflicts": q.get("conflicts") or [], "read": paras(q["read"]),
                    "chain": [{"text": str(c["text"]), "open": link(c.get("open"), where)} for c in q["chain"]],
                    "paths": paths, "dispute": str(q["dispute"]), "forecasts": q.get("forecasts") or [],
                    "sources": _sources(q.get("sources"), where)})
        for cid in out[-1]["countries"]:
            if cid in per_country:
                per_country[cid].setdefault("outlook", []).append(q["id"])
    (data / "outlook.json").write_text(json.dumps({
        "year": year, "as_of": str(doc["as_of"]), "pretty": pretty_date(str(doc["as_of"])), "title": str(doc["title"]), "lead": paras(doc["lead"]),
        "numbers": [{"value": str(n["value"]), "label": str(n["label"]), "note": str(n.get("note") or ""), "source": n["source"]} for n in doc.get("numbers") or []],
        "questions": out}, ensure_ascii=False, separators=(",", ":")))


def build_many(content: Path, data: Path, ids: set[str], pretty_date) -> None:
    """One event told by several people, the peoples a map of states hides, and the clock each country lives by."""
    link_ok, _, _ = _links(content, data, ids)

    def check(cond, msg):
        if not cond:
            raise BuildError(msg)

    def at(v, where):
        check(isinstance(v, list) and len(v) == 2 and -90 <= v[0] <= 90 and -180 <= v[1] <= 180, f"{where}: `at` must be [lat, lng]")
        return v

    tdoc, tout = _load_yaml(content / "tellings.yaml") or {}, []
    for e in tdoc.get("tellings") or []:
        where = f"tellings.yaml: {e.get('id')}"
        check(e.get("id") and e.get("agreed") and e.get("unknown") and e.get("missing"), f"{where}: needs id, agreed, unknown and missing")
        check(ISO_DATE.match(str(e.get("date") or "")), f"{where}: date must be YYYY-MM-DD")
        check(link_ok(str(e.get("open") or "")), f"{where}: `open: {e.get('open')}` points nowhere")
        check(not set(e["countries"]) - ids, f"{where}: unknown countries {set(e['countries']) - ids}")
        check(4 <= len(e["tellings"]) <= 7, f"{where}: needs four to seven tellings")
        voices = []
        for t in e["tellings"]:
            w = f"{where}: {t.get('who')}"
            check(t.get("says") and t.get("leaves"), f"{w}: needs both `says` and `leaves`")
            check(t.get("country") in ids, f"{w}: unknown country {t.get('country')}")
            check(len(str(t.get("quote") or "").split()) < 15, f"{w}: keep the quote under 15 words")
            voices.append({"who": str(t["who"]), "place": str(t["place"]), "country": t["country"], "at": at(t.get("at"), w),
                           "quote": str(t.get("quote") or ""), "says": str(t["says"]), "leaves": str(t["leaves"]), "source": _sources([t.get("source")], w)[0]})
        tout.append({"id": e["id"], "title": str(e["title"]), "date": str(e["date"]), "pretty": pretty_date(str(e["date"])), "countries": e["countries"],
                     "open": str(e.get("open") or ""), "agreed": str(e["agreed"]), "tellings": voices, "unknown": str(e["unknown"]), "missing": str(e["missing"])})
    tout.sort(key=lambda x: x["date"], reverse=True)

    pdoc, pout = _load_yaml(content / "peoples.yaml") or {}, []
    for p in pdoc.get("peoples") or []:
        where = f"peoples.yaml: {p.get('id')}"
        check(all(p.get(k) for k in ("id", "name", "number", "language", "text", "now", "countries", "sources")), f"{where}: a field is missing")
        check(not set(p["countries"]) - ids, f"{where}: unknown countries {set(p['countries']) - ids}")
        pout.append({**{k: str(p.get(k) or "") for k in ("id", "name", "own", "also", "number", "language", "text", "now")},
                     "countries": p["countries"], "at": at(p.get("at"), where), "sources": _sources(p["sources"], where)})
    for lst, name in ((tout, "tellings"), (pout, "peoples")):
        check(len({x["id"] for x in lst}) == len(lst), f"{name}.yaml: an id is used twice")
    zones = json.loads((content / "zones.json").read_text())
    (data / "many.json").write_text(json.dumps({
        "tellings": tout, "peoples": pout, "pretty": pretty_date(str(pdoc.get("as_of"))), "zones": zones,
    }, ensure_ascii=False, separators=(",", ":")))


def _days_ago(news: dict, n: int) -> str:
    latest = max((x["date"] for x in news["items"]), default=date.today().isoformat())
    y, m, d = map(int, latest.split("-"))
    from datetime import timedelta
    return (date(y, m, d) - timedelta(days=n - 1)).isoformat()
