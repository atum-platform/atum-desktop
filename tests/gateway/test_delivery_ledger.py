"""Tests for the gateway delivery-obligation ledger (gateway/delivery_ledger.py).

State machine, dead-owner claiming, attempts cap, stale cutoff, retention,
id stability, and the startup redelivery sweep's contract:
- pending rows redeliver plainly (send never started, no dup risk)
- attempting/failed rows carry the recovered-reply marker (honest
  at-least-once; ambiguity is labeled, never silently resent)
- unexpired rows owned by a LIVE process are never claimed
- poison rows abandon at the attempts cap / stale cutoff
"""

import os
import threading
import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from gateway import delivery_ledger as dl, status
from gateway.run import GatewayRunner
from persistence.authority.coordination import OBLIGATION_RETENTION_SECONDS
from persistence_assembly import profile_scope
from tests.fixtures.storage_holder import raw_holder
from tests.gateway.fixtures.storage_handles import close_storage_handles, storage_handle


@pytest.fixture(autouse=True)
def _fresh_db(tmp_path, monkeypatch):
    """Isolated state.db per test (autouse HERMES_HOME isolation already
    redirects get_hermes_home; make the redirect explicit and per-test)."""
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setattr(dl, "_scope", lambda: profile_scope(home=home))
    yield


def _record(oid="ob-1", session_key="agent:main:slack:channel:C1", **kw):
    dl.record_obligation(
        obligation_id=oid,
        session_key=session_key,
        platform=kw.get("platform", "slack"),
        chat_id=kw.get("chat_id", "C1"),
        thread_id=kw.get("thread_id", "171.001"),
        content=kw.get("content", "the final answer"),
        adapter_profile=kw.get("adapter_profile"),
        **({"routing_metadata": kw["routing_metadata"]} if "routing_metadata" in kw else {}),
    )


def _holder():
    """The holder of the ledger's store, for rows the tests read or force by hand."""
    return raw_holder(storage_handle(dl._scope().profile_dir))


def _execute(sql, params=()):
    _holder()._execute_write(lambda conn: conn.execute(sql, params))


def _row(oid):
    with _holder()._read_ctx() as conn:
        r = conn.execute(
            """SELECT state, attempts, owner_pid, content, last_error
               FROM delivery_obligations WHERE obligation_id=?""",
            (oid,),
        ).fetchone()
    return None if r is None else {
        "state": r[0],
        "attempts": r[1],
        "owner_pid": r[2],
        "content": r[3],
        "last_error": r[4],
    }


def _blocking_probe():
    """Return a blocking ledger call and an event-loop progress witness."""
    ledger_started = threading.Event()
    event_loop_progressed = threading.Event()
    blocked_event_loop = []

    def _slow_ledger_call(*args, **kwargs):
        ledger_started.set()
        # Generous timeout: a genuinely blocked loop can never set the event
        # (the witness coroutine cannot run), so a longer wait only guards
        # against loaded-CI scheduling flake, not against missing the bug.
        if not event_loop_progressed.wait(timeout=5.0):
            blocked_event_loop.append(True)

    async def _event_loop_witness():
        import asyncio

        deadline = asyncio.get_running_loop().time() + 10
        while not ledger_started.is_set():
            if asyncio.get_running_loop().time() >= deadline:
                raise AssertionError("ledger call never started")
            await asyncio.sleep(0)
        event_loop_progressed.set()

    return _slow_ledger_call, _event_loop_witness, blocked_event_loop


def _orphan(oid):
    """Make the row look like it belongs to a dead process."""
    _execute(
        "UPDATE delivery_obligations SET owner_pid=999999999, "
        "owner_started_at=1 WHERE obligation_id=?",
        (oid,),
    )


class TestSchemaMigration:
    def test_adds_adapter_profile_to_existing_ledger(self):
        _execute(
            """CREATE TABLE delivery_obligations (
                obligation_id TEXT PRIMARY KEY,
                session_key TEXT NOT NULL,
                platform TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                thread_id TEXT,
                content TEXT NOT NULL,
                state TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL,
                owner_pid INTEGER,
                owner_started_at INTEGER,
                last_error TEXT
            )"""
        )
        dl.mark_attempting("ob-1")  # the ledger's first use of the store's writer migrates the table
        with _holder()._read_ctx() as conn:
            columns = {
                row[1] for row in conn.execute("PRAGMA table_info(delivery_obligations)")
            }

        assert "adapter_profile" in columns


class TestStateMachine:
    def test_record_starts_pending(self):
        _record()
        assert _row("ob-1")["state"] == "pending"


class TestObligationId:
    def test_stable_and_distinct(self):
        a = dl.compute_obligation_id("sk1", "msg1", "hello")
        assert a == dl.compute_obligation_id("sk1", "msg1", "hello")
        # Different thread (baked into session_key) → different id. This is
        # the cron-topic collision class from the earlier outbox attempt.
        assert a != dl.compute_obligation_id("sk1:threadB", "msg1", "hello")
        assert a != dl.compute_obligation_id("sk1", "msg2", "hello")
        assert a != dl.compute_obligation_id("sk1", "msg1", "other")
        assert len(a) == 24


class TestSweep:
    def test_live_owner_rows_never_claimed(self):
        _record()  # owner = this (live) process
        assert dl.sweep_recoverable() == []

    def test_dead_owner_pending_claimed_without_marker(self):
        _record()
        _orphan("ob-1")
        claimed = dl.sweep_recoverable()
        assert len(claimed) == 1
        assert claimed[0]["needs_marker"] is False
        assert claimed[0]["attempts"] == 1
        # Claim re-stamps ownership: a second sweep in the same (live)
        # process must not double-claim.
        assert dl.sweep_recoverable() == []


