import os
import socket

import pytest


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Tests must never contact NBA.com. The API test client needs a socket within this computer."""
    connect = socket.socket.connect

    def blocked(self, address):
        if address[0] in ("127.0.0.1", "::1"):
            return connect(self, address)
        raise AssertionError(f"test tried to connect to {address}")
    monkeypatch.setattr(socket.socket, "connect", blocked)


def pytest_terminal_summary(terminalreporter):
    """On GitHub, failures are also notes, which can be read without signing in."""
    if os.environ.get("GITHUB_ACTIONS"):
        for r in terminalreporter.stats.get("failed", []) + terminalreporter.stats.get("error", []):
            why = getattr(getattr(r.longrepr, "reprcrash", None), "message", "")[:500]
            terminalreporter.write_line(f"::error title={r.nodeid}::{why.replace('%', '%25').replace(chr(10), '%0A')}")
