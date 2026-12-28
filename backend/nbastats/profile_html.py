"""First response for a profile, built from the same snapshot as the stats API."""
import json
from html import escape
from pathlib import Path

ORIGIN = "https://thestatsmerchant.com"
SHELL = Path(__file__).resolve().parents[1] / "index.html"


def document(kind: str, ident: int, name: str, season: str, stats: dict, history: list[dict]) -> str:
    player = kind == "players"
    path = f"/{kind}/{ident}"
    url = ORIGIN + path
    label = escape(name)
    title = f"{label} NBA Stats · TheStatsMerchant"
    columns = (("GP", "Games"), ("PTS_PG", "PPG"), ("AST_PG", "APG"), ("REB_PG", "RPG"),
               ("TS_PCT", "TS%"), ("BPM", "BPM")) if player else (
        ("GP", "Games"), ("W", "Wins"), ("L", "Losses"), ("PTS_PG", "PPG"), ("ORTG", "ORTG"), ("DRTG", "DRTG"))

    def number(key, value):
        if not isinstance(value, int | float):
            return "–"
        if key in ("GP", "W", "L"):
            return str(int(value))
        return f"{value * 100:.1f}%" if key == "TS_PCT" else f"{value:.1f}"

    def row(when, values):
        cells = "".join(f'<td class="p-2">{number(k, values.get(k))}</td>' for k, _ in columns)
        return f'<tr><th scope="row" class="p-2">{when}</th>{cells}</tr>'

    rows = [row(escape(season), stats)] if stats.get("GP") else []
    for entry in history:
        year = escape(entry["SEASON"])
        if year != season and entry.get("GP"):
            rows.append(row(f'<a href="{path}?season={year}">{year}</a>', entry))
    detail = "points, assists, rebounds and shooting efficiency" if player else "record, scoring and team efficiency"
    description = f"{label} NBA regular season stats: {detail}."
    tags = (f"<title>{title}</title>"
            f'<meta name="description" content="{description}">'
            f'<meta property="og:title" content="{title}"><meta property="og:description" content="{description}">'
            f'<meta property="og:type" content="website"><meta property="og:url" content="{url}">'
            f'<link rel="canonical" href="{url}">')
    headings = "".join(f'<th scope="col" class="p-2">{text}</th>' for _, text in columns)
    table = (f'<div class="overflow-x-auto"><table class="tabular-nums"><caption>NBA regular season</caption>'
             f'<thead><tr><th scope="col">Season</th>{headings}</tr></thead><tbody>{"".join(rows)}</tbody>'
             '</table></div>') if rows else ""
    about = {"@context": "https://schema.org", "@type": "Person" if player else "SportsTeam", "name": name, "url": url,
             **({} if player else {"sport": "Basketball"})}
    # A name must not be able to end the script. It is inside the summary, so that the website removes both together.
    schema = json.dumps(about).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    leaders = (("true-shooting-percentage", "TS% leaders"), ("per", "PER leaders")) if player else (
        ("offensive-rating", "Offensive rating leaders"), ("defensive-rating", "Defensive rating leaders"))
    links = "".join(f'<a href="/leaders/{kind}/{slug}">{text}</a>' for slug, text in leaders)
    content = (f'<main class="wrap py-5"><div id="profile-summary"><h1>{label}</h1>{table}'
               f'<script type="application/ld+json" data-schema="profile">{schema}</script>'
               f'<nav class="flex flex-wrap gap-4"><a href="/{kind}">{kind.title()}</a>'
               f'<a href="/leaders/{kind}">Leaders</a>{links}'
               '<a href="/glossary">What the stats mean</a></nav></div></main>')
    shell = SHELL.read_text(encoding="utf-8")
    return shell.replace("<title>TheStatsMerchant</title>", tags).replace(
        '<div id="root"></div>', f'<div id="root">{content}</div>')