class TestRuntimeFailedSweep:
    """A live gateway may reclaim only its own transient reconnect failures."""

    def test_claims_current_process_send_path_degraded_row(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")

        claimed = dl.sweep_failed_for_runtime("telegram")

        assert len(claimed) == 1
        assert claimed[0]["needs_marker"] is True
        assert claimed[0]["attempts"] == 1
        assert _row("ob-1")["state"] == "attempting"

    def test_permanent_failure_is_not_claimed(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "Forbidden: bot was blocked by the user")

        assert dl.sweep_failed_for_runtime("telegram", now=time.time() + 10_000) == []
        assert _row("ob-1")["state"] == "failed"
        assert _row("ob-1")["attempts"] == 0

    def test_other_rejection_is_claimed_only_after_its_backoff(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "503 Service Unavailable")
        _execute("UPDATE delivery_obligations SET attempts=1, updated_at=1000.0 WHERE obligation_id='ob-1'")

        assert dl.sweep_failed_for_runtime("telegram", now=1000.0 + 60) == []
        assert dl.pending_retries(now=1000.0 + 60) == [
            {"platform": "telegram", "profile": "default", "not_before": 1000.0 + 120}]
        claimed = dl.sweep_failed_for_runtime("telegram", now=1000.0 + 121)
        assert [row["obligation_id"] for row in claimed] == ["ob-1"]
        assert claimed[0]["needs_marker"] is True
        assert _row("ob-1")["state"] == "attempting"

    def test_other_rejection_keeps_the_last_attempt_for_a_restart(self):
        """The in-process timer never spends the final budgeted attempt: an outage can outlast any
        backoff, and a row the timer abandoned would be lost for good (review on #91655)."""
        _record(platform="telegram")
        dl.mark_failed("ob-1", "503 Service Unavailable")
        _execute("UPDATE delivery_obligations SET attempts=?, updated_at=1000.0 WHERE obligation_id='ob-1'",
                 (dl.MAX_ATTEMPTS - 1,))

        assert dl.sweep_failed_for_runtime("telegram", now=1000.0 + 10_000) == []
        assert dl.pending_retries(now=1000.0 + 10_000) == []
        assert _row("ob-1")["state"] == "failed"
        assert _row("ob-1")["attempts"] == dl.MAX_ATTEMPTS - 1

    def test_reconnect_only_row_is_never_timer_driven(self):
        """A claim released because the adapter was gone comes back as `send_path_degraded` with a
        fresh stamp; only the reconnect sweep may re-claim it, or a timer would loop every tick."""
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")

        assert dl.pending_retries(now=time.time() + 10_000) == []
        assert [r["obligation_id"] for r in dl.sweep_failed_for_runtime("telegram")] == ["ob-1"]

    def test_claim_is_platform_scoped_and_not_reclaimed_while_attempting(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _record(
            oid="ob-2",
            session_key="agent:main:slack:channel:C2",
            platform="slack",
            chat_id="C2",
        )
        dl.mark_failed("ob-2", "send_path_degraded")

        claimed = dl.sweep_failed_for_runtime("telegram")

        assert [row["obligation_id"] for row in claimed] == ["ob-1"]
        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-2")["state"] == "failed"
        assert _row("ob-2")["attempts"] == 0

    def test_other_live_owner_is_not_claimed_or_abandoned(self, monkeypatch):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _execute(
            "UPDATE delivery_obligations SET owner_pid=?, "
            "owner_started_at=?, attempts=? WHERE obligation_id=?",
            (12345, 101, dl.MAX_ATTEMPTS, "ob-1"),
        )
        monkeypatch.setattr(dl, "_owner_stamp", lambda: (54321, 202))

        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-1")["state"] == "failed"
        assert _row("ob-1")["attempts"] == dl.MAX_ATTEMPTS

    def test_unowned_row_is_not_claimed(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _execute(
            "UPDATE delivery_obligations SET owner_pid=NULL, "
            "owner_started_at=NULL WHERE obligation_id=?",
            ("ob-1",),
        )

        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-1")["state"] == "failed"

    def test_missing_current_process_start_stamp_fails_closed(self, monkeypatch):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _execute(
            "UPDATE delivery_obligations SET owner_started_at=NULL "
            "WHERE obligation_id=?",
            ("ob-1",),
        )
        monkeypatch.setattr(dl, "_owner_stamp", lambda: (os.getpid(), None))

        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-1")["state"] == "failed"

    def test_same_pid_with_different_start_stamp_is_not_claimed(self, monkeypatch):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _execute(
            "UPDATE delivery_obligations SET owner_pid=?, owner_started_at=? "
            "WHERE obligation_id=?",
            (os.getpid(), 101, "ob-1"),
        )
        monkeypatch.setattr(dl, "_owner_stamp", lambda: (os.getpid(), 202))

        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-1")["state"] == "failed"

    def test_profile_scope_never_claims_another_bot_identity(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _record(
            oid="ob-2",
            session_key="agent:reviewer:telegram:dm:C2",
            platform="telegram",
            chat_id="C2",
            adapter_profile="reviewer",
        )
        dl.mark_failed("ob-2", "send_path_degraded")

        claimed = dl.sweep_failed_for_runtime("telegram", profile="reviewer")

        assert [row["obligation_id"] for row in claimed] == ["ob-2"]
        assert claimed[0]["profile"] == "reviewer"
        assert _row("ob-1")["state"] == "failed"

    def test_current_owner_row_at_attempt_cap_is_abandoned(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _execute(
            "UPDATE delivery_obligations SET attempts=? WHERE obligation_id=?",
            (dl.MAX_ATTEMPTS, "ob-1"),
        )

        assert dl.sweep_failed_for_runtime("telegram") == []
        assert _row("ob-1")["state"] == "abandoned"

    def test_delivered_row_is_never_reclaimed_by_reconnect_sweep(self):
        """Idempotency: once delivered, a reconnect sweep must not re-send.

        Strongest form: the row previously failed with the allowlisted
        transient error and is force-restamped with that ``last_error`` even
        after delivery, so the ONLY guard standing between the sweep and a
        duplicate send is the ``state='delivered'`` filter itself.
        """
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")

        # First reconnect legitimately claims and (successfully) redelivers.
        assert len(dl.sweep_failed_for_runtime("telegram")) == 1
        dl.mark_delivered("ob-1")
        # Simulate a mark_delivered that leaves the retryable error string
        # behind: even then, a delivered row must never be reclaimed.
        _execute(
            "UPDATE delivery_obligations SET last_error=? "
            "WHERE obligation_id=?",
            ("send_path_degraded", "ob-1"),
        )

        assert dl.sweep_failed_for_runtime("telegram") == []
        row = _row("ob-1")
        assert row is not None
        assert row["state"] == "delivered"
        assert row["attempts"] == 1

    def test_current_owner_stale_row_is_abandoned(self):
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        now = time.time()
        _execute(
            "UPDATE delivery_obligations SET created_at=? WHERE obligation_id=?",
            (now - dl.STALE_AFTER_SECONDS - 1, "ob-1"),
        )

        assert dl.sweep_failed_for_runtime("telegram", now=now) == []
        assert _row("ob-1")["state"] == "abandoned"


class TestPrune:
    def test_old_delivered_rows_pruned(self):
        _record()
        dl.mark_delivered("ob-1")
        _execute(
            "UPDATE delivery_obligations SET updated_at=? WHERE obligation_id=?",
            (time.time() - OBLIGATION_RETENTION_SECONDS - 60, "ob-1"),
        )
        # Prune has no wrapper of its own: it runs inside the next record's write.
        _record(oid="ob-2", session_key="agent:main:slack:channel:C2")
        assert _row("ob-1") is None




class TestGatewayRedeliverySweep:
    """Drive the real GatewayRunner._redeliver_pending_obligations."""

    @staticmethod
    def _runner(adapter=None):
        from gateway.config import Platform
        runner = object.__new__(GatewayRunner)
        runner.adapters = {Platform.SLACK: adapter} if adapter else {}
        runner._profile_adapters = {}
        runner._active_profile_name = lambda: "default"
        _store = MagicMock()
        _store.clear_resume_pending = AsyncMock()
        _store._store = None
        runner.session_store = None
        runner._async_session_store = _store
        return runner

    @staticmethod
    def _adapter(success=True):
        adapter = MagicMock()
        adapter.send = AsyncMock(
            return_value=MagicMock(success=success, error="" if success else "nope")
        )
        return adapter

    @pytest.mark.asyncio
    @pytest.mark.parametrize("routed", [None, "satellite", "default"])
    async def test_reconnected_cron_chunks_are_past_reports(self, monkeypatch, tmp_path, routed):
        from types import SimpleNamespace
        from gateway.inbound_reply_context import reply_pointer

        # A standalone gateway may have a named launch home even for its primary adapter.
        monkeypatch.setattr("hermes_cli.profiles.get_profile_dir", lambda _: tmp_path / "other")
        report = "Cronjob Response: nightly\n(job_id: j1)\nReport text"
        _record(session_key="cron:slack:C1", content=report,
                routing_metadata={"profile": routed} if routed else {})
        dl.mark_failed("ob-1", "send_path_degraded")
        adapter = self._adapter()
        adapter.send.return_value = SimpleNamespace(
            success=True, message_id="first", continuation_message_ids=["second"])
        claimed = dl.sweep_failed_for_runtime("slack")
        assert await self._runner(adapter)._redeliver_claimed_obligations(claimed) == 1
        sent = adapter.send.call_args.kwargs["content"]
        assert sent == dl.RECONNECTED_MARKER + report
        for mid, text in [("first", sent), ("second", "Report text")]:
            pointer = reply_pointer(text, replied_to=("slack", "C1", mid))
            if routed:
                assert "a past report" not in pointer
                from gateway.run import _profile_runtime_scope
                with _profile_runtime_scope(tmp_path / "other", hydrate_secrets=False):
                    pointer = reply_pointer(text, replied_to=("slack", "C1", mid))
            assert "a past report" in pointer

    @pytest.mark.asyncio
    async def test_pending_redelivers_plain_and_clears_resume(self):
        _record()  # pending
        _orphan("ob-1")
        adapter = self._adapter()
        runner = self._runner(adapter)

        n = await runner._redeliver_pending_obligations()

        assert n == 1
        sent = adapter.send.call_args.kwargs
        assert sent["content"] == "the final answer"  # no marker
        assert sent["metadata"] == {"thread_id": "171.001"}
        assert _row("ob-1")["state"] == "delivered"
        runner._async_session_store.clear_resume_pending.assert_awaited_once_with(
            "agent:main:slack:channel:C1"
        )

    @pytest.mark.asyncio
    async def test_startup_redelivery_uses_persisted_transport_owner(self):
        from gateway.config import Platform

        _record(
            session_key="agent:routed-profile:slack:channel:C1",
            adapter_profile="credential-owner",
        )
        _orphan("ob-1")
        default_adapter = self._adapter()
        owner_adapter = self._adapter()
        runner = self._runner(default_adapter)
        runner._profile_adapters = {
            "credential-owner": {Platform.SLACK: owner_adapter}
        }

        n = await runner._redeliver_pending_obligations()

        assert n == 1
        default_adapter.send.assert_not_awaited()
        owner_adapter.send.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_startup_does_not_claim_disconnected_transport_owner(self):
        _record(
            session_key="agent:routed-profile:slack:channel:C1",
            adapter_profile="credential-owner",
        )
        _orphan("ob-1")
        default_adapter = self._adapter()
        runner = self._runner(default_adapter)

        n = await runner._redeliver_pending_obligations()

        assert n == 0
        default_adapter.send.assert_not_awaited()
        assert _row("ob-1")["state"] == "pending"
        assert _row("ob-1")["attempts"] == 0

    @pytest.mark.asyncio
    async def test_attempting_redelivers_with_marker(self):
        _record()
        dl.mark_attempting("ob-1")
        _orphan("ob-1")
        adapter = self._adapter()
        runner = self._runner(adapter)

        await runner._redeliver_pending_obligations()

        sent = adapter.send.call_args.kwargs
        assert sent["content"].startswith(dl.RECOVERED_MARKER)
        assert sent["content"].endswith("the final answer")

    @pytest.mark.parametrize("earlier_boot", ["killed_inside_send", "older_build_left_pending"])
    @pytest.mark.asyncio
    async def test_redelivery_after_an_earlier_boot_claim_is_marked(self, earlier_boot):
        """Once a boot has claimed a row it may have sent it: every later copy carries the marker."""
        import asyncio

        _record()
        _orphan("ob-1")
        if earlier_boot == "killed_inside_send":
            # The platform accepts the plain resend, then the boot dies before mark_delivered.
            first = MagicMock()
            first.send = AsyncMock(side_effect=asyncio.CancelledError)
            with pytest.raises(asyncio.CancelledError):
                await self._runner(first)._redeliver_pending_obligations()
            assert first.send.call_args.kwargs["content"] == "the final answer"
        else:
            _execute("UPDATE delivery_obligations SET attempts=1 WHERE obligation_id='ob-1'")
        _orphan("ob-1")
        second = self._adapter()

        await self._runner(second)._redeliver_pending_obligations()

        sent = second.send.call_args.kwargs["content"]
        assert sent == dl.RECOVERED_MARKER + "the final answer"
        assert _row("ob-1")["state"] == "delivered"

    def test_boot_claimed_row_is_not_reclaimed_by_runtime_sweep_mid_send(self):
        """A boot claim is exclusive while its send is in flight: the reconnect sweep must not resend it."""
        _record(platform="telegram")
        dl.mark_failed("ob-1", "send_path_degraded")
        _orphan("ob-1")

        assert [r["obligation_id"] for r in dl.sweep_recoverable()] == ["ob-1"]

        assert dl.sweep_failed_for_runtime("telegram") == []

    @pytest.mark.parametrize("claimed_state", ["pending", "failed"])
    @pytest.mark.asyncio
    async def test_boot_claim_whose_adapter_vanishes_is_left_for_the_reconnect_sweep(self, claimed_state):
        """A boot claim never sent (platform went away before dispatch) must not strand in 'attempting'."""
        _record()
        if claimed_state == "failed":
            dl.mark_failed("ob-1", "send_path_degraded")
        _orphan("ob-1")
        runner = self._runner(self._adapter())
        claimed = await runner._claim_pending_obligations()
        assert [r["obligation_id"] for r in claimed] == ["ob-1"]
        runner.adapters = {}  # platform went fatal during the restart notification / flood sleep

        await runner._redeliver_claimed_obligations(claimed)

        assert _row("ob-1")["state"] == "failed" and _row("ob-1")["attempts"] == 0
        assert [r["obligation_id"] for r in dl.sweep_failed_for_runtime("slack")] == ["ob-1"]

    @pytest.mark.asyncio
    async def test_boot_replays_relay_reply_with_saved_destination(self, monkeypatch):
        from types import SimpleNamespace

        from gateway.config import GatewayConfig, Platform, PlatformConfig
        from gateway.relay.adapter import RelayAdapter
        from gateway.session import SessionSource
        from tests.gateway.relay.stub_connector import StubConnector
        from tests.gateway.relay.test_relay_adapter import make_desc

        _record(routing_metadata={"scope_id": "workspace", "user_id": "sender"})
        dl.mark_failed("ob-1", "send_path_degraded")
        _orphan("ob-1")
        _record("secondary", adapter_profile="reviewer")
        _orphan("secondary")
        descriptor = make_desc(platform="discord")
        transport = StubConnector(descriptor)
        transport._identities.append(("slack", "slack-bot"))
        relay = RelayAdapter(PlatformConfig(), descriptor)
        monkeypatch.setattr(relay, "_transport", transport)
        runner = self._runner()
        runner.adapters = {Platform.RELAY: relay}
        origin = SessionSource(
            platform=Platform.SLACK, chat_id="C1", thread_id="171.001",
            scope_id="workspace", user_id="sender",
        )
        runner._async_session_store.lookup_by_session_key = AsyncMock(
            return_value=SimpleNamespace(origin=origin),
        )

        assert await runner._redeliver_pending_obligations() == 1
        assert _row("ob-1")["state"] == "delivered"
        assert _row("secondary")["attempts"] == 0
        assert transport.sent_platforms == ["slack"]
        metadata = transport.sent[0]["metadata"]
        assert metadata["thread_id"] == "171.001"
        assert metadata["scope_id"] == "workspace"
        assert metadata["user_id"] == "sender"

        runner.config = GatewayConfig(platforms={Platform.SLACK: PlatformConfig(enabled=True)})
        _record("offline-native")
        _orphan("offline-native")
        assert await runner._redeliver_pending_obligations() == 0
        assert _row("offline-native")["attempts"] == 0

    @pytest.mark.asyncio
    async def test_reconnect_replays_definite_relay_failure(self, monkeypatch):
        import asyncio
        import json

        from gateway.config import Platform, PlatformConfig
        from gateway.relay.adapter import RelayAdapter
        from gateway.relay.obligation_replay import wire_relay_obligation_replay
        from gateway.relay.ws_transport import WebSocketRelayTransport
        from tests.gateway.relay.test_relay_adapter import make_desc
        from tests.gateway.relay.test_relay_going_idle import _IdleAwareServer
        from tests.waiting import async_wait_until

        connector = _IdleAwareServer()
        original_on_frame = connector._on_frame
        outbound = []

        async def on_frame(ws, frame):
            if frame["type"] == "hello":
                await ws.send(json.dumps({
                    "type": "descriptor", "descriptor": json.loads(descriptor.to_json()),
                }) + "\n")
            elif frame["type"] == "outbound":
                outbound.append(frame)
                metadata = frame["action"].get("metadata", {})
                routed = metadata.get("scope_id") == "workspace" and metadata.get("user_id") == "sender"
                await ws.send(json.dumps({
                    "type": "outbound_result", "requestId": frame["requestId"],
                    "result": {"success": routed, **({} if routed else {
                        "error": "target not routed to an onboarded tenant",
                    })},
                }) + "\n")
            else:
                await original_on_frame(ws, frame)

        descriptor = make_desc(platform="slack")
        monkeypatch.setattr(connector, "_on_frame", on_frame)
        await connector.start()
        transport = WebSocketRelayTransport(connector.url, "slack", "bot", reconnect=True)
        transport._dormant_redial_s = 0
        relay = RelayAdapter(PlatformConfig(), descriptor, transport)
        runner = self._runner()
        runner._running = True
        runner._background_tasks = set()
        runner._async_session_store.lookup_by_session_key = AsyncMock(return_value=None)
        wire_relay_obligation_replay(runner, relay)
        try:
            await transport.connect()
            await transport.handshake()
            runner.adapters = {Platform.RELAY: relay}
            transport.hold_redial()
            assert await transport.go_dormant()
            await async_wait_until(lambda: transport._ws is None, timeout=5, what="dormant socket")
            _record(routing_metadata={"scope_id": "workspace", "user_id": "sender"})
            dl.mark_failed("ob-1", "send_path_degraded")
            assert await runner._redeliver_failed_obligations_for_platform(Platform.SLACK) == 0
            assert not outbound and _row("ob-1")["attempts"] == 0
            assert _row("ob-1")["last_error"] == "relay transport not connected"

            transport.release_redial()
            await async_wait_until(
                lambda: _row("ob-1")["state"] == "delivered", timeout=5, what="relay replay",
            )
            assert _row("ob-1")["attempts"] == 1
            assert len(outbound) == 1
            assert outbound[0]["platform"] == "slack"
            assert outbound[0]["action"]["content"] == dl.RECONNECTED_MARKER + "the final answer"
        finally:
            runner._running = False
            await transport.disconnect()
            pending = list(runner._background_tasks)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            await connector.stop()

    @pytest.mark.asyncio
    async def test_runtime_failed_redelivery_clears_resume_before_send(self):
        from gateway.config import Platform

        _record(platform="slack")
        dl.mark_failed("ob-1", "send_path_degraded")
        adapter = self._adapter()
        runner = self._runner(adapter)

        n = await runner._redeliver_failed_obligations_for_platform(Platform.SLACK)

        assert n == 1
        runner._async_session_store.clear_resume_pending.assert_awaited_once_with(
            "agent:main:slack:channel:C1"
        )
        assert adapter.send.await_count == 1
        assert adapter.send.call_args.kwargs["content"].startswith(
            dl.RECONNECTED_MARKER
        )
        assert _row("ob-1")["state"] == "delivered"

    @pytest.mark.asyncio
    async def test_runtime_profile_redelivery_uses_matching_bot_adapter(self):
        from gateway.config import Platform

        _record(
            session_key="agent:reviewer:slack:channel:C1",
            platform="slack",
            adapter_profile="reviewer",
        )
        dl.mark_failed("ob-1", "send_path_degraded")
        default_adapter = self._adapter()
        reviewer_adapter = self._adapter()
        runner = self._runner(default_adapter)
        runner._profile_adapters = {
            "reviewer": {Platform.SLACK: reviewer_adapter}
        }

        n = await runner._redeliver_failed_obligations_for_platform(
            Platform.SLACK, profile="reviewer"
        )

        assert n == 1
        default_adapter.send.assert_not_awaited()
        reviewer_adapter.send.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_runtime_missing_adapter_releases_unsent_claim(self):
        from gateway.config import Platform

        _record(platform="slack")
        dl.mark_failed("ob-1", "send_path_degraded")
        runner = self._runner()

        n = await runner._redeliver_failed_obligations_for_platform(Platform.SLACK)

        assert n == 0
        assert _row("ob-1")["state"] == "failed"
        assert _row("ob-1")["attempts"] == 0
        assert _row("ob-1")["last_error"] == "send_path_degraded"

    @pytest.mark.asyncio
    async def test_runtime_clear_failure_does_not_send_or_lose_retry(self):
        from gateway.config import Platform

        _record(platform="slack")
        dl.mark_failed("ob-1", "send_path_degraded")
        adapter = self._adapter()
        runner = self._runner(adapter)
        runner._async_session_store.clear_resume_pending.side_effect = RuntimeError(
            "session store unavailable"
        )

        n = await runner._redeliver_failed_obligations_for_platform(Platform.SLACK)

        assert n == 0
        adapter.send.assert_not_awaited()
        assert _row("ob-1")["state"] == "failed"
        assert _row("ob-1")["attempts"] == 0
        assert _row("ob-1")["last_error"] == "send_path_degraded"

    @pytest.mark.parametrize(
        ("send_success", "ledger_method"),
        [(True, "mark_delivered"), (False, "mark_failed")],
    )
    @pytest.mark.asyncio
    async def test_slow_state_update_does_not_block_event_loop(
        self, send_success, ledger_method
    ):
        import asyncio

        _record()
        _orphan("ob-1")
        runner = self._runner(self._adapter(success=send_success))
        slow_update, event_loop_witness, blocked_event_loop = _blocking_probe()

        with patch.object(dl, ledger_method, side_effect=slow_update):
            await asyncio.gather(
                runner._redeliver_pending_obligations(), event_loop_witness()
            )

        assert blocked_event_loop == []

    @pytest.mark.asyncio
    async def test_clear_resume_pending_before_send_so_a_hang_cannot_also_resume(
        self,
    ):
        """A hung redelivery send must still clear resume_pending.

        Otherwise a timed-out startup-restore gate would schedule resume and
        replay a turn whose answer is already in the ledger (#91969).
        """
        import asyncio

        _record()
        _orphan("ob-1")
        hang = asyncio.Event()

        async def hanging_send(**_kwargs):
            await hang.wait()
            return MagicMock(success=True, error="")

        adapter = MagicMock()
        adapter.send = hanging_send
        runner = self._runner(adapter)
        task = asyncio.create_task(runner._redeliver_pending_obligations())

        deadline = asyncio.get_running_loop().time() + 2
        while runner._async_session_store.clear_resume_pending.await_count == 0:
            if asyncio.get_running_loop().time() >= deadline:
                raise AssertionError("resume_pending was not cleared before send")
            await asyncio.sleep(0)

        runner._async_session_store.clear_resume_pending.assert_awaited_once_with(
            "agent:main:slack:channel:C1"
        )
        assert not task.done()

        hang.set()
        assert await task == 1


class TestAttemptsOnlySpentOnRealSends:
    """``attempts`` is the redelivery budget — it must buy a send.

    ``self.adapters`` only holds a platform after its ``connect()`` succeeded,
    and the sweep claimed every dead-owner row regardless. A platform that
    failed to connect this boot therefore burned one attempt per boot while
    the caller's ``adapter is None`` branch skipped it without sending — so
    after MAX_ATTEMPTS boots the row abandoned having never been sent once,
    losing exactly the response the ledger exists to guarantee. That failure
    correlates with the crash that created the obligation: the network
    trouble that killed the send tends to still be there on the next boot.
    """

    def test_absent_platform_does_not_burn_attempts(self):
        _record(platform="telegram")
        dl.mark_attempting("ob-1")

        for _ in range(dl.MAX_ATTEMPTS + 2):
            _orphan("ob-1")
            assert dl.sweep_recoverable(deliverable_platforms={"discord"}) == []

        with _holder()._read_ctx() as conn:
            state, attempts = conn.execute(
                "SELECT state, attempts FROM delivery_obligations "
                "WHERE obligation_id=?", ("ob-1",),
            ).fetchone()
        assert attempts == 0, "an unsendable boot must not spend the budget"
        assert state == "attempting"

    def test_row_still_delivers_once_its_platform_returns(self):
        _record(platform="telegram")
        for _ in range(dl.MAX_ATTEMPTS + 2):
            _orphan("ob-1")
            dl.sweep_recoverable(deliverable_platforms={"discord"})

        _orphan("ob-1")
        claimed = dl.sweep_recoverable(deliverable_platforms={"telegram"})
        assert len(claimed) == 1
        assert claimed[0]["attempts"] == 1


class TestUnconnectedPlatformKeepsItsBudget:
    """End-to-end through the real runner: boots where the platform failed to
    connect must not consume the row's redelivery budget."""

    @staticmethod
    def _runner_without_slack():
        from gateway.run import GatewayRunner

        runner = object.__new__(GatewayRunner)
        runner.adapters = {}  # slack failed to connect this boot
        _store = MagicMock()
        _store.clear_resume_pending = AsyncMock()
        _store._store = None
        runner.session_store = None
        runner._async_session_store = _store
        return runner

    @pytest.mark.asyncio
    async def test_row_survives_boots_where_its_platform_is_down(self):
        _record(platform="slack")
        dl.mark_attempting("ob-1")

        for _ in range(dl.MAX_ATTEMPTS + 1):
            _orphan("ob-1")
            runner = self._runner_without_slack()
            assert await runner._redeliver_pending_obligations() == 0

        assert _row("ob-1")["state"] != "abandoned", (
            "the obligation was abandoned without a single send being attempted"
        )
        assert _row("ob-1")["attempts"] == 0



class TestOwnerAlivePidProbe:
    """_owner_alive's no-start-time fallback must route through
    gateway.status._pid_exists, never a raw ``os.kill(pid, 0)`` probe.

    On Windows ``os.kill(pid, 0)`` is NOT a no-op: CPython maps sig=0 to
    ``GenerateConsoleCtrlEvent(0, pid)`` (bpo-14484), so probing a LIVE pid
    whose start time psutil could not read would Ctrl+C its console group.
    Pattern per the windows-native-support reference: patch
    ``gateway.status._pid_exists``, not ``os.kill``.
    """

    def _no_start_time(self, monkeypatch):
        from gateway import status

        monkeypatch.setattr(status, "get_process_start_time", lambda pid: None)

    def test_alive_when_pid_exists(self, monkeypatch):
        from gateway import status

        self._no_start_time(monkeypatch)
        monkeypatch.setattr(status, "_pid_exists", lambda pid: True)
        assert dl._owner_alive(12345, 999, status.get_process_epoch()) is True

    def test_dead_when_pid_gone(self, monkeypatch):
        from gateway import status

        self._no_start_time(monkeypatch)
        monkeypatch.setattr(status, "_pid_exists", lambda pid: False)
        assert dl._owner_alive(12345, 999, status.get_process_epoch()) is False

    def test_raw_os_kill_probe_never_used(self, monkeypatch):
        """Regression guard: the probe must not touch os.kill when
        gateway.status._pid_exists is importable (i.e. always in-tree)."""
        from gateway import status

        self._no_start_time(monkeypatch)
        calls = []
        monkeypatch.setattr(status, "_pid_exists", lambda pid: calls.append(pid) or True)
        monkeypatch.setattr(
            dl.os, "kill", lambda *a, **k: (_ for _ in ()).throw(AssertionError("raw os.kill probe used"))
        )
        assert dl._owner_alive(4242, 999, status.get_process_epoch()) is True
        assert calls == [4242]

    def test_probe_exception_means_dead(self, monkeypatch):
        from gateway import status

        self._no_start_time(monkeypatch)

        def boom(pid):
            raise RuntimeError("probe blew up")

        monkeypatch.setattr(status, "_pid_exists", boom)
        assert dl._owner_alive(12345, 999, status.get_process_epoch()) is False

    def test_fallback_uses_pid_exists_stdlib_when_status_unavailable(self, monkeypatch):
        import builtins
        import sys
        from hermes_cli import _subprocess_compat as compat

        real_import = builtins.__import__

        def fail_gateway_status(name, globals=None, locals=None, fromlist=(), level=0):
            if name == "gateway.status":
                raise ImportError("gateway.status unavailable")
            return real_import(name, globals, locals, fromlist, level)

        seen: list[int] = []
        self._no_start_time(monkeypatch)
        monkeypatch.setattr(builtins, "__import__", fail_gateway_status)
        monkeypatch.delitem(sys.modules, "gateway.status", raising=False)
        monkeypatch.setattr(compat, "pid_exists_stdlib", lambda pid: (seen.append(pid), pid == 5151)[1])

        assert dl._owner_alive(5151, None) is True
        assert dl._owner_alive(6161, None) is False
        assert seen == [5151, 6161]


class TestSessionAuthorityDrainWalHaltResilience:
    """REQ-LUNA-WAL-01 Slice B: _drain must never strand waiters on fatal storage halts."""

    @staticmethod
    def _make_authority(tmp_path):
        from types import SimpleNamespace
        from gateway.session_authority import LiveSession, SessionAuthority
        from gateway.session_contract import SessionRef
        from persistence.conversation.sessions import NewSession
        from persistence.sqlite.authority._admission_store import admit_session_input
        from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
        from persistence_assembly import open_persistence, profile_scope

        tmp_path.mkdir(parents=True, exist_ok=True)
        store = open_persistence(profile_scope(home=tmp_path), eager=True)
        db = store._bound_store().holder()
        store.sessions.create(NewSession(session_id="sess-1", source="matrix"))
        epoch = begin_runtime_epoch(db, instance_id="test-wal-halt")
        runner = SimpleNamespace(_draining=False)
        authority = SessionAuthority(
            runner, profile_id="default", instance_id="test-wal-halt", persistence=store, epoch=epoch
        )
        ref = SessionRef("default", "sess-1")
        live = LiveSession(source=SimpleNamespace(platform=None), route="matrix:room-1")
        authority.sessions[ref.session_id] = live
        row, _ = admit_session_input(
            db,
            epoch=epoch,
            principal_id="messaging:owner",
            session_id=ref.session_id,
            request_id="req-1",
            payload={"text": "hello"},
        )
        authority._receipt(row)
        return authority, ref, live, row, db

    @pytest.mark.asyncio
    async def test_drain_fails_waiter_when_settlement_recovery_hits_deleted_wal(
        self, tmp_path, monkeypatch
    ):
        import asyncio
        from gateway import session_authority as sa, session_settlement_recovery as ssr
        from hermes_state import DeletedWalGenerationError

        authority, ref, _live, row, db = self._make_authority(tmp_path)
        try:
            aid = row["admission_id"]
            waiter = asyncio.get_running_loop().create_future()
            authority.waiters[aid] = waiter
            authority.native_waiters.add(aid)
            authority.pending_deliveries[aid] = {"text": "pending"}
            claimed = dict(row, status="started", generation=1)

            async def fake_claim(_ref, _live):
                return claimed, claimed

            async def fake_exec(_ref, _live, _row, **_kw):
                return "reply text", "completed"

            async def fail_settle(*_a, **_kw):
                raise DeletedWalGenerationError("deleted state.db-wal or state.db-shm")

            async def fail_recover(*_a, **_kw):
                raise DeletedWalGenerationError("deleted state.db-wal or state.db-shm")

            def fail_list(*_a, **_kw):
                raise DeletedWalGenerationError("deleted state.db-wal or state.db-shm")

            monkeypatch.setattr(authority, "_claim_with_retry", fake_claim)
            monkeypatch.setattr(authority, "_execute_claimed", fake_exec)
            monkeypatch.setattr(ssr, "settle_with_retry", fail_settle)
            monkeypatch.setattr(ssr, "recover_failed_settlement", fail_recover)
            monkeypatch.setattr(authority.persistence.admissions, "list", fail_list)

            await asyncio.wait_for(authority._drain(ref), timeout=2.0)

            assert waiter.done()
            with pytest.raises(DeletedWalGenerationError):
                waiter.result()
            assert aid not in authority.waiters
            assert aid not in authority.native_waiters
            assert aid not in authority.pending_deliveries
        finally:
            db.close()

    @pytest.mark.asyncio
    async def test_drain_preserves_runtime_store_error_and_unknown_status_paths(
        self, tmp_path, monkeypatch
    ):
        import asyncio
        from gateway import session_ingress as si, session_settlement_recovery as ssr
        from persistence.core.errors import AuthorityRefusal as RuntimeStoreError

        # 1) RuntimeStoreError during recover_failed_settlement -> unknown_execution
        authority, ref, _live, row, db = self._make_authority(tmp_path / "case1")
        try:
            aid = row["admission_id"]
            waiter = asyncio.get_running_loop().create_future()
            authority.waiters[aid] = waiter
            authority.native_waiters.add(aid)
            claimed = dict(row, status="started", generation=1)

            monkeypatch.setattr(authority, "_claim_with_retry", AsyncMock(return_value=(claimed, claimed)))
            monkeypatch.setattr(authority, "_execute_claimed", AsyncMock(return_value=("reply", "completed")))
            monkeypatch.setattr(ssr, "settle_with_retry", AsyncMock(side_effect=RuntimeError("boom")))
            monkeypatch.setattr(
                ssr, "recover_failed_settlement", AsyncMock(side_effect=RuntimeStoreError("stale_generation"))
            )

            await asyncio.wait_for(authority._drain(ref), timeout=2.0)

            assert waiter.done()
            with pytest.raises(RuntimeStoreError) as exc_info:
                waiter.result()
            assert exc_info.value.reason == "unknown_execution"
            assert aid not in authority.waiters
            assert aid not in authority.native_waiters
        finally:
            db.close()

        # 2) status == 'unknown' after recovery -> retain_unsettled_delivery + _pause('unknown_execution')
        authority2, ref2, _live2, row2, db2 = self._make_authority(tmp_path / "case2")
        try:
            aid2 = row2["admission_id"]
            waiter2 = asyncio.get_running_loop().create_future()
            authority2.waiters[aid2] = waiter2
            authority2.native_waiters.add(aid2)
            claimed2 = dict(row2, status="started", generation=1)
            retained = []

            monkeypatch.setattr(authority2, "_claim_with_retry", AsyncMock(return_value=(claimed2, claimed2)))
            monkeypatch.setattr(authority2, "_execute_claimed", AsyncMock(return_value=("reply", "completed")))
            monkeypatch.setattr(ssr, "settle_with_retry", AsyncMock(side_effect=RuntimeError("boom")))
            monkeypatch.setattr(ssr, "recover_failed_settlement", AsyncMock(return_value="unknown"))
            from persistence.sqlite.authority.admissions import _record
            monkeypatch.setattr(
                authority2.persistence.admissions, "get", lambda *_a, **_kw: _record({**claimed2, "status": "unknown"})
            )
            monkeypatch.setattr(si, "retain_unsettled_delivery", lambda _auth, a: retained.append(a))
            monkeypatch.setattr(authority2, "_publish_pending", lambda _ref: None)

            await asyncio.wait_for(authority2._drain(ref2), timeout=2.0)

            assert retained == [aid2]
            assert waiter2.done()
            with pytest.raises(RuntimeStoreError) as exc_info2:
                waiter2.result()
            assert exc_info2.value.reason == "unknown_execution"
        finally:
            db2.close()

    @pytest.mark.asyncio
    async def test_drain_outer_safety_net_fails_waiters_on_claim_wal_halt_and_preserves_cancel(
        self, tmp_path, monkeypatch
    ):
        import asyncio
        from gateway import session_authority as sa
        from hermes_state import DeletedWalGenerationError

        authority, ref, _live, row, db = self._make_authority(tmp_path / "outer")
        try:
            aid = row["admission_id"]
            waiter = asyncio.get_running_loop().create_future()
            authority.waiters[aid] = waiter
            authority.native_waiters.add(aid)

            monkeypatch.setattr(
                authority,
                "_claim_with_retry",
                AsyncMock(side_effect=DeletedWalGenerationError("deleted state.db-wal or state.db-shm")),
            )
            monkeypatch.setattr(
                authority.persistence.admissions,
                "list",
                lambda *_a, **_kw: (_ for _ in ()).throw(DeletedWalGenerationError("wal gone")),
            )

            with pytest.raises(DeletedWalGenerationError):
                await asyncio.wait_for(authority._drain(ref), timeout=2.0)

            assert waiter.done()
            with pytest.raises(DeletedWalGenerationError):
                waiter.result()
            assert aid not in authority.waiters
            assert aid not in authority.native_waiters
        finally:
            db.close()

        # asyncio.CancelledError must propagate without failing waiters as an unexpected exception.
        authority2, ref2, _live2, row2, db2 = self._make_authority(tmp_path / "cancel")
        try:
            aid2 = row2["admission_id"]
            waiter2 = asyncio.get_running_loop().create_future()
            authority2.waiters[aid2] = waiter2
            monkeypatch.setattr(authority2, "_claim_with_retry", AsyncMock(side_effect=asyncio.CancelledError()))

            with pytest.raises(asyncio.CancelledError):
                await authority2._drain(ref2)
            assert not waiter2.done()
        finally:
            db2.close()

    @pytest.mark.asyncio
    async def test_drain_fails_steered_waiter_when_reads_still_work_and_wal_halted(
        self, tmp_path, monkeypatch
    ):
        """P1-1: terminal/steering rows are excluded by list_session_admissions(); when reads still
        work while writes hit DeletedWalGenerationError, both active and steered waiters must fail
        promptly, steer_transfers must clear, and unrelated sessions must stay untouched."""
        import asyncio
        from types import SimpleNamespace
        from gateway.session_authority import LiveSession
        from hermes_state import DeletedWalGenerationError
        from persistence.core.errors import DeletedWalGeneration
        from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input, steer_session_input

        authority, ref1, _live1, _row1, db = self._make_authority(tmp_path / "p1_1")
        try:
            # Second live session that must remain completely untouched.
            from persistence.conversation.sessions import NewSession
            authority.persistence.sessions.create(NewSession(session_id="sess-2", source="matrix"))
            authority.sessions["sess-2"] = LiveSession(
                source=SimpleNamespace(platform=None), route="matrix:room-2"
            )
            other_row, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-2",
                request_id="req-other",
                payload={"text": "other session"},
            )
            authority._receipt(other_row)
            other_waiter = asyncio.get_running_loop().create_future()
            authority.waiters[other_row["admission_id"]] = other_waiter

            # Real SQLite claim on sess-1 + real terminal/steering transfer on sess-1.
            claimed = claim_session_input(db, epoch=authority.epoch, session_id="sess-1")
            steer_row, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-1",
                request_id="req-steer",
                payload={"text": "follow-up steer"},
            )
            steered, fresh = steer_session_input(
                db, epoch=authority.epoch, admission_id=steer_row["admission_id"], generation=claimed["generation"]
            )
            assert fresh and steered["status"] == "terminal" and steered["outcome"] == "steering"

            active_aid = claimed["admission_id"]
            steer_aid = steer_row["admission_id"]
            active_waiter = asyncio.get_running_loop().create_future()
            steer_waiter = asyncio.get_running_loop().create_future()
            authority.waiters[active_aid] = active_waiter
            authority.native_waiters.add(active_aid)
            authority.waiters[steer_aid] = steer_waiter
            authority.steer_transfers["sess-1"] = (claimed["generation"], {steer_aid: True})

            # Latch the real WAL-generation-lost sticky fault on SessionDB: writes raise
            # DeletedWalGenerationError while read_ctx (list_session_admissions in _pause) still works.
            db._db_wal_generation_lost = True
            monkeypatch.setattr(authority, "_claim_with_retry", AsyncMock(return_value=(claimed, claimed)))
            monkeypatch.setattr(authority, "_execute_claimed", AsyncMock(return_value=("reply", "completed")))

            await asyncio.wait_for(authority._drain(ref1), timeout=2.0)

            assert active_waiter.done()
            with pytest.raises((DeletedWalGenerationError, DeletedWalGeneration)):
                active_waiter.result()
            assert steer_waiter.done()
            with pytest.raises((DeletedWalGenerationError, DeletedWalGeneration)):
                steer_waiter.result()
            assert "sess-1" not in authority.steer_transfers
            assert active_aid not in authority.waiters
            assert steer_aid not in authority.waiters
            assert not other_waiter.done()
        finally:
            db.close()

    @pytest.mark.asyncio
    async def test_drain_fails_recovered_bot_waiter_via_watch_reply_with_multiple_sessions(
        self, tmp_path, monkeypatch
    ):
        """P1-2: recovered Bot waiters registered via session_bot._watch_reply() bypass _receipt(),
        so _TrackedWaiters + _bot_reply_watchers/_bot_receipt_index must fail them per-session even
        with multiple live sessions and both claim + pause-read failures, leaving other sessions alone."""
        import asyncio
        from types import SimpleNamespace
        from gateway import session_bot
        from gateway.session_authority import LiveSession
        from gateway.session_bot_mailbox import remember_receipt
        from persistence.sqlite.authority._admission_store import admit_session_input

        authority, ref1, _live1, _row1, db = self._make_authority(tmp_path / "p1_2")
        try:
            # Second live session that must remain completely untouched on non-StateDbReplacedError faults.
            from persistence.conversation.sessions import NewSession
            authority.persistence.sessions.create(NewSession(session_id="sess-2", source="matrix"))
            authority.sessions["sess-2"] = LiveSession(
                source=SimpleNamespace(platform=None), route="matrix:room-2"
            )
            other_row, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-2",
                request_id="req-other",
                payload={"text": "healthy session"},
            )
            authority._receipt(other_row)
            other_waiter = asyncio.get_running_loop().create_future()
            authority.waiters[other_row["admission_id"]] = other_waiter

            # Recovered Bot admission on sess-1: NOT passed through authority._receipt().
            bot_row, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="bot:peer",
                session_id="sess-1",
                request_id="req-bot-recovered",
                payload={"text": "bot delivery"},
            )
            bot_aid = bot_row["admission_id"]
            authority._admission_sessions.pop(bot_aid, None)

            # Avoid spawning background disk writes in _record_reply; keep real _watch_reply wiring.
            async def noop_record_reply(_auth, _home, _key, fut):
                try:
                    await fut
                except Exception:
                    pass

            monkeypatch.setattr(session_bot, "_record_reply", noop_record_reply)
            session_bot._watch_reply(authority, tmp_path, "deliv-1", bot_aid)
            remember_receipt(
                authority, tmp_path, {"delivery_id": "deliv-1", "session_id": "sess-1", "status": "queued"}
            )
            # _TrackedWaiters.setdefault automatically indexed bot_aid -> sess-1.
            assert authority._admission_sessions.get(bot_aid) == "sess-1"
            bot_waiter = authority.waiters[bot_aid]

            # Also verify fallback via _bot_reply_watchers + _bot_receipt_index even if _admission_sessions missed it.
            bot_row2, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="bot:peer",
                session_id="sess-1",
                request_id="req-bot-recovered-2",
                payload={"text": "bot delivery 2"},
            )
            bot_aid2 = bot_row2["admission_id"]
            session_bot._watch_reply(authority, tmp_path, "deliv-2", bot_aid2)
            remember_receipt(
                authority, tmp_path, {"delivery_id": "deliv-2", "session_id": "sess-1", "status": "queued"}
            )
            authority._admission_sessions.pop(bot_aid2, None)
            bot_waiter2 = authority.waiters[bot_aid2]

            # Inject synthetic non-StateDbReplacedError failure on BOTH claim and pause-read.
            monkeypatch.setattr(
                authority, "_claim_with_retry", AsyncMock(side_effect=RuntimeError("claim storage fault"))
            )
            monkeypatch.setattr(
                authority.persistence.admissions,
                "list",
                lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("pause read fault")),
            )

            with pytest.raises(RuntimeError, match="claim storage fault"):
                await asyncio.wait_for(authority._drain(ref1), timeout=2.0)

            assert bot_waiter.done()
            with pytest.raises(RuntimeError, match="claim storage fault"):
                bot_waiter.result()
            assert bot_waiter2.done()
            with pytest.raises(RuntimeError, match="claim storage fault"):
                bot_waiter2.result()
            assert bot_aid not in authority.waiters
            assert bot_aid2 not in authority.waiters
            # Unrelated healthy session waiter stays intact.
            assert not other_waiter.done()
            # Drain background noop_record_reply tasks cleanly before event loop shutdown.
            tasks = list(getattr(authority, "_bot_receipt_tasks", ()))
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)
        finally:
            db.close()

    @pytest.mark.asyncio
    async def test_drain_state_db_replaced_error_fails_all_waiters_across_sessions_when_pause_fails(
        self, tmp_path, monkeypatch
    ):
        """When pause cleanup fails AND the fault is StateDbReplacedError (including
        DeletedWalGenerationError), the entire DB handle is halted so waiters across all live
        sessions on that authority fail promptly instead of hanging."""
        import asyncio
        from types import SimpleNamespace
        from gateway.session_authority import LiveSession
        from hermes_state import StateDbReplacedError
        from persistence.sqlite.authority._admission_store import admit_session_input

        authority, ref1, _live1, row1, db = self._make_authority(tmp_path / "replaced_multi")
        try:
            from persistence.conversation.sessions import NewSession
            authority.persistence.sessions.create(NewSession(session_id="sess-2", source="matrix"))
            authority.sessions["sess-2"] = LiveSession(
                source=SimpleNamespace(platform=None), route="matrix:room-2"
            )
            row2, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-2",
                request_id="req-2",
                payload={"text": "other session"},
            )
            w1 = asyncio.get_running_loop().create_future()
            w2 = asyncio.get_running_loop().create_future()
            authority.waiters[row1["admission_id"]] = w1
            authority.waiters[row2["admission_id"]] = w2
            # Drop session index on row2 to prove the db_halted sweep still fails it.
            authority._admission_sessions.pop(row2["admission_id"], None)

            monkeypatch.setattr(
                authority, "_claim_with_retry", AsyncMock(side_effect=StateDbReplacedError("state.db replaced"))
            )
            monkeypatch.setattr(
                authority.persistence.admissions,
                "list",
                lambda *_a, **_kw: (_ for _ in ()).throw(StateDbReplacedError("state.db replaced")),
            )

            with pytest.raises(StateDbReplacedError):
                await asyncio.wait_for(authority._drain(ref1), timeout=2.0)

            for fut in (w1, w2):
                assert fut.done()
                with pytest.raises(StateDbReplacedError):
                    fut.result()
            assert not authority.waiters
        finally:
            db.close()

    @pytest.mark.asyncio
    async def test_drain_fails_steered_waiter_when_publish_transfers_raises_operational_error(
        self, tmp_path, monkeypatch
    ):
        """Sol R1 P1: if get_session_admission raises inside publish_transfers() during _drain's
        finally block, every unresolved transfer admission_id must have its waiter (and any Bot
        reply watcher) failed and cleaned from _admission_sessions / waiters / native_waiters."""
        import asyncio
        import sqlite3
        from gateway import session_bot
        from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input, steer_session_input

        authority, ref, _live, _row, db = self._make_authority(tmp_path / "publish_transfers_err")
        try:
            claimed = claim_session_input(db, epoch=authority.epoch, session_id="sess-1")
            steer_row_1, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-1",
                request_id="req-steer-1",
                payload={"text": "first steer"},
            )
            steer_row_2, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="bot:peer",
                session_id="sess-1",
                request_id="req-steer-2",
                payload={"text": "second bot steer"},
            )
            for srow in (steer_row_1, steer_row_2):
                steered, fresh = steer_session_input(
                    db,
                    epoch=authority.epoch,
                    admission_id=srow["admission_id"],
                    generation=claimed["generation"],
                )
                assert fresh and steered["status"] == "terminal" and steered["outcome"] == "steering"

            active_aid = claimed["admission_id"]
            steer_aid_1 = steer_row_1["admission_id"]
            steer_aid_2 = steer_row_2["admission_id"]

            active_waiter = asyncio.get_running_loop().create_future()
            steer_waiter_1 = asyncio.get_running_loop().create_future()
            authority.waiters[active_aid] = active_waiter
            authority.waiters[steer_aid_1] = steer_waiter_1
            authority.native_waiters.add(steer_aid_1)

            async def noop_record_reply(_auth, _home, _key, fut):
                try:
                    await fut
                except Exception:
                    pass

            monkeypatch.setattr(session_bot, "_record_reply", noop_record_reply)
            session_bot._watch_reply(authority, tmp_path, "deliv-steer-bot", steer_aid_2)
            steer_waiter_2 = authority.waiters[steer_aid_2]

            authority.steer_transfers["sess-1"] = (
                claimed["generation"],
                {steer_aid_1: True, steer_aid_2: True},
            )

            # First claim runs the claimed turn; second claim returns idle so _drain exits cleanly.
            claims = iter([(claimed, claimed), None])
            monkeypatch.setattr(
                authority, "_claim_with_retry", AsyncMock(side_effect=lambda *_a, **_kw: next(claims))
            )
            monkeypatch.setattr(authority, "_execute_claimed", AsyncMock(return_value=("reply", "completed")))

            def fail_get_admission(*_a, **_kw):
                raise sqlite3.OperationalError("disk I/O error during transfer read")

            monkeypatch.setattr(authority.persistence.admissions, "get", fail_get_admission)

            await asyncio.wait_for(authority._drain(ref), timeout=2.0)

            assert active_waiter.done() and active_waiter.result() == "reply"
            for aid, waiter in ((steer_aid_1, steer_waiter_1), (steer_aid_2, steer_waiter_2)):
                assert waiter.done()
                with pytest.raises(sqlite3.OperationalError, match="disk I/O error"):
                    waiter.result()
                assert aid not in authority.waiters
                assert aid not in authority.native_waiters
                assert aid not in authority._admission_sessions
            assert "sess-1" not in authority.steer_transfers

            tasks = list(getattr(authority, "_bot_receipt_tasks", ()))
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)
        finally:
            db.close()

    @pytest.mark.asyncio
    async def test_drain_fails_waiter_promptly_on_real_session_db_corruption_latch(
        self, tmp_path, monkeypatch
    ):
        """Sol R2 P1: StateDbCorruptError subclasses sqlite3.DatabaseError (sqlite3.Error), so
        settle_with_retry and recover_failed_settlement must re-raise it immediately without
        retrying/sleeping and _drain must fail and clean up the native waiter."""
        import asyncio
        import sqlite3
        from gateway import session_settlement_recovery as ssr
        from hermes_state import StateDbCorruptError
        from persistence.core.errors import CorruptStoreError
        from persistence.sqlite._state.health import STORAGE_CORRUPT, reset_storage_state, storage_state
        from persistence.sqlite.authority._admission_store import claim_session_input

        authority, ref, _live, _row, db = self._make_authority(tmp_path / "corrupt_latch")
        real_conn = db._conn
        try:
            claimed = claim_session_input(db, epoch=authority.epoch, session_id="sess-1")
            aid = claimed["admission_id"]
            waiter = asyncio.get_running_loop().create_future()
            authority.waiters[aid] = waiter
            authority.native_waiters.add(aid)
            authority.pending_deliveries[aid] = {"text": "pending"}

            class _MalformedConn:
                def execute(self, *_a, **_kw):
                    raise sqlite3.DatabaseError("database disk image is malformed")

                def __getattr__(self, name):
                    return getattr(real_conn, name)

            sleep_calls = []

            async def fail_if_slept(delay, *_a, **_kw):
                sleep_calls.append(delay)
                raise AssertionError(f"unexpected retry sleep({delay}) on StateDbCorruptError")

            monkeypatch.setattr(ssr.asyncio, "sleep", fail_if_slept)
            monkeypatch.setattr(authority, "_claim_with_retry", AsyncMock(return_value=(claimed, claimed)))

            async def fake_exec_corrupts_db(_ref, _live, _row, **_kw):
                # Simulate structural corruption surfacing when settlement writes to SQLite.
                db._conn = _MalformedConn()
                return "reply text", "completed"

            monkeypatch.setattr(authority, "_execute_claimed", fake_exec_corrupts_db)

            await asyncio.wait_for(authority._drain(ref), timeout=1.0)

            assert sleep_calls == []
            assert db._db_corrupt is True
            assert storage_state(db.db_path) == STORAGE_CORRUPT
            assert waiter.done()
            with pytest.raises((StateDbCorruptError, CorruptStoreError)):
                waiter.result()
            assert aid not in authority.waiters
            assert aid not in authority.native_waiters
            assert aid not in authority._admission_sessions
            assert aid not in authority.pending_deliveries
        finally:
            db._conn = real_conn
            db.close()
            reset_storage_state(db.db_path)

    @pytest.mark.asyncio
    async def test_publish_transfers_partial_failure_preserves_first_steered_and_fails_separate_bot_watcher(
        self, tmp_path, monkeypatch
    ):
        """Sol R2 P2: when publish_transfers() fails on the second transfer lookup, the first
        transfer's steered completion stays intact while the second transfer's waiter and any
        separate Bot reply watcher future are both failed and cleaned up."""
        import asyncio
        import sqlite3
        from gateway import session_queued_controls as sqc
        from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input, steer_session_input

        authority, ref, live, _row, db = self._make_authority(tmp_path / "partial_publish_transfers")
        try:
            claimed = claim_session_input(db, epoch=authority.epoch, session_id="sess-1")
            steer_row_1, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="messaging:owner",
                session_id="sess-1",
                request_id="req-partial-1",
                payload={"text": "first steer"},
            )
            steer_row_2, _ = admit_session_input(
                db,
                epoch=authority.epoch,
                principal_id="bot:peer",
                session_id="sess-1",
                request_id="req-partial-2",
                payload={"text": "second steer"},
            )
            for srow in (steer_row_1, steer_row_2):
                steered, fresh = steer_session_input(
                    db,
                    epoch=authority.epoch,
                    admission_id=srow["admission_id"],
                    generation=claimed["generation"],
                )
                assert fresh and steered["status"] == "terminal" and steered["outcome"] == "steering"

            active_aid = claimed["admission_id"]
            steer_aid_1 = steer_row_1["admission_id"]
            steer_aid_2 = steer_row_2["admission_id"]

            loop = asyncio.get_running_loop()
            active_waiter = loop.create_future()
            steer_waiter_1 = loop.create_future()
            steer_waiter_2 = loop.create_future()
            separate_bot_watcher_fut = loop.create_future()
            authority.waiters[active_aid] = active_waiter
            authority.waiters[steer_aid_1] = steer_waiter_1
            authority.waiters[steer_aid_2] = steer_waiter_2
            authority.native_waiters.add(steer_aid_2)
            # Separate Bot reply watcher future (distinct object from authority.waiters[steer_aid_2]).
            authority._bot_reply_watchers = {
                "deliv-separate": (steer_aid_2, None, separate_bot_watcher_fut)
            }
            authority.steer_transfers["sess-1"] = (
                claimed["generation"],
                {steer_aid_1: True, steer_aid_2: True},
            )

            published_outcomes = []
            orig_settle_cancelled = authority._settle_cancelled

            def spy_settle_cancelled(r, aid, outcome="cancelled"):
                published_outcomes.append((aid, outcome))
                return orig_settle_cancelled(r, aid, outcome=outcome)

            monkeypatch.setattr(authority, "_settle_cancelled", spy_settle_cancelled)

            real_get_admission = authority.persistence.admissions.get
            real_publish_transfers = sqc.publish_transfers
            in_publish_transfers = False
            transfer_lookups = []

            def wrapped_publish_transfers(*args, **kwargs):
                nonlocal in_publish_transfers
                in_publish_transfers = True
                try:
                    return real_publish_transfers(*args, **kwargs)
                finally:
                    in_publish_transfers = False

            def fail_on_second_transfer(*, admission_id):
                if in_publish_transfers:
                    transfer_lookups.append(admission_id)
                    if admission_id == steer_aid_2:
                        raise sqlite3.OperationalError("second transfer read fault")
                return real_get_admission(admission_id=admission_id)

            monkeypatch.setattr(sqc, "publish_transfers", wrapped_publish_transfers)
            monkeypatch.setattr(authority.persistence.admissions, "get", fail_on_second_transfer)
            claims = iter([(claimed, claimed)])
            monkeypatch.setattr(
                authority, "_claim_with_retry", AsyncMock(side_effect=lambda *_a, **_kw: next(claims, None))
            )
            monkeypatch.setattr(authority, "_execute_claimed", AsyncMock(return_value=("reply", "completed")))

            await asyncio.wait_for(authority._drain(ref), timeout=2.0)
            if live.task is not None and not live.task.done():
                await asyncio.wait_for(live.task, timeout=2.0)

            assert active_waiter.done() and active_waiter.result() == "reply"
            assert transfer_lookups == [steer_aid_1, steer_aid_2]
            # First transfer preserved its steered completion.
            assert published_outcomes == [(steer_aid_1, "steered")]
            assert steer_waiter_1.done() and steer_waiter_1.result() is None
            # Second transfer waiter AND separate Bot watcher future both failed promptly.
            for fut in (steer_waiter_2, separate_bot_watcher_fut):
                assert fut.done()
                with pytest.raises(sqlite3.OperationalError, match="second transfer read fault"):
                    fut.result()
            assert steer_aid_1 not in authority.waiters
            assert steer_aid_2 not in authority.waiters
            assert steer_aid_2 not in authority.native_waiters
            assert steer_aid_1 not in authority._admission_sessions
            assert steer_aid_2 not in authority._admission_sessions
            assert "sess-1" not in authority.steer_transfers
        finally:
            db.close()

    def test_receipt_and_pending_receipt_handle_partial_uninitialized_authority_instance(self):
        """Regression: test harnesses constructing SessionAuthority via object.__new__()
        without __init__() must not raise AttributeError on _admission_sessions."""
        from gateway.session_authority import SessionAuthority

        authority = object.__new__(SessionAuthority)
        authority.profile_id = "default"
        authority.epoch = 1
        authority.launch_sources = {"sess-partial": "cli"}

        queued_row = {
            "admission_id": "adm-partial-1",
            "target_session_id": "sess-partial",
            "seq": 1,
            "status": "queued",
            "outcome": None,
            "owner_epoch": 1,
            "generation": None,
            "request_id": "req-partial-1",
            "payload": {"text": "hello"},
        }
        pending = authority._pending_receipt(queued_row)
        assert pending.admission_id == "adm-partial-1"
        assert authority._admission_session_map().get("adm-partial-1") == "sess-partial"

        terminal_row = {**queued_row, "status": "terminal", "outcome": "completed"}
        receipt = authority._receipt(terminal_row)
        assert receipt.status == "terminal"
        assert "adm-partial-1" not in authority._admission_session_map()
