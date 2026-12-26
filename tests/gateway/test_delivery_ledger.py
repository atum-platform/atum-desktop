"""Tests for the gateway delivery-obligation ledger (gateway/delivery_ledger.py).

State machine, dead-owner claiming, attempts cap, stale cutoff, retention,
id stability, and the startup redelivery sweep's contract:
- pending rows redeliver plainly (send never started, no dup risk)
- attempting/failed rows carry the recovered-reply marker (honest
  at-least-once; ambiguity is labeled, never silently resent)
- unexpired rows owned by a LIVE process are never claimed
- poison rows abandon at the attempts cap / stale cutoff
"""

import json
import os
import sqlite3
import subprocess
import sys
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
        source_event_id=kw.get("source_event_id"),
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




        _record()
        dl.mark_delivered("ob-1")
        with dl._connect() as conn:
            conn.execute(
                "UPDATE delivery_obligations SET updated_at=? WHERE obligation_id=?",
                (time.time() - dl._RETENTION_SECONDS - 60, "ob-1"),
            )
        # Prune has no wrapper of its own: it runs inside a writer's transaction, lock held.
        with dl._DB_LOCK, dl._transaction() as conn:
            dl._prune_unlocked(conn, time.time())
        assert _row("ob-1") is None


_OWED = ("pending", "attempting", "failed")


def _bulk(rows):
    """Insert synthetic rows directly, bypassing record_obligation's prune, as
    (oid, state, created_at, updated_at[, platform]) tuples owned by this process."""
    pid, started = dl._owner_stamp()
    epoch = dl._get_process_epoch()
    with dl._connect() as conn:
        conn.executemany(
            """INSERT INTO delivery_obligations
               (obligation_id, session_key, platform, chat_id, thread_id, content, state,
                attempts, created_at, updated_at, owner_pid, owner_started_at,
                owner_boot_epoch, adapter_profile)
               VALUES (?, 'synthetic:session', ?, 'synthetic-chat', NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'default')""",
            [(oid, (rest or ("slack",))[0], f"synthetic answer {oid}", state,
              1 if state in ("attempting", "failed") else 0, created, updated, pid, started, epoch)
             for oid, state, created, updated, *rest in rows])


def _states():
    with dl._connect() as conn:
        return dict(conn.execute("SELECT obligation_id, state FROM delivery_obligations").fetchall())


