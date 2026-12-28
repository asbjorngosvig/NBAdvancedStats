"""Pick a player: which pairs are shown, and how the answers are counted."""
import json
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from nbastats import answers, api, db, load, pairs

S, ST = "2026-27", "Regular Season"
HOME, OTHER = "8.8.8.8", "1.1.1.1"


def player(id, rating, **changes):
    """Someone who scores more has fewer rebounds, so that nobody is ahead in everything."""
    return {"PLAYER_ID": id, "RATING": rating, "MIN_PG": 30, "POSITION": "G", "PTS_PG": id, "REB_PG": 50 - id,
            "AST_PG": 4, "TS_PCT": 0.6, "STOCKS_PG": 1, "BPM": -1.5, **changes}


# --- Which pairs ---

def test_only_regulars_with_a_rating_and_every_stat():
    rows = [player(1, 60), player(2, 60, MIN_PG=23.9), player(3, 60, MIN_PG=24), player(4, None),
            player(5, 60, TS_PCT=None), player(6, 60, MIN_PG=None), player(7, 60, BPM=0)]
    del rows[1]["BPM"]
    assert [p["PLAYER_ID"] for p in pairs.regulars(rows)] == [1, 3, 7]


@pytest.mark.parametrize("rating, hard", [(61.9, False), (62, True), (66, True), (66.1, False), (54, True), (58, True)])
def test_only_players_who_are_hard_to_choose_between(rating, hard):
    assert pairs.close(player(1, 60), player(2, rating)) is hard


def test_nobody_is_ahead_in_everything():
    assert not pairs.close(player(1, 60), player(2, 64, REB_PG=49))  # as many rebounds and more points
    assert not pairs.close(player(2, 64, REB_PG=49), player(1, 60))


def test_the_same_kind_of_position_first():
    rows = [player(1, 60, POSITION="G-F"), player(2, 63, POSITION="F-G"), player(3, 64, POSITION="G"),
            player(4, 62, POSITION=None), player(5, 64, POSITION=None)]
    for number in range(10):
        chosen = pairs.choose(rows, number)
        assert chosen[0] == (1, 3)
        assert set(chosen) == {(1, 2), (1, 3), (1, 4), (1, 5), (3, 4), (4, 5)}


def test_the_same_list_for_everyone_and_another_one_later():
    rows = [player(i, 50 + i % 12) for i in range(1, 60)]
    first = pairs.choose(rows, 25)
    assert first == pairs.choose(rows[::-1], 25)
    assert len(first) == len(set(first)) == pairs.MOST
    assert all(a < b for a, b in first)
    later = pairs.choose(rows, 26)
    assert later[:20] != first[:20]
    # A new list does not begin with the same pairs as the last one.
    assert len(set(first[:20]) & set(later[:20])) < 10


def test_new_data_only_moves_the_pairs_of_players_who_changed():
    rows = [player(i, 50 + i % 12) for i in range(1, 25)]
    before = pairs.choose(rows, 25)
    after = pairs.choose([r for r in rows if r["PLAYER_ID"] != 7], 25)
    assert len(before) < pairs.MOST
    assert set(after) == {p for p in before if 7 not in p}


def test_a_star_comes_as_often_as_others_who_have_more_pairs():
    # Two stars only have each other, and 20 others make 100 pairs. The stars are 2 of the 22 who can be drawn first.
    rows = [player(i, 50 + 3 * (i % 2)) for i in range(1, 21)] + [player(98, 92), player(99, 95)]
    assert len(pairs.choose(rows, 0)) == 101
    first = sum(pairs.choose(rows, number)[0] == (98, 99) for number in range(660))
    assert 45 <= first <= 80  # 60 expected, and 7 if every pair was as likely


def test_no_pairs_without_players():
    assert pairs.choose([], 1) == pairs.choose([player(1, 60)], 1) == pairs.choose([player(1, 60), player(2, 90)], 1)
    assert pairs.choose([], 1) == []


def test_a_list_lasts_two_weeks_from_a_monday():
    def at(*when):
        return pairs.period(datetime(*when, tzinfo=UTC))
    assert at(2026, 1, 5) == 0
    assert (at(2026, 12, 20, 23, 59), at(2026, 12, 21), at(2027, 1, 3, 23, 59), at(2027, 1, 4)) == (24, 25, 25, 26)
    assert pairs.period() == pairs.period(datetime.now(UTC))


