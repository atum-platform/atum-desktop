"""Loopback and fencing tests for the gateway atum.people_facts.request / respond pair."""

from __future__ import annotations

import copy
import json
import threading
import time

import pytest

from hermes_state import SessionDB
from tui_gateway import server
from tui_gateway.people_facts import GatewayPeopleFactsBridge, admission

FACTS_SENTINEL = "SENTINEL-GATEWAY-PEOPLE-FACTS-773"


@pytest.fixture
def gateway_session(monkeypatch: pytest.MonkeyPatch, tmp_path):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(server, "_sessions", {})
    monkeypatch.setattr(server, "_idempotency_keys", {})
    monkeypatch.setattr(server, "_schedule_agent_build", lambda *a: None)
    monkeypatch.setattr(server, "_schedule_session_cap_enforcement", lambda: None)
    db = SessionDB(tmp_path / "state.db")
    monkeypatch.setattr(server, "_get_db", lambda: db)
    resp = server.handle_request(
        {
            "jsonrpc": "2.0",
            "id": "create",
            "method": "session.create",
            "params": {"source": "matrix", "async_delivery": False},
        }
    )
    sid = resp["result"]["session_id"]
    session = server._sessions[sid]
    session["running"] = True
    session["active_turn_id"] = "turn-1"
    yield sid, session, db
    db.close()


def test_admission_enforces_trusted_stdio_and_bool():
    stdio = object()
    other = object()
    session_stdio = {"transport": stdio}
    session_ws = {"transport": other}

    assert admission({}, session_stdio, stdio, stdio) is False
    assert admission({"people_facts": False}, session_stdio, stdio, stdio) is False
    assert admission({"people_facts": True}, session_stdio, stdio, stdio) is True

    with pytest.raises(ValueError):
        admission({"people_facts": True}, session_stdio, other, stdio)
    with pytest.raises(ValueError):
        admission({"people_facts": True}, session_ws, stdio, stdio)
    with pytest.raises(ValueError):
        admission({"people_facts": "yes"}, session_stdio, stdio, stdio)


def test_loopback_request_respond_and_strict_fencing(gateway_session, monkeypatch: pytest.MonkeyPatch):
    sid, session, _ = gateway_session
    bridge = GatewayPeopleFactsBridge(session, sid, turn_id="turn-1", timeout_seconds=1.0)
    session["_people_facts_bridge"] = bridge

    emitted: list[tuple[str, str, dict]] = []

    def _controller(event: str, event_sid: str, payload: dict):
        emitted.append((event, event_sid, copy.deepcopy(payload)))
        assert event == "atum.people_facts.request"
        assert event_sid == sid
        assert set(payload) == {"request_id", "turn_id"}
        assert payload["turn_id"] == "turn-1"

        # 1. Wrong transport is refused with 4003.
        monkeypatch.setattr(server, "current_transport", lambda: object())
        bad_transport = server.handle_request(
            {
                "jsonrpc": "2.0",
                "id": "r-bad-t",
                "method": "atum.people_facts.respond",
                "params": {
                    "session_id": sid,
                    "request_id": payload["request_id"],
                    "turn_id": "turn-1",
                    "result": json.dumps({"ok": True, "facts": FACTS_SENTINEL}),
                },
            }
        )
        assert "error" in bad_transport and bad_transport["error"]["code"] == 4003
        monkeypatch.setattr(server, "current_transport", lambda: None)

        # 2. Wrong turn_id, unknown request_id, forged keys, bad types are all rejected (accepted=False).
        def _send_reply(req_id, turn_id, result_obj):
            return server.handle_request(
                {
                    "jsonrpc": "2.0",
                    "id": "r",
                    "method": "atum.people_facts.respond",
                    "params": {
                        "session_id": sid,
                        "request_id": req_id,
                        "turn_id": turn_id,
                        "result": json.dumps(result_obj),
                    },
                }
            )["result"]["accepted"]

        assert _send_reply(payload["request_id"], "wrong-turn", {"ok": True, "facts": FACTS_SENTINEL}) is False
        assert _send_reply("unknown-req", "turn-1", {"ok": True, "facts": FACTS_SENTINEL}) is False
        assert _send_reply(payload["request_id"], "turn-1", {"ok": True, "facts": FACTS_SENTINEL, "extra": 1}) is False
        assert _send_reply(payload["request_id"], "turn-1", {"ok": True, "facts": 123}) is False
        assert _send_reply(payload["request_id"], "turn-1", {"ok": False, "error": "arbitrary"}) is False

        # 3. Valid reply accepted once; duplicate reply rejected.
        assert _send_reply(payload["request_id"], "turn-1", {"ok": True, "facts": FACTS_SENTINEL}) is True
        assert _send_reply(payload["request_id"], "turn-1", {"ok": True, "facts": "DUPLICATE"}) is False
        return True

    monkeypatch.setattr(server, "_emit", _controller)
    assert bridge.fetch() == FACTS_SENTINEL
    assert len(emitted) == 1

    # 4. Late response after fetch completed is rejected.
    late = server.handle_request(
        {
            "jsonrpc": "2.0",
            "id": "late",
            "method": "atum.people_facts.respond",
            "params": {
                "session_id": sid,
                "request_id": emitted[0][2]["request_id"],
                "turn_id": "turn-1",
                "result": json.dumps({"ok": True, "facts": "LATE"}),
            },
        }
    )
    assert late["result"] == {"accepted": False}