class TestSizeRetention:
    """Size pruning deletes only delivered/abandoned rows; owed rows are never size-pruned."""

    @pytest.fixture(autouse=True)
    def _fresh_pressure_log(self, monkeypatch):
        monkeypatch.setattr(dl, "_last_pressure_log", None, raising=False)

    def test_501st_recorded_reply_keeps_every_owed_obligation(self):
        # The reported loss: the 501st owed final silently deleted the oldest owed row.
        for i in range(dl._MAX_ROWS + 1):
            _record(f"ob-{i}", content=f"synthetic answer {i}")
            if i % 3 == 1:
                dl.mark_attempting(f"ob-{i}")
            elif i % 3 == 2:
                dl.mark_failed(f"ob-{i}", "synthetic 503")
        states = _states()
        assert len(states) == dl._MAX_ROWS + 1
        assert set(states) == {f"ob-{i}" for i in range(dl._MAX_ROWS + 1)}
        assert {states["ob-0"], states["ob-1"], states["ob-2"]} == set(_OWED)
        assert _row("ob-0")["content"] == "synthetic answer 0"

    def test_many_more_than_cap_owed_rows_all_survive(self):
        now = time.time()
        _bulk([(f"ob-{i}", _OWED[i % 3], now - 3600 + i, now - 3600 + i) for i in range(600)])
        _record("ob-new")
        states = _states()
        assert len(states) == 601
        assert all(state in _OWED for state in states.values())

    def test_mixed_ages_prune_terminal_oldest_first_and_spare_older_owed_rows(self):
        now = time.time()
        # Owed rows are the oldest by both timestamps, and the overflow later outgrows the terminal
        # rows, so neither age nor the cap alone may decide which rows go.
        rows = [(f"owed-{i}", _OWED[i % 3], now - 80_000 + i, now - 80_000 + i) for i in range(494)]
        rows += [(f"del-{i}", "delivered", now - 5000 + i, now - 5000 + i) for i in range(3)]
        rows += [(f"aband-{i}", "abandoned", now - 9000 + i, now - 9000 + i) for i in range(3)]
        _bulk(rows)  # exactly 500
        for i in range(5):
            _record(f"new-{i}")
        states = _states()
        # 505 rows: the 3 delivered go first, then the 2 oldest abandoned; every owed row stays.
        assert not any(oid.startswith("del-") for oid in states)
        assert [oid for oid in sorted(states) if oid.startswith("aband-")] == ["aband-2"]
        assert sum(oid.startswith("owed-") for oid in states) == 494
        assert all(f"new-{i}" in states for i in range(5))
        assert len(states) == dl._MAX_ROWS
        # Overflow beyond the remaining terminal row: the cap turns soft, owed rows untouched.
        for i in range(5, 8):
            _record(f"new-{i}")
        states = _states()
        assert "aband-2" not in states
        assert len(states) == 494 + 8
        assert all(state in _OWED for state in states.values())

    def test_terminal_only_ledger_trims_to_cap_oldest_delivered_first(self):
        now = time.time()
        _bulk([(f"del-{i}", "delivered", now - 1000 + i, now - 1000 + i) for i in range(250)]
              + [(f"aband-{i}", "abandoned", now - 2000 + i, now - 2000 + i) for i in range(250)])
        _record("ob-new")
        _record("ob-new-2")
        states = _states()
        assert len(states) == dl._MAX_ROWS
        assert "del-0" not in states and "del-1" not in states
        assert "del-2" in states and "aband-0" in states
        assert states["ob-new"] == states["ob-new-2"] == "pending"

    def test_age_retention_is_unchanged_and_never_touches_owed_rows(self):
        now = time.time()
        old = now - dl._RETENTION_SECONDS - 60
        _bulk([("del-old", "delivered", old, old), ("aband-old", "abandoned", old, old),
               ("del-fresh", "delivered", now, now)]
              + [(f"owed-old-{s}", s, old, old) for s in _OWED])
        _record("ob-new")
        assert set(_states()) == {"del-fresh", "ob-new"} | {f"owed-old-{s}" for s in _OWED}

    def test_state_is_judged_at_deletion_not_by_history(self):
        # Pruning reads the state inside the delete, so a row that is owed now is kept whatever it
        # was before. _update_state no longer reopens a delivered row (TestLateCheckpointOwnership),
        # so the reopened row is written directly.
        now = time.time()
        _bulk([(f"owed-{i}", "pending", now - 100, now - 100) for i in range(dl._MAX_ROWS - 1)]
              + [("ob-revived", "delivered", now - 200, now - 200)])
        with dl._connect() as conn:
            conn.execute("UPDATE delivery_obligations SET state='failed', last_error='synthetic 503' "
                         "WHERE obligation_id='ob-revived'")
        _record("ob-new")
        assert _states()["ob-revived"] == "failed"
        assert len(_states()) == dl._MAX_ROWS + 1

    def test_restart_and_expiry_semantics_unchanged_over_cap(self):
        now = float(int(time.time()))  # integral: the 24h boundary below must be exact
        _bulk([(f"owed-{i}", "pending", now - 60, now - 60) for i in range(dl._MAX_ROWS + 1)]
              + [("at-cutoff", "pending", now - dl.STALE_AFTER_SECONDS, now - dl.STALE_AFTER_SECONDS),
                 ("past-cutoff", "pending", now - dl.STALE_AFTER_SECONDS - 1,
                  now - dl.STALE_AFTER_SECONDS - 1)])
        _orphan("at-cutoff")
        _orphan("past-cutoff")
        claimed = dl.sweep_recoverable(now=now)
        # Exactly 24h is still claimable and redelivered plainly; strictly older expires. Live
        # owners keep their rows.
        assert [(c["obligation_id"], c["needs_marker"], c["attempts"]) for c in claimed] == [
            ("at-cutoff", False, 1)]
        assert _row("at-cutoff")["state"] == "attempting"
        assert _row("past-cutoff")["state"] == "abandoned"
        _record("ob-new")
        states = _states()
        # The abandoned row is the only terminal one: it alone is pruned; every owed row stays.
        assert "past-cutoff" not in states
        assert len(states) == dl._MAX_ROWS + 3
        assert all(state in _OWED for state in states.values())

    def test_idempotent_same_id_is_not_duplicated_or_pruned(self):
        now = time.time()
        _bulk([(f"owed-{i}", "pending", now - 60, now - 60) for i in range(dl._MAX_ROWS)]
              + [("mx-done", "delivered", now - 3600, now - 3600, "matrix")])
        # Matrix re-records an already delivered notice (INSERT OR IGNORE) and then reads its state
        # to decide whether to send: the re-recorded row must not be the one size pruning removes.
        _record("mx-done", platform="matrix", chat_id="synthetic-chat")
        assert dl.get_delivery_state("mx-done") == "delivered"
        assert len(_states()) == dl._MAX_ROWS + 1
        # An owed Matrix row re-recorded keeps its state and attempts; one row per id.
        _record("mx-owed", platform="matrix", chat_id="synthetic-chat")
        dl.mark_failed("mx-owed", "synthetic 503")
        _record("mx-owed", platform="matrix", chat_id="synthetic-chat")
        assert _row("mx-owed")["state"] == "failed"
        # Non-Matrix same-id re-record keeps one row too.
        _record("ob-same")
        _record("ob-same")
        states = _states()
        # Only the re-recording call exempts its own row: the next record pruned the delivered row
        # as the oldest terminal one, and the owed rows all stay.
        assert "mx-done" not in states
        assert {"mx-owed", "ob-same"} <= set(states)
        assert len(states) == dl._MAX_ROWS + 2
        assert all(state in _OWED for state in states.values())

    def test_pressure_warning_carries_counts_only_and_is_throttled(self, caplog):
        now = time.time()
        _bulk([(f"owed-{i}", "pending", now - 7200, now - 7200) for i in range(dl._MAX_ROWS)])
        with caplog.at_level("DEBUG"):
            _record("ob-secret-id", session_key="agent:main:slack:channel:SECRETCHAT",
                    chat_id="SECRETCHAT", content="SECRET-REPLY-BODY")
            _record("ob-secret-id-2", session_key="agent:main:slack:channel:SECRETCHAT",
                    chat_id="SECRETCHAT", content="SECRET-REPLY-BODY-2")
        warnings = [r for r in caplog.records
                    if r.name == dl.logger.name and r.levelname == "WARNING"]
        assert len(warnings) == 1
        message = warnings[0].getMessage()
        assert "501 rows, 501 still owed" in message
        assert "oldest 7200s" in message or "oldest 7201s" in message
        for record in caplog.records:
            text = record.getMessage() + str(record.args)
            assert "SECRET" not in text and "ob-secret" not in text and "owed-" not in text
        assert len(_states()) == dl._MAX_ROWS + 2

    def test_no_pressure_warning_at_or_under_cap(self, caplog):
        now = time.time()
        _bulk([(f"owed-{i}", "pending", now, now) for i in range(dl._MAX_ROWS - 1)])
        with caplog.at_level("WARNING"):
            _record("ob-new")
        assert not [r for r in caplog.records if r.name == dl.logger.name]
        assert len(_states()) == dl._MAX_ROWS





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




