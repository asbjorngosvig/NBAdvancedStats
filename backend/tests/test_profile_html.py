import json
import re
from html.parser import HTMLParser

import pytest

from nbastats import profile_html


@pytest.fixture(autouse=True)
def shell(tmp_path, monkeypatch):
    path = tmp_path / "index.html"
    path.write_text('<title>TheStatsMerchant</title><div id="root"></div>', encoding="utf-8")
    monkeypatch.setattr(profile_html, "SHELL", path)


class Reader(HTMLParser):
    """Reads a page like a browser does, where only `</script` ends a script."""
    def __init__(self, html):
        super().__init__()
        self.schemas, self.links, self.headings, self.inside = [], [], [], None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        self.inside = tag
        if tag == "a":
            self.links.append(dict(attrs)["href"])

    def handle_endtag(self, tag):
        self.inside = None

    def handle_data(self, data):
        if self.inside == "script":
            self.schemas.append(json.loads(data))
        if self.inside == "h1":
            self.headings.append(data)


@pytest.mark.parametrize("kind, about", [("players", {"@type": "Person"}),
                                         ("teams", {"@type": "SportsTeam", "sport": "Basketball"})])
@pytest.mark.parametrize("name", ["Nikola Jokić", "O'Neale \"Jr.\" & Søn", "</script><script>alert(1)</script><!--"])
def test_schema_has_the_visible_name_and_cannot_be_escaped(kind, about, name):
    html = profile_html.document(kind, 7, name, "2026-27", {"GP": 3}, [])
    page = Reader(html)
    assert page.schemas == [{"@context": "https://schema.org", "name": name,
                             "url": f"https://thestatsmerchant.com/{kind}/7", **about}]
    assert "".join(page.headings) == name
    assert len(re.findall("</script", html)) == 1 and "<!--" not in html
    # The website keeps the summary while it loads, and removes it with everything in it.
    assert html.index('id="profile-summary"') < html.index("application/ld+json") < html.index("</main>")


@pytest.mark.parametrize("kind, slugs", [("players", ["true-shooting-percentage", "per"]),
                                         ("teams", ["offensive-rating", "defensive-rating"])])
def test_links_to_the_leaders_of_this_season(kind, slugs):
    links = Reader(profile_html.document(kind, 7, "Name", "2026-27", {}, [])).links
    assert links == [f"/{kind}", f"/leaders/{kind}", *(f"/leaders/{kind}/{slug}" for slug in slugs), "/glossary"]