# --- The API ---

@pytest.fixture(scope="module")
def made(tmp_path_factory):
    import demo
    path = tmp_path_factory.mktemp("league") / "t.sqlite"
    with closing(db.connect(path)) as con:
        demo.fill(con)
    return path


@pytest.fixture
def client(made, tmp_path, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(shutil.copy(made, tmp_path / "nba.sqlite")))
    monkeypatch.delenv("ANSWERS_DB", raising=False)
    monkeypatch.setattr(api, "answer_limit", answers.Limit())
    yield TestClient(api.app)
    if api.answer_limit.timer:
        api.answer_limit.timer.cancel()


@pytest.fixture
def pair(client):
    return client.get("/api/pairs").json()["pairs"][0]


def send(client, pair, choice=None, address=HOME, status=200):
    response = client.post("/api/pairs/answers", json={"pair": pair, "choice": choice}, headers={"X-Visitor": address})
    assert response.status_code == status, response.text
    return response.json()


def saved(path):
    with closing(sqlite3.connect(path)) as con:
        return con.execute("SELECT * FROM answers").fetchall()


def test_the_pairs_come_with_their_players_and_not_with_the_answers(client, pair):
    send(client, pair, pair[0])
    found = client.get("/api/pairs").json()
    assert found["season"] == S and 0 < len(found["pairs"]) <= pairs.MOST
    assert {p["id"] for p in found["players"]} == {i for p in found["pairs"] for i in p}
    assert all(set(p) == {"id", "name", "team_id", "team", "RATING", *pairs.STATS} for p in found["players"])
    rows = {r["id"]: r for r in client.get("/api/players").json()["rows"]}
    assert all(p[c] == rows[p["id"]][c] for p in found["players"] for c in ("name", "team", "PTS_PG", "RATING"))


def test_counts_what_everyone_picked(client, pair):
    a, b = pair
    assert send(client, pair) == {"counted": False, "answers": {str(a): 0, str(b): 0}}
    assert send(client, pair, a) == {"counted": True, "answers": {str(a): 1, str(b): 0}}
    assert send(client, [b, a], b, OTHER) == {"counted": True, "answers": {str(a): 1, str(b): 1}}  # either order
    assert send(client, pair, b, "9.9.9.9")["answers"] == {str(a): 1, str(b): 2}
    assert send(client, pair) == {"counted": False, "answers": {str(a): 1, str(b): 2}}


def test_only_the_totals_are_on_the_disk(client, pair, tmp_path):
    send(client, pair, pair[1])
    send(client, pair, pair[1], OTHER)
    assert saved(tmp_path / "answers.sqlite") == [(S, *pair, 0, 2)]
    assert {f.name for f in tmp_path.iterdir()} <= {"nba.sqlite", "nba.sqlite-wal", "nba.sqlite-shm", "answers.sqlite"}
    assert not any(address.encode() in f.read_bytes() for f in tmp_path.glob("answers*") for address in (HOME, OTHER))


def test_the_answer_of_the_api_is_never_kept(client, pair):
    response = client.post("/api/pairs/answers", json={"pair": pair})
    assert response.headers["cache-control"] == "no-store"


def test_the_same_address_counts_once_for_each_pair(client):
    first, second = client.get("/api/pairs").json()["pairs"][:2]
    assert send(client, first, first[0])["counted"]
    again = send(client, first, first[1])
    assert again == {"counted": False, "answers": {str(first[0]): 1, str(first[1]): 0}}
    assert send(client, second, second[0])["counted"]


def test_simultaneous_answers_all_count(client, pair):
    def one(i):
        return send(client, pair, pair[i % 2], f"8.8.8.{i + 1}")["counted"]
    with ThreadPoolExecutor(12) as pool:
        assert all(pool.map(one, range(60)))
    assert set(send(client, pair)["answers"].values()) == {30}


def test_two_programs_can_save_at_once(tmp_path, monkeypatch):
    # Each connection is its own, as when an old and a new container run for a moment beside each other.
    monkeypatch.setenv("ANSWERS_DB", str(tmp_path / "a.sqlite"))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda i: answers.add(S, (1, 2), 1 + i % 2), range(40)))
    assert answers.totals(S, (1, 2)) == {1: 20, 2: 20}


