import socket

import pytest


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Tests must never contact NBA.com."""
    def blocked(self, address):
        raise AssertionError(f"test tried to connect to {address}")
    monkeypatch.setattr(socket.socket, "connect", blocked)