def test_delivery_owner_epoch_requires_the_same_boot(monkeypatch):
    from gateway import status
    monkeypatch.setattr(status, 'get_process_epoch', lambda: 'current-container', raising=False)
    assert dl._process_epoch_matches({'boot_epoch': 'current-container'})
    assert not dl._process_epoch_matches({'boot_epoch': 'previous-container'})
    assert not dl._process_epoch_matches({'boot_epoch': None})

@pytest.mark.parametrize("current,recorded,matches", [
    ("boot:new", "boot:new", True),
    ("boot:new", "boot:old", False),
    ("boot:new", None, False),
    (None, None, True),
    (None, "boot:old", False),
])
def test_delivery_owner_epoch_requires_matching_available_witness(
    monkeypatch, current, recorded, matches,
):
    monkeypatch.setattr(status, "get_process_epoch", lambda: current, raising=False)
    assert dl._process_epoch_matches({"boot_epoch": recorded}) is matches


# A second gateway process on the same state.db: a real PID with a real start time, so the
# ledger's own liveness and ownership reads decide every outcome. It runs one ledger call per
# line and stays alive between them, which is what makes it a LIVE owner of what it claims.
_CLAIMANT_SOURCE = r"""
import json, sys
from pathlib import Path
from gateway import delivery_ledger as dl, status
db, epoch = sys.argv[1:3]
dl._db_path = lambda: Path(db)
if epoch != "-":
    status.get_process_epoch = lambda: epoch
ids = lambda rows: sorted(row["obligation_id"] for row in rows)
print(json.dumps("ready"), flush=True)
for line in sys.stdin:
    verb, *args = json.loads(line)
    if verb == "record":
        dl.record_obligation(obligation_id=args[0], session_key="agent:main:slack:channel:C1",
                             platform=args[1], chat_id="C1", thread_id=None, content="the final answer")
        out = True
    elif verb == "boot_claim":
        out = ids(dl.sweep_recoverable(*args))
    elif verb == "runtime_claim":
        out = ids(dl.sweep_failed_for_runtime(*args))
    else:
        out = getattr(dl, verb)(*args)
    print(json.dumps(out), flush=True)
"""


class _Claimant:
    def __init__(self, epoch=None):
        self.proc = subprocess.Popen(
            [sys.executable, "-c", _CLAIMANT_SOURCE, str(dl._db_path()), epoch or "-"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
            env=dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONPATH=os.pathsep.join(p for p in sys.path if p),
                     HERMES_HOME=str(dl._db_path().parent)))
        assert json.loads(self.proc.stdout.readline()) == "ready"

    def call(self, *words):
        self.proc.stdin.write(json.dumps(words) + "\n")
        self.proc.stdin.flush()
        return json.loads(self.proc.stdout.readline())

    def exit(self):
        """End the process and reap it, so its pid no longer reads as a live owner."""
        if self.proc.poll() is None:
            self.proc.stdin.close()
        self.proc.wait(timeout=30)
        self.proc.stdout.close()