@pytest.mark.parametrize("body", [
    "", "{", "[]", "null", "{}", '{"pair": 1}', '{"pair": [%d]}', '{"pair": [%d, %d, %d]}', '{"pair": ["%d", "%d"]}',
    '{"pair": [%d, %d], "choice": "%d"}', '{"pair": [%d, %d], "choice": 1.5}', '{"pair": [%d, %d], "choice": true}',
    '{"pair": [%d, %d], "times": 9}', '{"pair": [0, %d]}', '{"pair": [%d, 1e400]}',
    '{"pair": [%d, 99999999999999999999]}'])
def test_refuses_what_is_no_answer(client, pair, body, tmp_path):
    body = body % tuple((pair * 2)[:body.count("%d")])
    assert client.post("/api/pairs/answers", content=body).status_code == 422
    assert not (tmp_path / "answers.sqlite").exists()


def test_refuses_players_who_are_not_a_pair(client, pair, tmp_path):
    known = {tuple(p) for p in client.get("/api/pairs").json()["pairs"]}
    known |= {tuple(p) for p in pairs.choose(rated(client), pairs.period() - 1)}
    ids = sorted({i for p in known for i in p})
    other = next([a, b] for a in ids for b in ids if a < b and (a, b) not in known)
    send(client, other, other[0], status=404)
    send(client, [pair[0], pair[0]], pair[0], status=404)
    send(client, pair, next(i for i in ids if i not in pair), status=422)
    assert not (tmp_path / "answers.sqlite").exists()


def rated(client):
    rows = client.get("/api/players").json()["rows"]
    with closing(db.connect_readonly()) as con:  # the pairs use the position in NBA.com's list
        listed = dict(con.execute("SELECT PLAYER_ID, POSITION FROM calc_player WHERE SEASON = ?", (S,)).fetchall())
    return [{**r, "PLAYER_ID": r["id"], "POSITION": listed[r["id"]]} for r in rows]


def test_the_list_before_still_counts_but_no_older_one(client, monkeypatch):
    now, lists = pairs.period(), {}
    for number in range(now - 2, now + 1):
        monkeypatch.setattr(pairs, "MOST", 5)
        lists[number] = [list(p) for p in pairs.choose(rated(client), number)]
    only = {n: next(p for p in lists[n] if not any(p in lists[m] for m in lists if m != n)) for n in lists}
    assert send(client, only[now], only[now][0])["counted"] and send(client, only[now - 1], only[now - 1][0])["counted"]
    send(client, only[now - 2], only[now - 2][0], status=404)


def test_refuses_a_large_body_and_other_websites(client, pair):
    large = json.dumps({"pair": pair}) + " " * 1000
    assert client.post("/api/pairs/answers", content=large).status_code == 413
    assert client.post("/api/pairs/answers", content=(b" " * 100 for _ in range(50))).status_code == 413  # no length
    for site, status in (("cross-site", 403), ("same-site", 403), ("none", 403), ("same-origin", 200)):
        response = client.post("/api/pairs/answers", json={"pair": pair}, headers={"Sec-Fetch-Site": site})
        assert response.status_code == status
    assert client.get("/api/pairs/answers").status_code == 405


@pytest.mark.parametrize("broken", ["a folder", "not a database", "no such folder"])
def test_the_game_goes_on_when_nothing_can_be_saved(client, pair, broken, tmp_path, monkeypatch):
    place = tmp_path / "place"
    if broken == "a folder":
        place.mkdir()
    elif broken == "not a database":
        place.write_bytes(b"something else " * 100)
    else:
        place = place / "answers.sqlite"
    monkeypatch.setenv("ANSWERS_DB", str(place))
    send(client, pair, pair[0], status=503)
    assert client.get("/api/pairs").status_code == 200
    # It did not count, so it can when the disk is well again.
    monkeypatch.setenv("ANSWERS_DB", str(tmp_path / "well.sqlite"))
    assert send(client, pair, pair[0])["counted"]


