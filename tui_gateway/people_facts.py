"""Controller-owned turn-bound people-facts bridge (Wave H1).

Follows the same trusted-stdio turn-bound request/response pattern as
``tui_gateway/managed_memory.py``. Only the trusted stdio controller can opt a
submitted turn into ``atum.people_facts.request`` / ``atum.people_facts.respond``;
responses are fenced by session, transport, active turn id, cancellation/abort
state, and single-use request id (late or duplicate answers are rejected).
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from typing import Any

from agent.people_facts import (
    PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS,
    PEOPLE_FACTS_MAX_BYTES,
)

_ALLOWED_ERROR_CODES = frozenset({"unavailable", "denied", "timeout", "stale"})


def admission(params: dict[str, Any], session: dict[str, Any], transport: Any, stdio: Any) -> bool:
    """Validate optional per-turn ``people_facts`` opt-in on ``prompt.submit``.

    Returns ``False`` when absent/False, ``True`` when requested on the trusted
    stdio controller transport, and raises ``ValueError`` otherwise.
    """
    value = params.get("people_facts")
    if value is None or value is False:
        return False
    if value is not True:
        raise ValueError("people_facts_binding_invalid")
    if transport is not stdio or session.get("transport") is not stdio:
        raise ValueError("people_facts_binding_invalid")
    return True


class GatewayPeopleFactsBridge:
    """Turn-bound ``atum.people_facts.request`` / ``atum.people_facts.respond`` bridge."""

    def __init__(
        self,
        session: dict[str, Any],
        sid: str,
        turn_id: str,
        *,
        timeout_seconds: float = PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self.session = session
        self.sid = sid
        self.turn_id = turn_id
        self.timeout_seconds = float(timeout_seconds)
        self.lock = threading.Lock()
        self.pending: dict[str, dict[str, Any]] = {}
        self.closed = False

    def live(self) -> bool:
        if self.closed:
            return False
        from tui_gateway import server

        with server._sessions_lock:
            if (
                server._sessions.get(self.sid) is not self.session
                or self.session.get("_closing")
                or self.session.get("_turn_cancel_requested")
            ):
                return False
        history_lock = self.session.get("history_lock")
        if history_lock is not None:
            with history_lock:
                active_turn_id = self.session.get("active_turn_id")
                running = self.session.get("running", True)
        else:
            active_turn_id = self.session.get("active_turn_id")
            running = self.session.get("running", True)
        if not running or active_turn_id != self.turn_id:
            return False
        agent = self.session.get("agent")
        if agent is not None and getattr(agent, "_interrupt_requested", False):
            return False
        return True

    def close(self) -> None:
        """Close the bridge unconditionally on turn end / abort, waking any waiter."""
        with self.lock:
            self.closed = True
            slots = list(self.pending.values())
            self.pending.clear()
        for slot in slots:
            slot["event"].set()

    def fetch(self, cancel_event: threading.Event | None = None) -> str:
        """Emit ``atum.people_facts.request`` and wait boundedly for the controller's answer.

        Returns ``""`` on any timeout, cancellation, abort, transport error, or refusal;
        never raises.
        """
        from tui_gateway import server

        if not self.live() or (cancel_event is not None and cancel_event.is_set()):
            return ""
        request_id = "people-facts-" + str(uuid.uuid4())
        event = threading.Event()
        deadline = time.monotonic() + self.timeout_seconds
        slot: dict[str, Any] = {
            "event": event,
            "turn_id": self.turn_id,
            "deadline": deadline,
            "result": None,
        }
        with self.lock:
            if self.closed:
                return ""
            self.pending[request_id] = slot
        try:
            payload = {"request_id": request_id, "turn_id": self.turn_id}
            try:
                emitted = server._emit("atum.people_facts.request", self.sid, payload)
            except Exception:
                return ""
            if emitted is False:
                return ""
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0.0:
                    return ""
                if event.wait(min(0.02, remaining)):
                    break
                if not self.live() or (cancel_event is not None and cancel_event.is_set()):
                    return ""
            if (
                time.monotonic() > deadline
                or not self.live()
                or (cancel_event is not None and cancel_event.is_set())
            ):
                return ""
            result = slot.get("result")
            if not isinstance(result, dict) or result.get("ok") is not True:
                return ""
            facts = result.get("facts")
            return facts if isinstance(facts, str) else ""
        finally:
            with self.lock:
                self.pending.pop(request_id, None)

    def respond(self, request_id: Any, raw: Any, *, turn_id: Any = None) -> bool:
        """Accept one controller response for an open request of this live turn."""
        if (
            self.closed
            or not self.live()
            or not isinstance(request_id, str)
            or not isinstance(raw, str)
            or len(raw.encode("utf-8")) > PEOPLE_FACTS_MAX_BYTES
        ):
            return False
        if not isinstance(turn_id, str) or not turn_id or turn_id != self.turn_id:
            return False
        try:
            value = json.loads(raw)
        except (ValueError, TypeError):
            return False
        if not isinstance(value, dict):
            return False
        valid = False
        if value.get("ok") is False:
            valid = set(value) == {"ok", "error"} and value.get("error") in _ALLOWED_ERROR_CODES
        elif value.get("ok") is True:
            if set(value) == {"ok"}:
                valid = True
            elif set(value) == {"ok", "facts"}:
                facts = value.get("facts")
                valid = facts is None or isinstance(facts, str)
        if not valid:
            return False
        with self.lock:
            if self.closed:
                return False
            slot = self.pending.get(request_id)
            if (
                slot is None
                or slot["turn_id"] != self.turn_id
                or slot["event"].is_set()
                or time.monotonic() > slot["deadline"]
            ):
                return False
            slot["result"] = value
            slot["event"].set()
        return True


__all__ = ["GatewayPeopleFactsBridge", "admission"]
