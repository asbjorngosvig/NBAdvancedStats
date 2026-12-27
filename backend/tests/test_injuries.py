from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, injuries
from nbastats.source import NbaSource, SourceError, Table, parse_injury_report, pdf_words

S = "2026-27"
COLUMNS = ["GAME_DATE", "TEAM_NAME", "PLAYER_NAME", "STATUS", "KIND", "REASON"]
TITLE = [(289, 533, "Injury"), (356, 533, "Report:"), (438, 533, "12/27/26"), (399, 50, "Page"), (420, 50, "1")]
HEAD = [(x, 480, w) for x, w in ((23, "Game"), (53, "Date"), (120, "Game"), (149, "Time"), (200, "Matchup"),
                                 (264, "Team"), (425, "Player"), (457, "Name"), (586, "Current"), (624, "Status"),
                                 (666, "Reason"))]


def words(y, date=None, matchup=None, team=None, player=None, status=None, reason=None):
    cells = ((24, date), (121, matchup and "03:30 (ET)"), (201, matchup), (265, team), (426, player), (587, status),
             (667, reason))
    return [(x + 9 * i, y, w) for x, text in cells if text for i, w in enumerate(text.split())]


def test_a_report_with_divided_words_and_a_list_that_goes_on_on_the_next_page():
    first = [*TITLE, *HEAD,
             *words(459, "12/27/2026", "OKC@HOU", "Oklahoma City Thunder", "Gilgeous- Alexander, Shai", "Out",
                    "Injury/Illness - Left Knee- Torn ACL/"), *words(445, reason="MCL"),
             *words(420, team="Houston Rockets", player="Smith Jr., Jabari", status="Probable",
                    reason="Injury/Illness - Right")]
    second = [*TITLE, *words(507, reason="Ankle Sprain / Bruise"),
              *words(485, player="Thornton, Bruce", status="Out", reason="G League - Two- Way"),
              *words(470, player="DeRozan, DeMar", status="Out", reason="Personal Reasons"),
              *words(450, matchup="BKN@NYK", team="Brooklyn Nets", reason="NOT YET SUBMITTED"),
              *words(430, team="New York Knicks"),
              *words(400, "12/28/2026", "CLE@BOS", "Boston Celtics", "Bo, Al", "Out", "Injury/Illness - Illness")]
    table = parse_injury_report([first, second])
    assert table.columns == COLUMNS
    assert table.rows == [
        ["2026-12-27", "Oklahoma City Thunder", "Shai Gilgeous-Alexander", "Out", "Injury/Illness",
         "Left Knee-Torn ACL/MCL"],
        ["2026-12-27", "Houston Rockets", "Jabari Smith Jr.", "Probable", "Injury/Illness",
         "Right Ankle Sprain / Bruise"],
        ["2026-12-27", "Houston Rockets", "Bruce Thornton", "Out", "G League", "Two-Way"],
        ["2026-12-27", "Houston Rockets", "DeMar DeRozan", "Out", "Personal Reasons", ""],
        ["2026-12-27", "New York Knicks", None, None, None, None],
        ["2026-12-28", "Boston Celtics", "Al Bo", "Out", "Injury/Illness", "Illness"]]


def test_two_teams_below_each_other_without_players():
    page = [*TITLE, *HEAD, *words(459, "12/27/2026", "MIA@BOS", "Miami Heat"), *words(437, team="Boston Celtics")]
    assert [r[1] for r in parse_injury_report([page]).rows] == ["Miami Heat", "Boston Celtics"]


@pytest.mark.parametrize("pages", [[], [[]], [TITLE], [[*TITLE, *HEAD[:-1]]]])
def test_another_kind_of_file_is_an_error(pages):
    with pytest.raises(SourceError):
        parse_injury_report(pages)


def make_pdf(*texts):
    stream = b"".join(b"BT /F 9 Tf %d %d Td (%s) Tj ET\n" % (x, y, t.encode()) for x, y, t in texts)
    objects = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
               b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>",
               b"<</Length %d>>stream\n%sendstream" % (len(stream), stream),
               b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, places = b"%PDF-1.4\n", []
    for i, o in enumerate(objects, 1):
        places.append(len(out))
        out += b"%d 0 obj%sendobj\n" % (i, o)
    table = b"".join(b"%010d 00000 n \n" % p for p in places)
    return out + b"xref\n0 6\n0000000000 65535 f \n%strailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (
        table, len(out))