def test_answers_survive_new_data_and_are_beside_it_unless_told_otherwise(client, pair, tmp_path, monkeypatch):
    send(client, pair, pair[0])
    with closing(sqlite3.connect(tmp_path / "nba.sqlite")) as old, closing(sqlite3.connect(tmp_path / "copy")) as new:
        old.backup(new)
        new.execute("PRAGMA journal_mode=DELETE")
    with (tmp_path / "copy").open("rb") as sent:
        assert load.main(["--db", str(tmp_path / "nba.sqlite")], sent) == 0
    assert send(client, pair)["answers"][str(pair[0])] == 1
    monkeypatch.setenv("ANSWERS_DB", str(tmp_path / "other.sqlite"))
    assert send(client, pair)["answers"][str(pair[0])] == 0
    assert (tmp_path / "other.sqlite").exists()


def test_no_pairs_before_there_is_data(tmp_path, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "empty.sqlite"))
    db.connect().close()
    client = TestClient(api.app)
    assert client.get("/api/pairs").status_code == 404
    assert client.post("/api/pairs/answers", json={"pair": [1, 2], "choice": 1}).status_code == 404
    assert not (tmp_path / "answers.sqlite").exists()


# --- Who counts ---

@pytest.mark.parametrize("address, who", [
    ("8.8.8.8", "8.8.8.8"), ("::ffff:8.8.8.8", "8.8.8.8"),
    ("2001:4860:4860:1:2:3:4:5", "2001:4860:4860:1::"), ("2001:4860:4860:1::9", "2001:4860:4860:1::"),
    ("172.18.0.1", None), ("127.0.0.1", None), ("fd00::1", None), ("::1", None), ("testclient", None), ("", None),
    (None, None)])
def test_whose_address_it_is(address, who):
    assert answers.visitor(address) == who


@pytest.fixture
def limit():
    limit = answers.Limit()
    yield limit
    if limit.timer:
        limit.timer.cancel()


def test_nobody_counts_endlessly(limit, monkeypatch):
    count = []
    for i in range(limit.EACH + 5):
        limit.take("a", (i, 9999), lambda: count.append(1))
    assert len(count) == limit.EACH
    assert limit.take("b", (1, 9999), lambda: None)  # and others are not hindered
    # Without an address it can be many people, so they may answer the same pair, but there is an end to that too.
    assert sum(limit.take(None, (1, 2), lambda: None) for _ in range(limit.UNKNOWN + 5)) == limit.UNKNOWN
    monkeypatch.setattr(limit, "ALL", limit.count.total() + 1)
    assert [limit.take(who, (1, 2), lambda: None) for who in ("c", "d")] == [True, False]


def test_everything_about_visitors_is_forgotten_after_an_hour(limit, monkeypatch):
    timers = []

    class Timer:
        def __init__(self, seconds, run):
            self.seconds, self.run, self.started = seconds, run, False
            timers.append(self)

        def start(self):
            self.started = True

        def cancel(self):
            pass
    monkeypatch.setattr(answers.threading, "Timer", Timer)
    assert limit.take(HOME, (1, 2), lambda: None) and limit.take(OTHER, (1, 2), lambda: None)
    assert not limit.take(HOME, (1, 2), lambda: None)
    assert len(timers) == 1 and timers[0].started and timers[0].seconds == timedelta(hours=1).total_seconds()
    timers[0].run()
    assert not limit.pairs and not limit.count
    assert limit.take(HOME, (1, 2), lambda: None) and len(timers) == 2


def test_an_answer_that_was_not_saved_uses_nothing(limit):
    def fail():
        raise sqlite3.OperationalError("disk full")
    with pytest.raises(sqlite3.OperationalError):
        limit.take(HOME, (1, 2), fail)
    assert not limit.pairs and not limit.count and not limit.timer
    assert limit.take(HOME, (1, 2), lambda: None)


def test_where_the_file_is_without_any_settings(monkeypatch):
    monkeypatch.delenv("NBA_DB", raising=False)
    monkeypatch.delenv("ANSWERS_DB", raising=False)
    assert answers.path() == db.DEFAULT_PATH.with_name("answers.sqlite")


def test_a_stuck_file_does_not_keep_the_others_waiting(limit, monkeypatch):
    monkeypatch.setattr(limit, "WAIT", 0.01)
    with limit.lock, pytest.raises(sqlite3.OperationalError):
        limit.take(HOME, (1, 2), lambda: None)
    assert limit.take(HOME, (1, 2), lambda: None)