@pytest.fixture
def claimant():
    started = []

    def start(epoch=None):
        started.append(_Claimant(epoch))
        return started[-1]

    yield start
    for process in started:
        process.exit()


class _StalledSend:
    """An adapter whose send has reached the platform and not yet returned."""

    def __init__(self, success, error=""):
        import asyncio

        self.entered, self.release, self.calls = asyncio.Event(), asyncio.Event(), 0
        self.result = MagicMock(success=success, error=error)

    async def send(self, **kwargs):
        self.calls += 1
        self.entered.set()
        await self.release.wait()
        return self.result


def _full(oid="ob-1"):
    """Every column of the row, so 'untouched' means the whole row and not only its state."""
    with dl._connect() as conn:
        cursor = conn.execute("SELECT * FROM delivery_obligations WHERE obligation_id=?", (oid,))
        return dict(zip([column[0] for column in cursor.description], cursor.fetchone()))


def _owner(oid="ob-1"):
    row = _full(oid)
    return row["owner_pid"], row["owner_started_at"], row["owner_boot_epoch"]


class TestLateCheckpointOwnership:
    """A send can outlive its claim. Its late checkpoint must not overwrite a delivered or
    abandoned row, nor a row another claimant holds (``_update_state``)."""

    _runner = staticmethod(TestGatewayRedeliverySweep._runner)

    async def _stalled_redelivery(self, path, adapter):
        """Run this process's real redelivery (boot sweep, or runtime sweep of its own failed
        row) up to the point where the send is in flight; returns the unfinished task."""
        import asyncio
        from gateway.config import Platform

        runner = self._runner(adapter)
        if path == "boot":
            _orphan("ob-1")
            work = runner._redeliver_pending_obligations()
        else:
            dl.mark_failed("ob-1", "send_path_degraded")
            work = runner._redeliver_failed_obligations_for_platform(Platform.SLACK)
        task = asyncio.create_task(work)
        await asyncio.wait_for(adapter.entered.wait(), 30)
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"]) == ("attempting", 1)
        return task

    @pytest.mark.parametrize("path", ["boot", "runtime"])
    @pytest.mark.asyncio
    async def test_late_failure_never_reopens_a_reply_a_newer_claimant_delivered(
        self, monkeypatch, claimant, path
    ):
        """The reported failure. This process sends and stalls; a newer instantiation takes the
        row and delivers it; this process's send then comes back rejected. 'failed' used to land
        over 'delivered', and the next boot sent the delivered reply again."""
        monkeypatch.setattr(status, "get_process_epoch", lambda: "instantiation-1", raising=False)
        _record()
        adapter = _StalledSend(False, "503 Service Unavailable")
        task = await self._stalled_redelivery(path, adapter)

        newer = claimant("instantiation-2")
        assert newer.call("boot_claim") == ["ob-1"]
        newer.call("mark_delivered", "ob-1")
        delivered = _full()
        assert (delivered["state"], delivered["attempts"]) == ("delivered", 2)

        adapter.release.set()
        await task
        newer.exit()

        assert claimant("instantiation-2").call("boot_claim") == []  # the next boot sends nothing
        assert _full() == delivered
        assert adapter.calls == 1

    @pytest.mark.parametrize("path", ["boot", "runtime"])
    @pytest.mark.parametrize("late_success", [False, True])
    @pytest.mark.asyncio
    async def test_late_checkpoint_leaves_another_claimants_send_in_flight(
        self, monkeypatch, claimant, path, late_success
    ):
        """Same schedule, but the newer claimant is still sending when the old send returns.
        'failed' used to land on the newer claimant's row, whose own reconnect sweep then
        claimed it a second time while its first send was still in flight."""
        monkeypatch.setattr(status, "get_process_epoch", lambda: "instantiation-1", raising=False)
        _record()
        adapter = _StalledSend(late_success, "send_path_degraded")
        task = await self._stalled_redelivery(path, adapter)

        newer = claimant("instantiation-2")
        assert newer.call("boot_claim") == ["ob-1"]
        in_flight = _full()
        assert (in_flight["state"], in_flight["attempts"]) == ("attempting", 2)

        adapter.release.set()
        await task

        assert newer.call("runtime_claim", "slack") == []  # no second claim of a send in flight
        assert _full() == in_flight
        newer.call("mark_delivered", "ob-1")  # the holder still finishes its own send
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"]) == ("delivered", 2)

    @pytest.mark.parametrize("late_success", [False, True])
    @pytest.mark.asyncio
    async def test_late_checkpoint_does_not_reopen_a_claim_abandoned_at_the_attempts_cap(
        self, claimant, late_success
    ):
        """An expired claim stays expired. A boot spends the last attempt and stalls; another
        gateway's sweep abandons the exhausted row; the send then returns either way."""
        import asyncio

        _record()
        with dl._connect() as conn:
            conn.execute("UPDATE delivery_obligations SET attempts=? WHERE obligation_id='ob-1'",
                         (dl.MAX_ATTEMPTS - 1,))
        _orphan("ob-1")
        adapter = _StalledSend(late_success, "nope")
        task = asyncio.create_task(self._runner(adapter)._redeliver_pending_obligations())
        await asyncio.wait_for(adapter.entered.wait(), 30)

        assert claimant().call("boot_claim") == []
        abandoned = _full()
        assert (abandoned["state"], abandoned["attempts"]) == ("abandoned", dl.MAX_ATTEMPTS)

        adapter.release.set()
        await task

        assert _full() == abandoned

    @pytest.mark.parametrize("late_success", [False, True])
    @pytest.mark.asyncio
    async def test_late_checkpoint_does_not_reopen_a_claim_abandoned_as_stale(self, late_success):
        """Runtime shape, one process: the reconnect redelivery is in flight when the row
        crosses the stale cutoff and a sweep abandons it."""
        _record()
        adapter = _StalledSend(late_success, "nope")
        task = await self._stalled_redelivery("runtime", adapter)

        with dl._connect() as conn:
            conn.execute("UPDATE delivery_obligations SET created_at=created_at-? WHERE obligation_id='ob-1'",
                         (dl.STALE_AFTER_SECONDS + 1,))
        assert dl.sweep_recoverable() == []
        abandoned = _full()
        assert (abandoned["state"], abandoned["attempts"]) == ("abandoned", 1)

        adapter.release.set()
        await task

        assert _full() == abandoned

    def test_simultaneous_boot_claims_split_rows_and_neither_can_finish_the_others(self, claimant):
        """Two gateways boot on one store at once. Each row has one claimant (unchanged), and a
        claimant's checkpoint for a row the other holds is refused in both directions."""
        oids = [f"ob-{n}" for n in range(12)]
        for oid in oids:
            _record(oid)
            _orphan(oid)
        gateways = [claimant(), claimant()]
        results: dict = {}
        go = threading.Barrier(2)

        def boot(index):
            go.wait(30)
            results[index] = gateways[index].call("boot_claim")

        threads = [threading.Thread(target=boot, args=(index,)) for index in (0, 1)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(60)
        assert sorted(results[0] + results[1]) == sorted(oids)  # every row once, none twice
        for index in (0, 1):
            if not results[index]:  # a sweep is one transaction, so one boot can win every row
                oids.append(f"ob-later-{index}")
                _record(oids[-1])
                _orphan(oids[-1])
                results[index] = gateways[index].call("boot_claim")
                assert results[index] == [oids[-1]]
        claimed = {oid: _full(oid) for oid in oids}
        assert {row["state"] for row in claimed.values()} == {"attempting"}

        for index, other in ((0, 1), (1, 0)):
            for oid in results[other]:
                gateways[index].call("mark_failed", oid, "nope")
                gateways[index].call("mark_delivered", oid)
                gateways[index].call("mark_attempting", oid)
        dl.mark_failed(oids[0], "nope")  # nor can a third live process
        assert {oid: _full(oid) for oid in oids} == claimed

        for index in (0, 1):
            for oid in results[index]:
                gateways[index].call("mark_delivered", oid)
        assert {_row(oid)["state"] for oid in oids} == {"delivered"}
        assert {_row(oid)["attempts"] for oid in oids} == {1}

    def test_a_live_owners_unclaimed_row_is_not_written_by_another_process(self, claimant):
        """Ownership, not state, is the fence: the other gateway has only recorded the row."""
        other = claimant()
        other.call("record", "ob-1", "matrix")
        _record(platform="matrix")  # INSERT OR IGNORE: the first owner's stamp stays
        pending = _full()
        assert (pending["state"], pending["owner_pid"]) == ("pending", other.proc.pid)

        dl.mark_attempting("ob-1")
        dl.mark_failed("ob-1", "nope")
        dl.mark_delivered("ob-1")

        assert _full() == pending

    def test_a_gone_owners_row_is_still_finished_by_the_process_that_sent_it(self, claimant):
        """Unchanged on purpose: a Matrix re-record keeps the first owner's stamp, so the process
        that re-sends it finishes a row it never stamped. No ownership moves, no attempt is spent."""
        first = claimant()
        first.call("record", "ob-1", "matrix")
        first.call("mark_failed", "ob-1", "nope")
        first.exit()
        _record(platform="matrix")  # INSERT OR IGNORE: the first owner's stamp stays
        owed = _full()
        assert (owed["state"], owed["owner_pid"]) == ("failed", first.proc.pid)

        dl.mark_attempting("ob-1")
        assert _row("ob-1")["state"] == "attempting"
        dl.mark_delivered("ob-1")

        assert (_row("ob-1")["state"], _row("ob-1")["attempts"], _row("ob-1")["last_error"]) == ("delivered", 0, None)
        assert _owner() == (owed["owner_pid"], owed["owner_started_at"], owed["owner_boot_epoch"])

    @pytest.mark.asyncio
    @pytest.mark.parametrize("during_send", ["unchanged", "claimed", "abandoned", "rejected", "local_rejected"])
    async def test_matrix_rerecord_ack_after_disconnected_boot(self, monkeypatch, claimant, during_send):
        from gateway.config import PlatformConfig
        from gateway.platforms.event import MessageEvent
        from plugins.platforms.matrix.adapter import MatrixAdapter

        adapter = MatrixAdapter(PlatformConfig(enabled=True, extra={"user_id": "@bot:example.org"}))
        room = "!room:example.org"
        event = MessageEvent(text="question", message_id="$source",
                             source=adapter.build_source(chat_id=room, chat_type="dm", user_id="@a:example.org"))
        oid = dl.compute_obligation_id("matrix:r", "$source", "answer")
        monkeypatch.setattr(dl, "ledger_enabled", lambda: True)
        monkeypatch.setattr(status, "get_process_epoch", lambda: "old", raising=False)
        _record(oid, session_key="matrix:r", platform="matrix", chat_id=room, thread_id=None,
                content="answer", source_event_id="$source")
        plan = dl.matrix_send_plan(oid, room, [{"body": "answer"}])
        monkeypatch.setattr(status, "get_process_epoch", lambda: "current", raising=False)
        assert dl.sweep_recoverable(deliverable_targets=set()) == []
        before = _full(oid)
        seen = []

        async def send(**kwargs):
            assert kwargs["metadata"]["delivery_obligation_id"] == oid
            assert dl.matrix_send_plan(oid, room, [{"body": "other"}]) == plan
            if during_send == "claimed":
                assert claimant("new").call("boot_claim") == [oid]
            elif during_send == "local_rejected":
                assert [row["obligation_id"] for row in dl.sweep_recoverable()] == [oid]
            elif during_send == "abandoned":
                assert dl.sweep_recoverable(now=time.time() + dl.STALE_AFTER_SECONDS + 1) == []
            seen.append(_full(oid))
            return MagicMock(success=not during_send.endswith("rejected"), error="send_path_degraded")

        adapter._send_with_retry = AsyncMock(side_effect=send)
        await adapter.send_final_ledgered(event, "matrix:r", "answer", {}, reply_to=None)
        adapter._send_with_retry.assert_awaited_once()
        if during_send == "unchanged":
            assert _row(oid)["state"] == "delivered"
            assert _owner(oid) == (before["owner_pid"], before["owner_started_at"], "old")
            assert _row(oid)["attempts"] == before["attempts"]
            assert claimant("next").call("boot_claim") == []
        else:
            assert _full(oid) == seen[0]

    @pytest.mark.asyncio
    @pytest.mark.parametrize("abandoned", [False, True])
    async def test_matrix_wedge_ack_is_not_resent_on_every_retry(self, tmp_path, monkeypatch, abandoned):
        from gateway.config import PlatformConfig
        from plugins.platforms.matrix.adapter import MatrixAdapter
        from plugins.platforms.matrix.intake import IntakeGapError, MatrixIntakeStore

        adapter = MatrixAdapter(PlatformConfig(enabled=True, extra={
            "control_room": "!room:example.org", "user_id": "@bot:example.org"}))
        adapter._intake = MatrixIntakeStore(tmp_path / "intake.sqlite3")
        adapter.send = AsyncMock(side_effect=[MagicMock(success=False), MagicMock(success=True),
                                             MagicMock(success=True)])
        monkeypatch.setattr(status, "write_runtime_status", MagicMock())
        try:
            monkeypatch.setattr(status, "get_process_epoch", lambda: "old", raising=False)
            await adapter._intake_failure(IntakeGapError("gap"))
            oid = adapter.send.await_args.kwargs["metadata"]["delivery_obligation_id"]
            monkeypatch.setattr(status, "get_process_epoch", lambda: "current", raising=False)
            now = time.time() + (dl.STALE_AFTER_SECONDS + 1 if abandoned else 0)
            assert dl.sweep_recoverable(now=now, deliverable_targets=set()) == []
            await adapter._intake_failure(IntakeGapError("gap"))
            await adapter._intake_failure(IntakeGapError("gap"))
            assert adapter.send.await_count == (1 if abandoned else 2)
            assert dl.get_delivery_state(oid) == ("abandoned" if abandoned else "delivered")
        finally:
            adapter._intake.close()

    @pytest.mark.asyncio
    @pytest.mark.parametrize("notice", ["control", "decryption"])
    async def test_matrix_notice_rerecord_ack_crosses_epoch(self, tmp_path, monkeypatch, claimant, notice):
        import hashlib
        from types import SimpleNamespace
        from gateway.config import PlatformConfig
        from plugins.platforms.matrix.adapter import MatrixAdapter
        from plugins.platforms.matrix.intake import MatrixIntakeStore

        room, eid, sender = "!room:example.org", "$event", "@a:example.org"
        adapter = MatrixAdapter(PlatformConfig(enabled=True, extra={
            "allowed_users": sender, "user_id": "@bot:example.org"}))
        adapter._intake = MatrixIntakeStore(tmp_path / "intake.sqlite3")
        adapter._is_allowed_matrix_room_event = AsyncMock(return_value=True)
        adapter.send = AsyncMock(return_value=MagicMock(success=True))
        try:
            if notice == "control":
                adapter._intake.mark(eid, "control_pending")
                text = "I was interrupted while handling that reply. Please send it again."
                oid = dl.compute_obligation_id(room, "control-failed:" + eid, text)
            else:
                raw = {"event_id": eid, "sender": sender, "content": {}}
                adapter._intake.park(raw, room)
                oid = "matrix-key-" + hashlib.sha256(eid.encode()).hexdigest()[:24]
            monkeypatch.setattr(status, "get_process_epoch", lambda: "old", raising=False)
            _record(oid, platform="matrix", chat_id=room)
            dl.mark_attempting(oid)
            monkeypatch.setattr(status, "get_process_epoch", lambda: "current", raising=False)
            if notice == "control":
                await adapter._on_room_message(SimpleNamespace(room_id=room, sender=sender,
                    event_id=eid, content={"msgtype": "m.text", "body": "yes"}))
            else:
                await adapter._notify_decryption_giveup(eid, room, raw)
            adapter.send.assert_awaited_once()
            assert dl.get_delivery_state(oid) == "delivered"
            assert claimant("next").call("boot_claim") == []
        finally:
            adapter._intake.close()

    def test_another_instantiations_row_fails_closed_and_the_boot_sweep_keeps_it(self, monkeypatch):
        """A superseded writer cannot tell a newer claimant from an older corpse, so a row
        stamped by another instantiation is never written here. Nothing is lost: it stays owed,
        and the boot sweep claims it exactly as before."""
        monkeypatch.setattr(status, "get_process_epoch", lambda: "instantiation-1", raising=False)
        _record()
        dl.mark_failed("ob-1", "nope")
        monkeypatch.setattr(status, "get_process_epoch", lambda: "instantiation-2", raising=False)
        owed = _full()

        dl.mark_delivered("ob-1")
        dl.mark_failed("ob-1", "other")
        assert _full() == owed

        assert [row["obligation_id"] for row in dl.sweep_recoverable()] == ["ob-1"]
        dl.mark_delivered("ob-1")
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"]) == ("delivered", 1)

    @pytest.mark.parametrize("platform", ["slack", "matrix"])
    def test_normal_delivery_and_rejection_are_recorded_as_before(self, platform):
        _record(platform=platform)
        dl.mark_attempting("ob-1")
        assert _row("ob-1")["state"] == "attempting"
        dl.mark_delivered("ob-1")
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"], _row("ob-1")["last_error"]) == ("delivered", 0, None)

        _record("ob-2", platform=platform)
        dl.mark_attempting("ob-2")
        dl.mark_failed("ob-2", "x" * 600)
        assert (_row("ob-2")["state"], _row("ob-2")["attempts"]) == ("failed", 0)
        assert _row("ob-2")["last_error"] == "x" * 500

        _record("ob-3", platform=platform)  # a notice or cron row is finished without mark_attempting
        dl.mark_failed("ob-3", "send_path_degraded")
        assert [row["obligation_id"] for row in dl.sweep_failed_for_runtime(platform)] == ["ob-3"]
        dl.mark_delivered("ob-3")
        assert (_row("ob-3")["state"], _row("ob-3")["attempts"]) == ("delivered", 1)

        with dl._connect() as conn:  # a crash-left reply is unowned until a sweep claims it
            conn.execute("UPDATE delivery_obligations SET state='attempting', owner_pid=NULL, "
                         "owner_started_at=NULL, owner_boot_epoch=NULL WHERE obligation_id='ob-2'")
        dl.mark_delivered("ob-2")
        assert (_row("ob-2")["state"], _row("ob-2")["owner_pid"]) == ("delivered", None)
        dl.mark_delivered("missing")
        assert _row("missing") is None

    @pytest.mark.parametrize("platform", ["slack", "matrix"])
    def test_a_terminal_row_is_final_for_its_own_process_too(self, platform):
        """Same process, no other claimant: a second sender of one row (a Matrix re-record of an
        answered turn, a notice racing its own redelivery) cannot reopen it either."""
        _record(platform=platform)
        dl.mark_attempting("ob-1")
        dl.mark_delivered("ob-1")
        delivered = _full()
        if platform == "matrix":
            _record(platform="matrix")  # re-record of the answered turn: INSERT OR IGNORE
        dl.mark_attempting("ob-1")
        dl.mark_failed("ob-1", "nope")
        dl.mark_delivered("ob-1")
        assert _full() == delivered
        assert dl.sweep_failed_for_runtime(platform) == [] and dl.sweep_recoverable() == []

    def test_checkpoints_report_whether_they_were_recorded(self, monkeypatch):
        _record()
        assert dl.mark_attempting("ob-1") is True
        assert dl.mark_failed("ob-1", "nope") is True
        assert dl.mark_delivered("ob-1") is True
        assert dl.mark_delivered("ob-1") is False
        assert dl.mark_failed("ob-1", "nope") is False
        assert dl.mark_attempting("ob-1") is False
        assert dl.mark_delivered("missing") is False

        # The write is a compare-and-swap on what was read: a claim landing in between wins.
        _record("ob-2")
        monkeypatch.setattr(dl, "_owner_stamp", lambda: (os.getpid() + 1, 1))  # sent by another process

        def owner_is_gone_and_a_sweep_claims_first(*_owner):
            with dl._connect() as conn:
                conn.execute("UPDATE delivery_obligations SET owner_pid=1, state='attempting' "
                             "WHERE obligation_id='ob-2'")
            return False

        with patch.object(dl, "_owner_alive", side_effect=owner_is_gone_and_a_sweep_claims_first):
            assert dl.mark_failed("ob-2", "nope") is False
        assert (_row("ob-2")["state"], _row("ob-2")["owner_pid"], _row("ob-2")["last_error"]) == ("attempting", 1, None)

    def test_lost_ack_keeps_its_attempts_and_retry_schedule(self):
        """A send the platform accepted but never acknowledged is still recorded 'failed' by its
        own sender, and is retried on the unchanged schedule with the unchanged budget."""
        _record()
        dl.mark_attempting("ob-1")
        dl.mark_failed("ob-1", "timed out waiting for the platform")
        failed = _full()
        assert (failed["state"], failed["attempts"]) == ("failed", 0)
        first_due = failed["updated_at"] + dl._RETRY_BACKOFF_SECONDS[0]
        assert dl.pending_retries(failed["updated_at"]) == [
            {"platform": "slack", "profile": "default", "not_before": first_due}]

        assert dl.sweep_failed_for_runtime("slack", now=first_due - 1) == []
        claimed = dl.sweep_failed_for_runtime("slack", now=first_due)
        assert [(row["obligation_id"], row["attempts"], row["marker"]) for row in claimed] == [
            ("ob-1", 1, dl.RECONNECTED_MARKER)]
        dl.mark_failed("ob-1", "timed out waiting for the platform")
        again = _full()
        assert (again["state"], again["attempts"]) == ("failed", 1)
        second_due = again["updated_at"] + dl._RETRY_BACKOFF_SECONDS[1]
        assert dl.pending_retries(again["updated_at"])[0]["not_before"] == second_due
        assert [row["attempts"] for row in dl.sweep_failed_for_runtime("slack", now=second_due)] == [2]
        dl.mark_failed("ob-1", "timed out waiting for the platform")
        # The last attempt is still left to a restart, and that boot still marks the redelivery.
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"]) == ("failed", 2)
        assert dl.pending_retries() == [] and dl.sweep_failed_for_runtime("slack", now=time.time() + 3600) == []
        _orphan("ob-1")
        assert [(row["attempts"], row["needs_marker"]) for row in dl.sweep_recoverable()] == [(dl.MAX_ATTEMPTS, True)]
        dl.mark_delivered("ob-1")
        assert (_row("ob-1")["state"], _row("ob-1")["attempts"]) == ("delivered", dl.MAX_ATTEMPTS)

    def test_flood_refusal_keeps_the_platforms_wait(self):
        _record(platform="telegram")
        dl.mark_attempting("ob-1")
        dl.mark_failed("ob-1", "flood_control:185")
        failed = _full()
        assert (failed["state"], failed["attempts"]) == ("failed", 0)
        due = failed["updated_at"] + 185
        assert dl.pending_retries(failed["updated_at"]) == [
            {"platform": "telegram", "profile": "default", "not_before": due}]
        assert dl.sweep_failed_for_runtime("telegram", now=due - 1) == []
        assert [row["marker"] for row in dl.sweep_failed_for_runtime("telegram", now=due)] == [dl.FLOOD_MARKER]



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
