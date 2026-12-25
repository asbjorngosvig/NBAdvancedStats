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
