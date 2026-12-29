"""Regular-season rankings. The JSON catalog is also used by the links on the site."""
import json
import math
from html import escape
from pathlib import Path

from . import profile_html

CATALOG = Path(__file__).resolve().parents[2] / "frontend/src/lib/leaderboards.json"
BOARDS = {(b["kind"], b["metric"]): b for b in json.loads(CATALOG.read_text(encoding="utf-8"))}
ORIGIN = profile_html.ORIGIN
MINIMUM = {"players": 5, "teams": 3}


def path(kind, metric, year, latest):
    return f"/leaders/{kind}/{metric}" + (f"/{year}" if year != latest else "")


def valid(value):
    return isinstance(value, int | float) and math.isfinite(value)


def display(value, fmt):
    if fmt == "share":
        return f"{value * 100:.1f}%"
    if fmt == "percent":
        return f"{value:.1f}%"
    return f"{value:.3f}" if fmt == "three" else f"{value:.1f}"


def rankings(kind, rows, qualifies, lower):
    """Read one season at a time. Keep only the top 50, with ties ranked on unrounded values."""
    prefix = "PLAYER" if kind == "players" else "TEAM"
    people = {}
    for r in rows:
        ident, name = r.get(prefix + "_ID"), r.get(prefix + "_NAME")
        if (isinstance(ident, int) and ident > 0 and isinstance(name, str) and name.strip()
                and isinstance(r.get("TEAM_ID"), int) and r["TEAM_ID"] > 0 and valid(r.get("GP")) and r["GP"] > 0
                and valid(r.get("PTS_PG"))):
            people[ident] = r
    ordered = sorted(people.items(), key=lambda item: (item[1][prefix + "_NAME"], item[0]))
    for (group, metric), board in BOARDS.items():
        if group != kind:
            continue
        stat = board["stat"]
        ranked = [(r[stat], ident, r) for ident, r in ordered if valid(r.get(stat)) and qualifies(r, stat)]
        if len(ranked) < MINIMUM[kind]:
            continue
        ranked.sort(key=lambda entry: entry[0], reverse=not lower(stat))
        top = []
        previous = None
        for position, (value, ident, r) in enumerate(ranked[:50], 1):
            if value != previous:
                rank = position
            previous = value
            top.append((rank, ident, r[prefix + "_NAME"], r.get("TEAM_ABBREVIATION") or "",
                        r.get("TEAM_ID"), display(value, board["format"]), r["GP"]))
        yield metric, top


def sitemap(index, latest):
    urls = (path(kind, metric, year, latest) for (kind, metric), years in index.items() for year in years)
    return ('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            "".join(f"<url><loc>{ORIGIN}{url}</loc></url>" for url in urls) + "</urlset>")


def result(index, kind, metric, season, latest, qualification):
    board = BOARDS[kind, metric]
    years = index[kind, metric]
    rows = [dict(rank=rank, id=ident, name=name, team=team, team_id=team_id, value=value, games=games)
            for rank, ident, name, team, team_id, value, games in years[season]]
    title = f"NBA {'Team ' if kind == 'teams' else ''}{board['label']} Leaders, {season}"
    base = f"/leaders/{kind}"
    current = f"{base}/{metric}"
    url = path(kind, metric, season, latest)
    query = f"?season={season}" if season != latest else ""
    crumbs = [("Home", "/"), ("Team leaders" if kind == "teams" else "Player leaders", base + query),
              (board["label"], current)]
    if query:
        crumbs.append((season, url))
    schema = {"@context": "https://schema.org", "@graph": [
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": i, "name": name, "item": ORIGIN + link.split("?")[0]}
            for i, (name, link) in enumerate(crumbs, 1)]},
        {"@type": "ItemList", "name": title, "url": ORIGIN + url, "numberOfItems": len(rows),
         "itemListElement": [
             {"@type": "ListItem", "position": i, "name": r["name"], "url": f"{ORIGIN}/{kind}/{r['id']}{query}",
              "description": f"{board['unit']}: {r['value']} · {r['games']} GP"}
             for i, r in enumerate(rows, 1)]}]}
    related = [key for (group, key), available in index.items() if group == kind and season in available]
    stat = board["stat"]
    glossary = stat if stat == "MIN_PG" else stat.removesuffix("_PG")
    return {**board, "glossary": f"/glossary#{kind}-{glossary}",
            "season": season, "latest": latest, "seasons": list(years), "related": related, "rows": rows,
            "qualification": qualification, "title": title, "schema": schema, "crumbs": crumbs, "path": url}


def document(data):
    kind, metric, season, latest = (data[key] for key in ("kind", "metric", "season", "latest"))
    query = f"?season={season}" if season != latest else ""
    title = escape(data["title"])
    description = title + ". " + escape(data["definition"])
    url = ORIGIN + data["path"]
    head = (f"<title>{title} · TheStatsMerchant</title>"
            f'<meta name="description" content="{description}"><link rel="canonical" href="{url}">'
            f'<meta property="og:title" content="{title} · TheStatsMerchant">'
            '<meta property="og:type" content="website">'
            f'<meta property="og:description" content="{description}"><meta property="og:url" content="{url}">')
    schema = json.dumps(data["schema"], ensure_ascii=False).replace("<", "\\u003c")
    crumbs = " › ".join(f'<a href="{link}">{escape(name)}</a>' for name, link in data["crumbs"])
    seasons = " ".join(f'<a href="{path(kind, metric, y, latest)}">{y}</a>' for y in data["seasons"])
    related = " ".join(f'<a href="{path(kind, m, season, latest)}">{escape(BOARDS[kind, m]["label"])}</a>'
                       for m in data["related"] if m != metric)
    player = kind == "players"
    rows = []
    for r in data["rows"]:
        team = (f'<td><a href="/teams/{r["team_id"]}{query}">{escape(r["team"])}</a></td>' if player else "")
        # The name leads to the season of the page, and this to the page with all of them.
        profile = (f'<td><a href="/players/{r["id"]}" aria-label="Seasons of {escape(r["name"])}">Seasons</a></td>'
                   if player and query else "")
        rows.append(f'<tr><td>{r["rank"]}</td><th scope="row" class="p-2 text-left">'
                    f'<a href="/{kind}/{r["id"]}{query}">{escape(r["name"])}</a></th>{team}'
                    f'<td>{r["value"]}</td><td>{r["games"]}</td>{profile}</tr>')
    who = "<th>Player</th><th>Team</th>" if player else "<th>Team</th>"
    every = "<th>All seasons</th>" if player and query else ""
    content = (f'<main class="wrap py-5"><div id="profile-summary"><nav aria-label="Breadcrumb">{crumbs}</nav>'
               f'<h1>{title}</h1><p>{escape(data["definition"])}</p><p>{escape(data["qualification"])}</p>'
               '<div class="panel overflow-x-auto"><table class="w-full tabular-nums"><thead><tr><th>Rank</th>'
               f'{who}<th>{escape(data["unit"])}</th><th>GP</th>{every}</tr></thead><tbody>{"".join(rows)}</tbody></table>'
               f'</div><p>Source: NBA.com</p><a href="{data["glossary"]}">'
               f'What the stat means</a><nav aria-label="Seasons">{seasons}</nav>'
               f'<nav aria-label="Leaders by stat">{related}</nav>'
               f'<script type="application/ld+json">{schema}</script></div></main>')
    shell = profile_html.SHELL.read_text(encoding="utf-8")
    return shell.replace("<title>TheStatsMerchant</title>", head).replace(
        '<div id="root"></div>', f'<div id="root">{content}</div>')