class Web:
    """Answers one request after another, with a status and a file or an exception."""
    def __init__(self, monkeypatch, *answers):
        self.answers, self.asked, self.waits = list(answers), [], []
        monkeypatch.setattr("nbastats.source.requests.get", self.get)
        monkeypatch.setattr("nbastats.source.time.sleep", self.waits.append)

    def get(self, url, **_):
        self.asked.append(url.rsplit("_", 3)[1:])
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer

        class Response:
            status_code, content = answer

            def raise_for_status(self):
                if self.status_code >= 400:
                    raise OSError(self.status_code)
        return Response()


AT = datetime(2026, 12, 27, 13, 45, tzinfo=injuries.NEW_YORK)


def test_downloads_and_reads_a_file(monkeypatch):
    file = make_pdf(*TITLE, *HEAD, *words(459, "12/27/2026", "MIA@BOS", "Miami Heat", "Bo, Al", "Out",
                                          "Injury/Illness - Flu"))
    assert [w for _, _, w in pdf_words(file)[0]][:3] == ["Injury", "Report:", "12/27/26"]
    web = Web(monkeypatch, OSError("timeout"), (500, b""), (200, file))
    assert NbaSource().injury_report(AT).rows == [["2026-12-27", "Miami Heat", "Al Bo", "Out", "Injury/Illness", "Flu"]]
    assert web.asked == [["2026-12-27", "01", "45PM.pdf"]] * 3 and web.waits == [1.0, 10, 20]


def test_a_missing_file_is_nothing_and_a_broken_one_an_error(monkeypatch):
    web = Web(monkeypatch, (403, b"<Error>"), *[(200, b"<html>")] * 3)
    assert NbaSource().injury_report(AT) is None and len(web.asked) == 1
    with pytest.raises(SourceError):
        NbaSource().injury_report(AT)


class Reports:
    """Reports by their time in New York."""
    def __init__(self, **reports):
        self.reports, self.asked = {k.replace("_", " "): v for k, v in reports.items()}, []

    def injury_report(self, at):
        key = f"d{at:%d %H%M}"
        self.asked.append(key)
        found = self.reports.get(key)
        if isinstance(found, Exception):
            raise found
        return found and Table(COLUMNS, found)


def hurt(team, player="Al Bo", day="2026-12-27", status="Out", kind="Injury/Illness"):
    return [day, team, player, status if player else None, kind if player else None, "Flu" if player else None]


@pytest.fixture
def con(tmp_path):
    c = db.connect(tmp_path / "t.sqlite")
    games = [("2026-12-15", 3, 4), ("2026-12-26", 1, 2), ("2026-12-27", 1, 3)]
    db.save_slice(c, "schedule", ["GAME_ID", "GAME_DATE", "STATUS", "HOME_TEAM_ID", "HOME_TEAM_NAME", "AWAY_TEAM_ID",
                                  "AWAY_TEAM_NAME"],
                  [[i, day, "final" if day < "2026-12-27" else "scheduled", h, f"Team {h}", a, f"Team {a}"]
                   for i, (day, h, a) in enumerate(games)], S, "All", {})
    yield c
    c.close()


NOW = datetime(2026, 12, 27, 18, 52, tzinfo=UTC)  # 13:52 in New York


def on_list(con, team):
    updated, rows = injuries.of_team(con, S, team)
    return updated, [r["PLAYER_NAME"] for r in rows]


def test_reads_the_missed_day_and_then_the_newest_report(con):
    source = Reports(d26_2345=[hurt("Team 1", day="2026-12-26"), hurt("Team 2", "Old Hurt", "2026-12-26")],
                     d27_1330=[hurt("Team 1", None)])
    assert injuries.update(con, source, S, NOW, lambda m: None) == 0
    assert source.asked == ["d26 2345", "d27 1345", "d27 1330"]  # no games on the days before, and 13:45 is late
    assert on_list(con, 1) == ("2026-12-27T18:30:00+00:00", [])  # nobody is hurt anymore
    assert on_list(con, 2) == ("2026-12-27T04:45:00+00:00", ["Old Hurt"])  # does not play today
    assert on_list(con, 3) == (None, [])  # has not sent in its list
    # Nothing is asked twice, and an older report never replaces a newer one.
    with con:
        con.execute("UPDATE dataset_status SET updated_at = '2026-12-27T18:52:00+00:00' WHERE dataset = 'injuries'")
    again = Reports(d27_1345=[hurt("Team 3")])
    assert injuries.update(con, again, S, NOW, lambda m: None) == 0 and again.asked == ["d27 1345"]
    assert injuries.store(con, S, datetime(2026, 12, 26, 12, tzinfo=UTC), Table(COLUMNS, [hurt("Team 1")])) == 0
    assert on_list(con, 1)[1] == [] and on_list(con, 3)[1] == ["Al Bo"]