def test_timeout_abort_and_error_return_empty_without_failing(gateway_session, monkeypatch: pytest.MonkeyPatch):
    sid, session, _ = gateway_session

    # A. Unanswered request times out cleanly -> "" and late response rejected.
    seen_req_ids: list[str] = []
    monkeypatch.setattr(
        server,
        "_emit",
        lambda _e, _s, payload: (seen_req_ids.append(payload["request_id"]), True)[1],
    )
    bridge = GatewayPeopleFactsBridge(session, sid, turn_id="turn-1", timeout_seconds=0.05)
    session["_people_facts_bridge"] = bridge
    assert bridge.fetch() == ""
    assert len(seen_req_ids) == 1
    assert bridge.respond(seen_req_ids[0], json.dumps({"ok": True, "facts": "TOO-LATE"}), turn_id="turn-1") is False

    # B. Abort / close mid-wait wakes immediately and returns "".
    emitted_event = threading.Event()
    monkeypatch.setattr(server, "_emit", lambda _e, _s, _p: (emitted_event.set(), True)[1])
    bridge2 = GatewayPeopleFactsBridge(session, sid, turn_id="turn-1", timeout_seconds=2.0)
    session["_people_facts_bridge"] = bridge2

    def _close_soon():
        emitted_event.wait(1.0)
        bridge2.close()

    t = threading.Thread(target=_close_soon, daemon=True)
    t.start()
    t0 = time.monotonic()
    assert bridge2.fetch() == ""
    elapsed = time.monotonic() - t0
    t.join(timeout=1.0)
    assert elapsed < 0.5

    # C. Controller error response {"ok": False, "error": "denied"} -> "".
    bridge3 = GatewayPeopleFactsBridge(session, sid, turn_id="turn-1", timeout_seconds=1.0)
    session["_people_facts_bridge"] = bridge3

    def _deny(_e, _s, payload):
        assert bridge3.respond(
            payload["request_id"], json.dumps({"ok": False, "error": "denied"}), turn_id="turn-1"
        ) is True
        return True

    monkeypatch.setattr(server, "_emit", _deny)
    assert bridge3.fetch() == ""

    # D. Turn already cancelled/ended emits nothing and returns "".
    session["_turn_cancel_requested"] = True
    monkeypatch.setattr(server, "_emit", lambda *_a: pytest.fail("cancelled turn emitted request"))
    assert bridge3.fetch() == ""


def test_prompt_submit_rejects_people_facts_from_non_stdio_transport(gateway_session, monkeypatch: pytest.MonkeyPatch):
    sid, session, _ = gateway_session
    session["running"] = False
    monkeypatch.setattr(server, "current_transport", lambda: object())
    resp = server.handle_request(
        {
            "jsonrpc": "2.0",
            "id": "sub-1",
            "method": "prompt.submit",
            "params": {"session_id": sid, "text": "hello", "people_facts": True},
        }
    )
    assert "error" in resp and resp["error"]["code"] == 4003