def test_the_newest_game_counts_for_a_team_with_two_lists(con):
    both = [hurt("Team 1", "Old Hurt"), hurt("Team 1", "New Hurt", "2026-12-28")]
    injuries.store(con, S, NOW, Table(COLUMNS, both))
    assert on_list(con, 1)[1] == ["New Hurt"]


@pytest.mark.parametrize("answer", [None, SourceError("timeout"), [hurt("Team 1"), hurt("Another Team")]])
def test_a_failure_keeps_the_lists_and_is_tried_again(con, answer):
    injuries.store(con, S, datetime(2026, 12, 26, 12, tzinfo=UTC), Table(COLUMNS, [hurt("Team 1", "Before")]))
    source = Reports(d27_1345=answer)
    assert injuries.update(con, source, S, NOW, lambda m: None) == 1
    assert on_list(con, 1)[1] == ["Before"]
    assert con.execute("SELECT error FROM dataset_status WHERE dataset = 'injuries'").fetchone()[0]
    retry = Reports(d27_1345=[hurt("Team 1", "After")])
    assert injuries.update(con, retry, S, NOW, lambda m: None) == 0 and retry.asked == ["d26 2345", "d27 1345"]
    assert on_list(con, 1)[1] == ["After"]
    assert con.execute("SELECT error FROM dataset_status WHERE dataset = 'injuries'").fetchone()[0] is None


def test_asks_for_nothing_when_nobody_plays(con):
    source = Reports()
    assert injuries.update(con, source, S, datetime(2027, 7, 1, tzinfo=UTC), lambda m: None) == 0
    assert injuries.update(con, source, "2030-31", NOW, lambda m: None) == 0
    assert source.asked == []


def test_finds_teams_that_have_played_since_their_report(con):
    assert injuries.outdated(con, S, date(2026, 12, 28)) == [1, 2, 3, 4]
    injuries.store(con, S, NOW, Table(COLUMNS, [hurt("Team 1"), hurt("Team 2", day="2026-12-26"),
                                                hurt("Team 3", day="2026-12-14")]))
    assert injuries.outdated(con, S, date(2026, 12, 28)) == [3, 4]
    assert injuries.outdated(con, S, date(2026, 12, 16)) == []  # yesterday's games can still be on their way


def test_api_lists_the_injured_of_a_team(con, tmp_path, monkeypatch):
    def save(table, season_type, *rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, season_type, {})
    save("players", "Regular Season", *[
        {"PERSON_ID": i, "PLAYER_FIRST_NAME": first, "PLAYER_LAST_NAME": last, "TEAM_ID": team, "POSITION": "G",
         "TEAM_ABBREVIATION": "T"}
        for i, first, last, team in ((5, "Luka", "Dončić", 1), (6, "Jimmy", "Butler III", 1), (7, "Al", "Bo", 1),
                                     (8, "Al", "Bo", 2), (9, "Cy", "Dahl", 1))])
    save("calc_player", "Regular Season", *[{"PLAYER_ID": i, "TEAM_ID": 1, "MIN": m, "GP": 1, "POSS": 1}
                                            for i, m in ((5, 900), (6, 100), (7, 500))])
    db.set_status(con, "team_games", S, "Regular Season", 1, 1)
    injuries.store(con, S, NOW, Table(COLUMNS, [
        hurt("Team 1", "Luka Doncic", status="Questionable"), hurt("Team 1", "Jimmy Butler"), hurt("Team 1", "Al Bo"),
        hurt("Team 1", "Not Listed"), hurt("Team 1", "Cy Dahl", status="Available"),
        hurt("Team 1", "Two Way", kind="G League"), hurt("Team 2", None)]))
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    client = TestClient(api.app)
    answer = client.get("/api/teams/1/injuries").json()
    assert answer["updated"] == "2026-12-27T18:52:00+00:00"
    assert [(r["id"], r["name"], r["status"], r["injury"]) for r in answer["rows"]] == [
        (7, "Al Bo", "Out", "Flu"), (6, "Jimmy Butler III", "Out", "Flu"), (None, "Not Listed", "Out", "Flu"),
        (5, "Luka Dončić", "Questionable", "Flu")]
    assert client.get("/api/teams/2/injuries").json()["rows"] == []
    nothing = client.get("/api/teams/3/injuries").json()
    assert (nothing["updated"], nothing["rows"]) == (None, [])
