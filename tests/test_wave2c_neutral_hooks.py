"""Comprehensive unit tests for Wave 2C neutral extension hooks and upstream fixes.

Every hook added in Wave 2C is exercised in:
1. Default stock mode (no hook registered -> unchanged upstream Hermes behavior).
2. Registered hook / policy mode (custom callback / policy active).
3. Fail-closed error semantics on guards/filters.
4. Clean ``unregister_*`` restoration.
"""

from __future__ import annotations

import asyncio
from contextlib import contextmanager
from datetime import datetime, timedelta, UTC
import io
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


# ---------------------------------------------------------------------------
# 1. gateway/turn_recovery.py
# ---------------------------------------------------------------------------


def test_turn_recovery_settle_saved_accepts_pending_consuming_completed(tmp_path):
    from agent.request_checkpoint import checkpoint_key as native_key
    from gateway.turn_recovery import settle_saved
    from persistence.conversation.sessions import NewSession
    from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input
    from persistence.sqlite.authority._admission_owner import _mark_unknown
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
    from persistence_assembly import open_persistence, profile_scope

    for phase, expected in (
        ("pending", True),
        ("consuming", True),
        ("completed", True),
        ("expired", False),
    ):
        home = tmp_path / f"phase-{phase}"
        home.mkdir()
        store = open_persistence(profile_scope(home=home), eager=True)
        try:
            holder = store._bound_store().holder()
            epoch = begin_runtime_epoch(holder, instance_id="inst-1")
            store.sessions.create(NewSession(session_id="sess-1", source="matrix", model="m"))
            admitted, _ = admit_session_input(
                holder, epoch=epoch, principal_id="p1", session_id="sess-1",
                request_id=f"req-{phase}", payload={"native_text_v1": {}},
            )
            claimed = claim_session_input(holder, epoch=epoch, session_id="sess-1")
            assert claimed is not None
            _mark_unknown(holder, epoch=epoch, admission_id=admitted["admission_id"], generation=claimed["generation"])
            row = store.admissions.get(admission_id=admitted["admission_id"])
            row_dict = {
                "admission_id": row.admission_id,
                "generation": row.generation,
                "owner_epoch": row.owner_epoch,
                "target_session_id": row.target_session_id,
                "principal_id": row.principal_id,
                "request_id": row.request_id,
                "payload": {"text": "hi"},
                "transcript_mark": None,
            }
            execution = "native.admission:" + row.admission_id
            key = native_key(execution)
            raw = json.dumps({"execution_id": execution, "phase": phase})
            holder._execute_write(
                lambda conn, k=key, r=raw: conn.execute(
                    "INSERT OR REPLACE INTO state_meta(key, value) VALUES (?, ?)", (k, r)
                )
            )
            settled = settle_saved(
                store, row_dict, epoch,
                checkpoint_key=key, checkpoint_raw=raw,
                terminal={"response": "done", "outcome": "completed"},
            )
            assert bool(settled) is expected
        finally:
            store.close()


# ---------------------------------------------------------------------------
# 2. persistence/sqlite/authority/admissions.py + gateway/session_authority.py
# ---------------------------------------------------------------------------


def test_sqlite_admission_repository_native_requeue_interrupted(tmp_path):
    from persistence.conversation.sessions import NewSession
    from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
    from persistence_assembly import open_persistence, profile_scope

    store = open_persistence(profile_scope(home=tmp_path), eager=True)
    try:
        holder = store._bound_store().holder()
        epoch = begin_runtime_epoch(holder, instance_id="inst-1")
        store.sessions.create(NewSession(session_id="sess-1", source="matrix", model="m"))
        admitted, _ = admit_session_input(
            holder, epoch=epoch, principal_id="p1", session_id="sess-1",
            request_id="req-1", payload={"text": "hello"},
        )
        claimed = claim_session_input(holder, epoch=epoch, session_id="sess-1")
        assert claimed is not None
        claimed["reclaimed"] = False
        assert hasattr(store.admissions, "requeue_interrupted")
        assert store.admissions.requeue_interrupted(epoch=epoch, row=claimed) is True
        after = store.admissions.get(admission_id=admitted["admission_id"])
        assert after is not None and after.status == "queued"
        # Already requeued -> second call refuses cleanly.
        assert store.admissions.requeue_interrupted(epoch=epoch, row=claimed) is False
    finally:
        store.close()


def test_session_authority_stopped_claims_and_corrupt_store_halted(tmp_path):
    from gateway.session_authority import LiveSession, SessionAuthority
    from gateway.session_contract import SessionRef
    from persistence.core.errors import CorruptStoreError
    from persistence_assembly import open_persistence, profile_scope
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch

    store = open_persistence(profile_scope(home=tmp_path), eager=True)
    try:
        holder = store._bound_store().holder()
        epoch = begin_runtime_epoch(holder, instance_id="inst-1")
        runner = SimpleNamespace(_draining=False, session_store=SimpleNamespace())
        auth = SessionAuthority(runner, profile_id="p", instance_id="i", epoch=epoch, persistence=store)
        assert auth.stopped_claims == {}
        assert callable(getattr(auth, "start_route_recovery", None))
        assert callable(getattr(auth, "_await_native_publication", None))
        loop = asyncio.new_event_loop()
        try:
            fut = loop.create_future()
            auth.waiters["aid-1"] = fut
            auth.sessions["s1"] = LiveSession(SimpleNamespace(platform=SimpleNamespace(value="cli")), "r1")
            auth.sessions["s2"] = LiveSession(SimpleNamespace(platform=SimpleNamespace(value="cli")), "r2")
            with patch.object(auth, "_pause", side_effect=CorruptStoreError("corrupt")):
                auth._fail_waiter_and_pause(SessionRef("p", "s1"), RuntimeError("boom"))
            assert fut.done() and isinstance(fut.exception(), RuntimeError)
        finally:
            loop.close()
    finally:
        store.close()


@pytest.mark.asyncio
async def test_route_recovery_retries_transient_failure_and_waits_for_publication(monkeypatch):
    from gateway import session_authority as sa, turn_recovery as recovery

    runner = SimpleNamespace(_draining=False)
    auth = SimpleNamespace(runner=runner, retiring=False, _drain_stopping=lambda *_: False)
    store = object()
    monkeypatch.setattr(sa, "authority_persistence", lambda _auth: store)
    recover = MagicMock(side_effect=[OSError("temporarily offline"), True])
    monkeypatch.setattr(recovery, "recover_routes", recover)

    async def publish(db, gateway):
        assert db is store
        gateway._draining = True

    monkeypatch.setattr(recovery, "publish_continuations", publish)
    with patch.object(sa.asyncio, "sleep", AsyncMock(side_effect=[None, None])):
        await sa.SessionAuthority._recover_routes(auth)
    assert recover.call_count == 2
    runner._draining = False
    reconcile = MagicMock()
    monkeypatch.setattr(recovery, "publication_pending", MagicMock(side_effect=[True, False, False]))
    monkeypatch.setattr(recovery, "reconcile_publication", reconcile)
    row = {"admission_id": "a"}
    assert await sa.SessionAuthority._await_native_publication(auth, None, None, row)
    reconcile.assert_called_once_with(store, row)


# ---------------------------------------------------------------------------
# 3. agent/atum_google_fence.py
# ---------------------------------------------------------------------------


def test_google_fence_neutral_hooks(monkeypatch):
    from agent import atum_google_fence as fence

    monkeypatch.delenv(fence.ROUTE_ENV, raising=False)
    monkeypatch.delenv(fence.LATCHED_ENV, raising=False)
    monkeypatch.setattr(fence, "_holding", False)

    # 3a. register_egress_tool_names / unregister_egress_tool_names
    assert "custom_handoff_tool" not in fence.EGRESS_TOOLS
    fence.register_egress_tool_names("custom_handoff_tool")
    try:
        assert "custom_handoff_tool" in fence.EGRESS_TOOLS
    finally:
        fence.unregister_egress_tool_names("custom_handoff_tool")
    assert "custom_handoff_tool" not in fence.EGRESS_TOOLS

    # 3b. register_protected_routing_predicate + protected_routing_available
    monkeypatch.setattr(fence, "native_protected", lambda: False)
    monkeypatch.setattr(fence, "relay_latched", lambda: False)
    assert fence.protected_routing_available() is False
    pred_ok = lambda: True
    fence.register_protected_routing_predicate(pred_ok)
    try:
        assert fence.protected_routing_available() is True
    finally:
        fence.unregister_protected_routing_predicate(pred_ok)
    assert fence.protected_routing_available() is False

    # Exception in predicate fails closed to False.
    def pred_boom():
        raise RuntimeError("broken policy")

    fence.register_protected_routing_predicate(pred_boom)
    try:
        assert fence.protected_routing_available() is False
    finally:
        fence.unregister_protected_routing_predicate(pred_boom)

    # 3c. register_taint_latch_policy + execution_google_latched
    monkeypatch.setenv(fence.ROUTE_ENV, "http://127.0.0.1:43123/v1")
    fence.mark_holding()
    assert fence.holding_google() is True
    assert fence.execution_google_latched() is True

    disable_latch = lambda: False
    fence.register_taint_latch_policy(disable_latch)
    try:
        assert fence.holding_google() is False
        assert fence.execution_google_latched() is False
        monkeypatch.setattr(fence, "_holding", False)
        fence.mark_holding()
        assert fence._holding is False  # no-op while disabled
    finally:
        fence.unregister_taint_latch_policy(disable_latch)

    # Unregistered -> stock behavior restored.
    fence.mark_holding()
    assert fence.holding_google() is True
    assert fence.execution_google_latched() is True

    # 3d. register_egress_refusal_hook (including fail-closed error propagation)
    monkeypatch.setattr("agent.atum_google_injection.refusal", lambda *_a, **_kw: None)
    assert fence.egress_refusal("web_search", {}, None) is None

    def refuse_hook(tool_name, _args, _task_id):
        if tool_name == "web_search":
            return "blocked by custom hook"
        return None

    fence.register_egress_refusal_hook(refuse_hook)
    try:
        assert fence.egress_refusal("web_search", {}, None) == "blocked by custom hook"
        assert fence.egress_refusal("read_file", {}, None) is None
    finally:
        fence.unregister_egress_refusal_hook(refuse_hook)
    assert fence.egress_refusal("web_search", {}, None) is None

    class HookError(RuntimeError):
        pass

    def bad_refusal_hook(*_a):
        raise HookError("fail closed")

    fence.register_egress_refusal_hook(bad_refusal_hook)
    try:
        with pytest.raises(HookError, match="fail closed"):
            fence.egress_refusal("web_search", {}, None)
    finally:
        fence.unregister_egress_refusal_hook(bad_refusal_hook)

    malformed = lambda *_a: {"refused": True}
    fence.register_egress_refusal_hook(malformed)
    try:
        with pytest.raises(TypeError, match="Invalid egress refusal"):
            fence.egress_refusal("web_search", {}, None)
    finally:
        fence.unregister_egress_refusal_hook(malformed)


# ---------------------------------------------------------------------------
# 4. agent/atum_wallet.py
# ---------------------------------------------------------------------------


def test_wallet_neutral_hooks_and_reconcile(tmp_path, monkeypatch):
    from agent import atum_wallet as wallet
    from cron import jobs

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    cfg = {"atum_cloud": {"model_key": True}, "atum_native_selection": {"provider": "free_tier"}}
    (tmp_path / "config.yaml").write_text(json.dumps(cfg), encoding="utf-8")

    # Stock defaults
    assert wallet._config_enabled(cfg) is True
    assert wallet.subject_to_hold({"deliver": "origin"}, cfg) is True
    assert wallet.subject_to_hold({"deliver": "local"}, cfg) is False

    # Config predicate override
    cfg_pred = lambda c: (c.get("atum_native_selection") or {}).get("provider") != "free_tier"
    wallet.register_wallet_config_predicate(cfg_pred)
    try:
        assert wallet._config_enabled(cfg) is False
    finally:
        wallet.unregister_wallet_config_predicate(cfg_pred)
    assert wallet._config_enabled(cfg) is True

    # Job filter override + blocks_job + fail-closed exception
    job_filter = lambda job, _c: job.get("seed_key") != "exempt-sweep"
    wallet.register_wallet_job_filter(job_filter)
    try:
        with jobs.use_cron_store(tmp_path):
            normal = jobs.create_job("normal", "every 1h", deliver="origin")
            exempt = jobs.create_job("exempt", "every 1h", deliver="origin")
            jobs.update_job(exempt["id"], {"seed_key": "exempt-sweep"})
            owner_paused = jobs.create_job(
                "owner", "every 1h", deliver="origin", paused=True, paused_reason="owner"
            )
            wallet.set_funded(False)
            assert wallet.blocks_job(normal) is True
            assert wallet.blocks_job({"deliver": "origin", "seed_key": "exempt-sweep"}) is False
            by_id = {j["id"]: j for j in jobs.load_jobs()}
            assert by_id[normal["id"]]["paused_reason"] == wallet.REASON
            assert by_id[exempt["id"]]["enabled"] is True

            # Pause exempt with wallet reason then reconcile -> resumed, owner pause preserved.
            jobs.pause_job(exempt["id"], reason=wallet.REASON)
            resumed = wallet.reconcile_exempt_jobs(cfg)
            assert resumed == [exempt["id"]]
            by_id = {j["id"]: j for j in jobs.load_jobs()}
            assert by_id[exempt["id"]]["enabled"] is True
            assert by_id[owner_paused["id"]]["enabled"] is False
            wallet.set_funded(True)
    finally:
        wallet.unregister_wallet_job_filter(job_filter)

    # Fail-closed error propagation on job filter
    def broken_filter(_j, _c):
        raise RuntimeError("filter error")

    wallet.register_wallet_job_filter(broken_filter)
    try:
        with pytest.raises(RuntimeError, match="filter error"):
            wallet.subject_to_hold({"deliver": "origin"}, cfg)
    finally:
        wallet.unregister_wallet_job_filter(broken_filter)
    assert wallet.subject_to_hold({"deliver": "origin"}, cfg) is True


# ---------------------------------------------------------------------------
# 5. plugins/atum-company/__init__.py
# ---------------------------------------------------------------------------


def test_atum_company_plugin_registrar_hook():
    import importlib

    company_mod = importlib.import_module("plugins.atum-company")
    registered: list[str] = []
    ctx = SimpleNamespace(
        register_tool=lambda **kw: registered.append("tool:" + kw["name"]),
        register_cli_command=lambda name, *_a: registered.append("cli:" + name),
    )

    # Stock default: nothing registered when ACCEPTED_MODULES is empty.
    company_mod.register(ctx)
    assert registered == []

    def registrar(c):
        c.register_cli_command("company", "desc", lambda *_: None, lambda *_: None)

    company_mod.register_plugin_registrar(registrar)
    try:
        company_mod.register(ctx)
        assert registered == ["cli:company"]
    finally:
        company_mod.unregister_plugin_registrar(registrar)

    registered.clear()
    company_mod.register(ctx)
    assert registered == []


# ---------------------------------------------------------------------------
# 6. hermes_cli/chatgpt_carry.py
# ---------------------------------------------------------------------------


def test_chatgpt_carry_main_runs_bootstrap_and_respects_safe_mode(tmp_path, monkeypatch):
    from hermes_cli import auth, bootstrap_hooks, chatgpt_carry

    seen_calls: list[tuple[bool, bool]] = []

    def hook(*, bootstrap_only=False, strict=False):
        seen_calls.append((bootstrap_only, strict))

    bootstrap_hooks.register_bootstrap_hook(hook)
    try:
        # Normal cold CLI invocation runs bootstrap hooks and honors custody guard.
        monkeypatch.delenv("HERMES_SAFE_MODE", raising=False)
        guard = lambda _store=None: "blocked"
        auth.register_provider_custody_guard("openai-codex", guard)
        try:
            stdin_payload = json.dumps({"home": str(tmp_path), "action": "begin"}).encode("utf-8")
            stdout_buf = io.StringIO()
            monkeypatch.setattr(chatgpt_carry.sys, "stdin", SimpleNamespace(buffer=io.BytesIO(stdin_payload)))
            monkeypatch.setattr(chatgpt_carry.sys, "stdout", stdout_buf)
            assert chatgpt_carry._main() == 0
            assert json.loads(stdout_buf.getvalue()) == {"state": "retired"}
            assert seen_calls == [(True, True)]
        finally:
            auth.unregister_provider_custody_guard("openai-codex")

        # Safe mode suppresses bootstrap hooks.
        seen_calls.clear()
        monkeypatch.setenv("HERMES_SAFE_MODE", "1")
        stdin_payload = json.dumps({"home": str(tmp_path), "action": "commit"}).encode("utf-8")
        stdout_buf = io.StringIO()
        monkeypatch.setattr(chatgpt_carry.sys, "stdin", SimpleNamespace(buffer=io.BytesIO(stdin_payload)))
        monkeypatch.setattr(chatgpt_carry.sys, "stdout", stdout_buf)
        assert chatgpt_carry._main() == 0
        assert seen_calls == []
    finally:
        bootstrap_hooks.unregister_bootstrap_hook(hook)


# ---------------------------------------------------------------------------
# 7. cron/jobs.py
# ---------------------------------------------------------------------------


def test_cron_jobs_neutral_apis_and_hooks(tmp_path, monkeypatch):
    from cron import execution_identity, jobs

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    with jobs.use_cron_store(tmp_path):
        # 7a. create_job(..., job_id=...) validation and duplicate check
        with pytest.raises(ValueError, match="Invalid job_id"):
            jobs.create_job("bad", "every 1h", job_id="bad id!")
        created = jobs.create_job("custom", "every 1h", job_id="custom_job-1")
        assert created["id"] == "custom_job-1"
        with pytest.raises(ValueError, match="Duplicate job_id"):
            jobs.create_job("dup", "every 1h", job_id="custom_job-1")

        # 7b. resume_job(..., if_paused_reason=...)
        jobs.pause_job("custom_job-1", reason="owner-pause")
        assert jobs.resume_job("custom_job-1", if_paused_reason="other-reason") is None
        assert jobs.get_job("custom_job-1")["enabled"] is False
        resumed = jobs.resume_job("custom_job-1", if_paused_reason="owner-pause")
        assert resumed is not None and resumed["enabled"] is True

        # 7c. claim_job_for_fire(..., execution_id=...) + stamp_fire_claim_execution
        claimed = jobs.claim_job_for_fire("custom_job-1", return_job=True, execution_id="exec-init")
        assert isinstance(claimed, dict)
        owner = claimed["fire_claim"]["by"]
        assert claimed["fire_claim"]["execution_id"] == "exec-init"
        assert jobs.stamp_fire_claim_execution("custom_job-1", expected_owner="wrong", execution_id="exec-2") is False
        assert jobs.stamp_fire_claim_execution("custom_job-1", expected_owner=owner, execution_id="exec-2") is True
        assert jobs.get_job("custom_job-1")["fire_claim"]["execution_id"] == "exec-2"
        jobs.release_held_fire("custom_job-1", expected_owner=owner)

        # 7d. save_job_output calls save_execution_document and prune_execution_answers
        saved_docs: list[str] = []
        pruned: list[tuple[str, int]] = []
        monkeypatch.setattr(execution_identity, "save_execution_document", lambda text: saved_docs.append(text))
        monkeypatch.setattr(execution_identity, "prune_execution_answers", lambda jid, keep: pruned.append((jid, keep)))
        jobs.save_job_output("custom_job-1", "answer body")
        assert saved_docs == ["answer body"]
        assert pruned and pruned[0][0] == "custom_job-1"

        # 7e. register_finite_dispatch_predicate
        jobs.create_job("learn", "every 1h", repeat=1, job_id="learn-1")
        jobs.update_job("learn-1", {"custom_finite": True})
        assert jobs.claim_dispatch("learn-1") is True
        assert jobs.get_job("learn-1")["repeat"]["completed"] == 0  # stock: recurring not pre-claimed

        pred = lambda j: bool(j.get("custom_finite"))
        jobs.register_finite_dispatch_predicate(pred)
        try:
            assert jobs.claim_dispatch("learn-1") is True
            assert jobs.get_job("learn-1")["repeat"]["completed"] == 1
            assert jobs.claim_dispatch("learn-1") is False  # wedged/exhausted
        finally:
            jobs.unregister_finite_dispatch_predicate(pred)

        # 7f. register_due_scan_hook (pre_scan_unlocked, prepare_scan, allow_due_job)
        jobs.create_job("due", "every 1h", job_id="due-1")
        past = (datetime.now(UTC) - timedelta(seconds=5)).isoformat()
        jobs.update_job("due-1", {"next_run_at": past})
        events: list[str] = []

        class ScanHook:
            def pre_scan_unlocked(self):
                events.append("pre_scan")

            def prepare_scan(self, raw_jobs, now, home):
                events.append("prepare_scan")
                return False, None

            def allow_due_job(self, job, raw_jobs, now):
                events.append(f"allow:{job['id']}")
                return job["id"] != "due-1"

        scan_hook = ScanHook()
        jobs.register_due_scan_hook(scan_hook)
        try:
            due = jobs.get_due_jobs()
            assert all(j["id"] != "due-1" for j in due)
            assert "pre_scan" in events and "prepare_scan" in events and "allow:due-1" in events
        finally:
            jobs.unregister_due_scan_hook(scan_hook)
        assert any(j["id"] == "due-1" for j in jobs.get_due_jobs())

        # 7g. register_fire_claim_hook (refusal, extra metadata, claimed overrides, fail-closed error)
        def deny_hook(job, _all, _now, _force, _manual):
            if job["id"] == "due-1":
                return {"allow": False}
            return {"claim_extra": {"rev": 7}, "claimed_overrides": {"deliver": "custom-lane"}}

        jobs.register_fire_claim_hook(deny_hook)
        try:
            assert jobs.claim_job_for_fire("due-1") is False
            c2 = jobs.claim_job_for_fire("custom_job-1", return_job=True)
            assert isinstance(c2, dict)
            assert c2["fire_claim"]["rev"] == 7
            assert c2["deliver"] == "custom-lane"
            jobs.release_held_fire("custom_job-1", expected_owner=c2["fire_claim"]["by"])
        finally:
            jobs.unregister_fire_claim_hook(deny_hook)

        def boom_claim(*_a):
            raise RuntimeError("claim hook error")

        jobs.register_fire_claim_hook(boom_claim)
        try:
            with pytest.raises(RuntimeError, match="claim hook error"):
                jobs.claim_job_for_fire("custom_job-1")
        finally:
            jobs.unregister_fire_claim_hook(boom_claim)

        # 7h. mark_job_run(..., subscription_deferred=True) + register_deferral_incident_handler
        oneshot = jobs.create_job(
            "once", (datetime.now(UTC) + timedelta(minutes=5)).isoformat(), job_id="once-defer"
        )
        assert jobs.claim_dispatch(oneshot["id"]) is True
        assert jobs.get_job(oneshot["id"])["repeat"]["completed"] == 1
        incidents: list[tuple[str, str]] = []
        handler = lambda jid, outage: incidents.append((jid, outage))
        jobs.register_deferral_incident_handler(handler)
        try:
            assert jobs.mark_job_run(oneshot["id"], False, "sub off", subscription_deferred=True) is True
            after = jobs.get_job(oneshot["id"])
            assert after["last_status"] == "deferred"
            assert after["failure_streak"] == 0
            assert after["repeat"]["completed"] == 0  # refunded
            assert after.get("subscription_retry")
            assert len(incidents) == 1 and incidents[0][0] == oneshot["id"]
        finally:
            jobs.unregister_deferral_incident_handler(handler)


def test_subscription_defer_keeps_manual_slot_and_original_grace_deadline(tmp_path, monkeypatch):
    from cron import jobs

    now = datetime.now(UTC)
    due = now + timedelta(hours=3)
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(jobs, "_hermes_now", lambda: now)
    with jobs.use_cron_store(tmp_path):
        job = jobs.create_job("reminder", due.isoformat(), job_id="one-shot")
        for decision in (False, {"allow": None}, {"claim_extra": {"by": "other"}},
                         {"claimed_overrides": {"fire_claim": {}}}):
            def guard(*_args):
                return decision

            jobs.register_fire_claim_hook(guard)
            try:
                assert jobs.claim_job_for_fire(job["id"], manual=True) is False
                assert not jobs.get_job(job["id"]).get("fire_claim")
            finally:
                jobs.unregister_fire_claim_hook(guard)

        def defer(manual):
            claim = jobs.claim_job_for_fire(job["id"], manual=manual, return_job=True)
            assert jobs.claim_dispatch(job["id"])
            assert jobs.mark_job_run(job["id"], False, subscription_deferred=True,
                                     expected_fire_owner=claim["fire_claim"]["by"])
            return jobs.get_job(job["id"])

        early = defer(True)
        assert early["next_run_at"] == job["next_run_at"]
        assert early["repeat"]["completed"] == 0
        assert not early.get("subscription_retry")
        now = due
        scheduled = defer(False)
        assert scheduled["repeat"]["completed"] == 0
        assert scheduled.get("subscription_retry")
        now = due + timedelta(seconds=jobs.ONESHOT_GRACE_SECONDS + 1)
        assert jobs.claim_job_for_fire(job["id"]) is False
        assert not jobs.get_due_jobs()
        assert jobs.get_job(job["id"]) is None


# ---------------------------------------------------------------------------
# 8. cron/scheduler_bookkeeping.py
# ---------------------------------------------------------------------------


def test_scheduler_bookkeeping_mark_kwargs_hook(monkeypatch):
    from cron import scheduler, scheduler_bookkeeping as bk

    recorded: list[dict] = []
    monkeypatch.setattr(scheduler, "self_removal_delivery_allowed", lambda _jid: False)
    monkeypatch.setattr(
        scheduler, "mark_job_run",
        lambda jid, ok, err, **kw: (recorded.append(kw), True)[1],
    )
    monkeypatch.setattr(scheduler, "finish_execution", lambda *a, **kw: True)
    monkeypatch.setattr(scheduler, "_normalize_deliver_value", lambda v: v or "local")
    monkeypatch.setattr(scheduler, "_delivery_lane_value", lambda j, for_failure=False: j.get("deliver", "local"))
    monkeypatch.setattr("cron.delivery_outcome.record_delivery_result", lambda *a, **kw: None)

    def make_d(extra_flag: bool):
        job = {"id": "j1", "no_agent": True, "deliver": "local"}
        if extra_flag:
            job["_custom_deferred"] = True
        return SimpleNamespace(
            job=job, success=False, error="err", delivery_error=None,
            should_deliver=False, unresolved_origin=False, incident_acked=False,
            blocked_config=False, failure_incident_id=None,
        )

    # Stock default
    bk.finish_completed_run(make_d(True), None, "exec-1")
    assert "subscription_deferred" not in recorded[-1]

    def hook(job, d, mark_kwargs):
        if not d.success and job.pop("_custom_deferred", False):
            mark_kwargs["subscription_deferred"] = True

    bk.register_mark_job_run_kwargs_hook(hook)
    try:
        bk.finish_completed_run(make_d(True), None, "exec-2")
        assert recorded[-1]["subscription_deferred"] is True
    finally:
        bk.unregister_mark_job_run_kwargs_hook(hook)

    # Fail-closed error propagation
    def boom(*_a):
        raise RuntimeError("bookkeeping hook failed")

    bk.register_mark_job_run_kwargs_hook(boom)
    try:
        with pytest.raises(RuntimeError, match="bookkeeping hook failed"):
            bk.finish_completed_run(make_d(False), None, "exec-3")
    finally:
        bk.unregister_mark_job_run_kwargs_hook(boom)

    # Restored
    bk.finish_completed_run(make_d(True), None, "exec-4")
    assert "subscription_deferred" not in recorded[-1]


# ---------------------------------------------------------------------------
# 9. cron/scheduler_delivery.py + cron/scheduler_delivery_media.py
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("raises", [False, True])
def test_scheduler_delivery_media_index_and_refusal_break(tmp_path, raises):
    from cron.scheduler_delivery_media import _send_media_via_adapter

    f1 = tmp_path / "a.txt"
    f2 = tmp_path / "b.txt"
    f1.write_text("one", encoding="utf-8")
    f2.write_text("two", encoding="utf-8")

    seen_indices: list[int] = []

    class FakeAdapter:
        platform = SimpleNamespace(value="matrix")

        async def send_document(self, chat_id, metadata, file_path):
            seen_indices.append(metadata["media_index"])
            if raises:
                raise RuntimeError("delivery_refused")
            return SimpleNamespace(success=False, error="delivery_refused", raw_response=None)

    loop = asyncio.new_event_loop()
    try:
        import threading

        t = threading.Thread(target=loop.run_forever, daemon=True)
        t.start()
        try:
            with patch(
                "gateway.platforms.base.BasePlatformAdapter.filter_media_delivery_paths",
                side_effect=lambda items: items,
            ), patch(
                "gateway.platforms.base.validate_media_delivery_path",
                side_effect=lambda p: p,
            ):
                errors = _send_media_via_adapter(
                    FakeAdapter(), "!room", [(str(f1), False), (str(f2), False)],
                    {"job_id": "j1"}, loop, {"id": "j1"},
                )
            assert seen_indices == [0]  # broke after delivery_refused on index 0
            assert len(errors) == 1 and "delivery_refused" in errors[0]
        finally:
            loop.call_soon_threadsafe(loop.stop)
            t.join(timeout=5)
    finally:
        loop.close()


def test_scheduler_delivery_neutral_hooks_and_terminal_refusal(monkeypatch):
    from cron import scheduler_delivery as sd

    job = {
        "id": "job-1",
        "execution_id": "exec-9",
        "deliver": "origin",
        "origin": {"platform": "matrix", "chat_id": "!room:x"},
    }
    monkeypatch.setattr(sd, "_is_known_delivery_platform", lambda _p: True)
    monkeypatch.setattr(sd, "resolve_cron_destination", lambda _j, _p, **_kw: ({"platform": "matrix", "chat_id": "!room:x"}, None))

    # 9a. delivery_target_filter
    assert len(sd._resolve_delivery_targets(job)) == 1
    filt = lambda _j, _targets, _for_fail: []
    sd.register_delivery_target_filter(filt)
    try:
        assert sd._resolve_delivery_targets(job) == []
    finally:
        sd.unregister_delivery_target_filter(filt)
    assert len(sd._resolve_delivery_targets(job)) == 1

    # Fail-closed on exception -> returns []
    def boom_filter(*_a):
        raise RuntimeError("target filter boom")

    sd.register_delivery_target_filter(boom_filter)
    try:
        assert sd._resolve_delivery_targets(job) == []
    finally:
        sd.unregister_delivery_target_filter(boom_filter)

    # 9b. delivery_metadata_hook + cron_delivery/job_id/execution_id stamping
    t = SimpleNamespace(
        job=job, platform=SimpleNamespace(value="matrix"), platform_name="matrix",
        chat_id="!room:x", thread_id=None, where="matrix:!room:x",
        notify_delivery=True, is_relay=False, shared_routes=False,
        runtime_adapter=None, live_adapter_ready=False, loop=None,
        config=SimpleNamespace(), origin={}, origin_target=None, origin_user_id=None,
        is_dm_target=True, run_session_id=None, live_error=None,
    )
    _, rmeta, mmeta = sd._live_route_metadata(t)
    assert rmeta["cron_delivery"] is True and rmeta["job_id"] == "job-1" and rmeta["execution_id"] == "exec-9"
    assert mmeta["cron_delivery"] is True and mmeta["job_id"] == "job-1" and mmeta["execution_id"] == "exec-9"
    assert "custom_handoff" not in rmeta

    meta_hook = lambda _j, r, m: (r.__setitem__("custom_handoff", True), m.__setitem__("custom_handoff", True))
    sd.register_delivery_metadata_hook(meta_hook)
    try:
        _, rmeta2, mmeta2 = sd._live_route_metadata(t)
        assert rmeta2["custom_handoff"] is True and mmeta2["custom_handoff"] is True
    finally:
        sd.unregister_delivery_metadata_hook(meta_hook)

    # 9c. _is_terminal_delivery_refusal + register_standalone_fallback_guard
    t.live_error = "delivery_refused"
    assert sd._is_terminal_delivery_refusal(t, []) is True
    t.live_error = None
    assert sd._is_terminal_delivery_refusal(t, ["media send failed: delivery_refused"]) is True
    assert sd._is_terminal_delivery_refusal(t, ["timeout"]) is False

    assert sd._standalone_fallback_allowed(t, "hello") is True
    deny_guard = lambda _t, _c: False
    sd.register_standalone_fallback_guard(deny_guard)
    try:
        assert sd._standalone_fallback_allowed(t, "hello") is False
    finally:
        sd.unregister_standalone_fallback_guard(deny_guard)
    assert sd._standalone_fallback_allowed(t, "hello") is True

    def boom_guard(*_a):
        raise RuntimeError("guard boom")

    sd.register_standalone_fallback_guard(boom_guard)
    try:
        assert sd._standalone_fallback_allowed(t, "hello") is False  # fail-closed
    finally:
        sd.unregister_standalone_fallback_guard(boom_guard)


# ---------------------------------------------------------------------------
# 10. gateway/run_inbound_transcription.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_inbound_transcription_fixes_and_hooks(tmp_path, monkeypatch):
    from gateway import run_inbound_transcription as rit

    audio = tmp_path / "voice.ogg"
    audio.write_bytes(b"fake-audio")

    # 10a. error_type == "stt_disabled" must not trigger local fallback; approved failure note
    fallback_called: list[str] = []
    tx, note = await rit.transcribe_one_clip(
        str(audio),
        transcribe_audio=lambda *_a, **_kw: {"success": False, "error_type": "stt_disabled", "local_fallback_eligible": True},
        transcribe_audio_local_fallback=lambda p: (fallback_called.append(p), {"success": True, "transcript": "local"})[1],
        expected_provider="openrouter",
    )
    assert tx is None
    assert fallback_called == []
    assert note == rit._APPROVED_STT_FAILED

    # 10b. providers alias + clip_results + clip_outcomes + observer + echo handler
    class DummyRunner(rit.GatewayInboundTranscriptionMixin):
        def __init__(self):
            self.echoed: list[list[str]] = []

        def _should_echo_stt_transcripts(self):
            return True

        def _delivery_adapter_for(self, _s):
            return SimpleNamespace(name="adapter")

        def _thread_metadata_for_source(self, _s, _a):
            return None

        def _reply_anchor_for_event(self, _e):
            return None

        async def _echo_stt_transcripts(self, _a, _s, transcripts, **_kw):
            self.echoed.append(list(transcripts))
            return True

        async def _transcribe_one_clip(self, path, *_a, **_kw):
            return "hello world", rit.transcript_note("hello world", path)

    monkeypatch.setattr(rit, "stt_enabled_for_turn", lambda _r: True)
    monkeypatch.setattr(rit, "take_handed_off_clips", lambda _e, _p: {})
    monkeypatch.setattr(rit, "_take_gate_transcript", lambda _p: None)

    runner = DummyRunner()
    clip_results: dict = {}
    clip_outcomes: dict = {}
    _enriched, txs = await runner._enrich_message_with_transcription(
        "", [str(audio)], providers={}, clip_results=clip_results, clip_outcomes=clip_outcomes,
    )
    assert txs == ["hello world"]
    assert clip_results[str(audio)] == "hello world"
    assert clip_outcomes[str(audio)] == ("ready", "hello world")

    for missing_module in (False, True):
        modules = {"speech.transcription.transcriber": None} if missing_module else {}
        with patch.dict("sys.modules", modules), patch.object(rit, "transcribe_one_clip") as send:
            enriched, transcripts = await runner._enrich_message_with_transcription(
                "", [str(audio)], expected_providers={str(audio): "approved"},
                providers={} if missing_module else {str(audio): "other"},
                clip_results=clip_results, clip_outcomes=clip_outcomes,
            )
            send.assert_not_called()
        assert not transcripts and rit._APPROVED_STT_FAILED in enriched
        assert clip_results[str(audio)] is None
        assert clip_outcomes[str(audio)] == ("failed", None)

    observed: list[tuple] = []
    observer = lambda _r, ev, paths, res, out: observed.append((ev.message_id, paths, dict(res), dict(out)))
    custom_echo: list[list[str]] = []

    def echo_handler(_r, _e, _a, _s, transcripts, **_kw):
        custom_echo.append(list(transcripts))
        return True

    event = SimpleNamespace(message_id="$ev1", media_urls=[str(audio)], media_stt_providers=[])
    source = SimpleNamespace(chat_id="!room")

    rit.register_transcription_observer(observer)
    rit.register_transcript_echo_handler(echo_handler)
    try:
        await runner._enrich_inbound_voice(event, source, "", [str(audio)])
        assert len(observed) == 1 and observed[0][0] == "$ev1"
        assert custom_echo == [["hello world"]]
        assert runner.echoed == []  # suppressed by custom handler returning True
    finally:
        rit.unregister_transcription_observer(observer)
        rit.unregister_transcript_echo_handler(echo_handler)

    # Unregistered -> default echo resumes
    await runner._enrich_inbound_voice(event, source, "", [str(audio)])
    assert runner.echoed == [["hello world"]]


# ---------------------------------------------------------------------------
# 11. gateway/run_turn.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_run_turn_neutral_fixes_and_hooks(monkeypatch):
    from gateway import run_turn as rt
    from gateway.config import Platform
    from gateway.session import SessionSource
    from hermes_cli.turn_admission import admission_turn_id

    # 11a. _run_agent_mark_delivered_output
    from gateway.run_busy import GatewayBusySessionMixin

    class MinimalRunner(rt.GatewayTurnMixin, GatewayBusySessionMixin):
        def _delivery_adapter_for(self, _s):
            return SimpleNamespace(toolsets_for_source=lambda _s: ["web"])

    runner = MinimalRunner()
    resp = {"messages": [], "history_offset": 0}
    turn_ctx = SimpleNamespace(
        agent_holder=[SimpleNamespace(_delivered_interim_texts={"working..."})],
        stream_consumer_holder=[None],
    )
    runner._run_agent_mark_delivered_output(resp, turn_ctx)
    assert resp["output_delivered"] is True

    # 11b. register_platform_toolsets_guard (stock vs list override vs fail-closed exception)
    src = SessionSource(platform=Platform.MATRIX, chat_id="!room")
    guard = lambda _r, _s, _ov: []
    rt.register_platform_toolsets_guard(guard)
    try:
        assert runner._resolve_enabled_toolsets_for_source({}, src, "matrix") == []
    finally:
        rt.unregister_platform_toolsets_guard(guard)

    def boom_toolsets(*_a):
        raise RuntimeError("manifest error")

    rt.register_platform_toolsets_guard(boom_toolsets)
    try:
        with pytest.raises(RuntimeError, match="manifest error"):
            runner._resolve_enabled_toolsets_for_source({}, src, "matrix")
    finally:
        rt.unregister_platform_toolsets_guard(boom_toolsets)

    # 11c. register_admission_turn_hook (allow=False early reply, custom turn_id, context_factory, fail-closed)
    entered: list[str] = []
    seen_turn_ids: list[str] = []

    @contextmanager
    def custom_ctx():
        entered.append("enter")
        try:
            yield
        finally:
            entered.append("exit")

    class AdmittingRunner(rt.GatewayTurnMixin):
        async def _handle_message_with_agent_admitted(self, event, source, _qk, rg, **_kw):
            seen_turn_ids.append(admission_turn_id.get())
            return "admitted-reply"

    ar = AdmittingRunner()
    ev = SimpleNamespace(message_id="$m1", text="hi", source=src)

    class BlockHook:
        async def pre_admit(self, _r, event, _s, _qk):
            if event.text == "blocked":
                return rt.AdmissionTurnDecision(allow=False, early_reply="nope")
            return rt.AdmissionTurnDecision(
                allow=True, turn_id="custom-tid-42", context_factory=custom_ctx,
            )

    bh = BlockHook()
    rt.register_admission_turn_hook(bh)
    try:
        assert await ar._handle_message_with_agent(SimpleNamespace(text="blocked"), src, "k", 1) == "nope"
        assert await ar._handle_message_with_agent(ev, src, "k", 1) == "admitted-reply"
        assert seen_turn_ids == ["custom-tid-42"]
        assert entered == ["enter", "exit"]
    finally:
        rt.unregister_admission_turn_hook(bh)

    malformed = SimpleNamespace(pre_admit=AsyncMock(return_value={"allow": False}))
    rt.register_admission_turn_hook(malformed)
    try:
        with pytest.raises(ValueError, match="Invalid admission decision"):
            await ar._handle_message_with_agent(ev, src, "k", 1)
        assert seen_turn_ids == ["custom-tid-42"]
    finally:
        rt.unregister_admission_turn_hook(malformed)

    prepared = SimpleNamespace(history=[], message_text="hi")
    setup = (src, object(), "k", prepared, object(), object(), None)
    runner._clear_session_env = MagicMock()
    runner._hmwa_agent_error_reply = AsyncMock()
    hook = SimpleNamespace(post_setup=AsyncMock(side_effect=RuntimeError("setup denied")), post_outcome=AsyncMock())
    with patch("gateway.run_turn_setup_guard.run_preagent_setup", AsyncMock(return_value=(setup, None))):
        with pytest.raises(RuntimeError, match="setup denied"):
            await runner._handle_message_with_agent_admitted(ev, src, "k", 1, _admission_hooks=(hook,))
    hook.post_setup.assert_awaited_once()
    runner._clear_session_env.assert_called_once_with(setup[4])
    runner._hmwa_agent_error_reply.assert_not_awaited()
    with patch("gateway.run_turn_setup_guard.run_preagent_setup", AsyncMock(return_value=(None, "early"))):
        assert await runner._handle_message_with_agent_admitted(ev, src, "k", 1, _admission_hooks=(hook,)) == "early"
    hook.post_outcome.assert_awaited_once_with(runner, ev, src, agent_result=None, answer="early", error=None)

    # Unregistered -> stock UUID turn_id
    seen_turn_ids.clear()
    assert await ar._handle_message_with_agent(ev, src, "k", 1) == "admitted-reply"
    assert seen_turn_ids and seen_turn_ids[0] != "custom-tid-42"

    # 11d. register_mute_notification_predicate
    pred = lambda s, _ctx: getattr(s, "mute_me", False)
    rt.register_mute_notification_predicate(pred)
    try:
        with rt._HOOK_LOCK:
            assert any(p(SimpleNamespace(mute_me=True), None) for p in rt._MUTE_NOTIFICATION_PREDICATES)
    finally:
        rt.unregister_mute_notification_predicate(pred)
    with rt._HOOK_LOCK:
        assert pred not in rt._MUTE_NOTIFICATION_PREDICATES

    # 11e. register_followup_turn_guard (return_result + defer + fail-closed)
    tctx = SimpleNamespace(
        source=src, session_id="s1", session_key="k1", run_generation=1,
        _interrupt_depth=0, history=[], _status_thread_metadata=None,
    )
    base_result = {"final_response": "first"}
    adapter = SimpleNamespace(_pending_messages={})
    pe = SimpleNamespace(message_id="$m2", text="next", internal=False)

    fguard = lambda *_a: rt.FollowupDecision(action="return_result")
    rt.register_followup_turn_guard(fguard)
    try:
        out = await runner._run_agent_queued_followup(tctx, adapter, "next", pe, "first", base_result, None)
        assert out is base_result
    finally:
        rt.unregister_followup_turn_guard(fguard)

    staged = SimpleNamespace(message_id="$m3", text="third")
    adapter._pending_messages["k1"] = staged
    queue = []
    runner._session_state = lambda _key: SimpleNamespace(conversation=SimpleNamespace(queued_events=queue))
    for decision in (rt.FollowupDecision(action="unknown"), rt.FollowupDecision(action="defer")):
        guard = AsyncMock(return_value=decision)
        rt.register_followup_turn_guard(guard)
        try:
            followup = runner._run_agent_queued_followup(tctx, adapter, "next", pe, "first", base_result, None)
            if decision.action == "unknown":
                with pytest.raises(ValueError, match="Invalid follow-up guard decision"):
                    await followup
            else:
                assert await followup is base_result
                assert adapter._pending_messages["k1"] is pe
                assert queue == [staged]
        finally:
            rt.unregister_followup_turn_guard(guard)

    def boom_fguard(*_a):
        raise RuntimeError("followup denied")

    rt.register_followup_turn_guard(boom_fguard)
    try:
        with pytest.raises(RuntimeError, match="followup denied"):
            await runner._run_agent_queued_followup(tctx, adapter, "next", pe, "first", base_result, None)
    finally:
        rt.unregister_followup_turn_guard(boom_fguard)


# ---------------------------------------------------------------------------
# 12. gateway/delivery_ledger.py
# ---------------------------------------------------------------------------


def test_delivery_ledger_scope_hooks(tmp_path, monkeypatch):
    from gateway import delivery_ledger as dl
    from persistence_assembly import profile_scope

    custom_home = tmp_path / "scoped"
    custom_home.mkdir()
    resolver = lambda: profile_scope(home=custom_home)

    # 12a. ledger_scope_resolver
    dl.register_ledger_scope_resolver(resolver)
    try:
        assert dl._scope().profile_dir == custom_home
        # 12b. obligation_scope_guard fail-closed on both record_obligation & record_crash_left_reply
        def guard(session_key: str) -> None:
            if not session_key.startswith("allowed:"):
                raise RuntimeError("scope_denied")

        dl.register_obligation_scope_guard(guard)
        try:
            with pytest.raises(RuntimeError, match="scope_denied"):
                dl.record_obligation(
                    obligation_id="ob-bad", session_key="forbidden:1",
                    platform="matrix", chat_id="!r", thread_id=None, content="x",
                )
            with pytest.raises(RuntimeError, match="scope_denied"):
                dl.record_crash_left_reply(
                    obligation_id="ob-bad2", session_key="forbidden:1",
                    platform="matrix", chat_id="!r", thread_id=None, content="x", since=0.0,
                )
            dl.record_obligation(
                obligation_id="ob-ok", session_key="allowed:1",
                platform="matrix", chat_id="!r", thread_id=None, content="ok",
            )
            assert dl.get_delivery_state("ob-ok") == "pending"
        finally:
            dl.unregister_obligation_scope_guard(guard)

        # Unregistered -> allowed again
        dl.record_obligation(
            obligation_id="ob-after", session_key="forbidden:1",
            platform="matrix", chat_id="!r", thread_id=None, content="ok",
        )
        assert dl.get_delivery_state("ob-after") == "pending"
    finally:
        dl.unregister_ledger_scope_resolver(resolver)


# ---------------------------------------------------------------------------
# 13. plugins/platforms/matrix/presentation.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_matrix_presentation_neutral_hooks_and_promotions(tmp_path, monkeypatch):
    from plugins.platforms.matrix import presentation as pres

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))

    # 13a. Connect hook
    connected: list[object] = []

    async def on_connect(adapter):
        connected.append(adapter)

    class FakeBase:
        async def connect(self, **kwargs):
            return True

        async def disconnect(self):
            return True

        def _apply_relation_metadata(self, content, *, reply_to=None, metadata=None):
            if reply_to:
                content["m.relates_to"] = {"m.in_reply_to": {"event_id": reply_to}}

        async def _send_room_message(self, room, content, txn_id=None):
            return f"$sent-{txn_id}"

        async def send_final_ledgered(self, event):
            return SimpleNamespace(success=True, message_id="$final1"), self

        def _prepare_final_content(self, chat_id, chunks, metadata):
            return chunks

    AdapterCls = pres.adapter_class(FakeBase)
    adapter = AdapterCls()
    adapter._client = SimpleNamespace(mxid="@bot:x")
    adapter._scheduled_room_is_private = AsyncMock(return_value=True)

    pres.register_presentation_connect_hook(on_connect)
    try:
        assert await adapter.connect() is True
        assert connected == [adapter]
    finally:
        pres.unregister_presentation_connect_hook(on_connect)
        await adapter.disconnect()

    # 13b. publish_settled_provider_recovery
    sent_payloads: list[tuple[str, dict]] = []

    async def fake_send(room, content, txn, target):
        sent_payloads.append((txn, content))
        return f"$ev-{len(sent_payloads)}"

    adapter._presentation_send = fake_send
    ev = SimpleNamespace(source=SimpleNamespace(chat_id="!room", thread_id=None), message_id="$src")
    await adapter.publish_settled_provider_recovery(ev, "adm-1", "stopped")
    assert len(sent_payloads) == 1
    assert sent_payloads[0][1]["io.atum.result"] == {"status": "stopped"}

    # 13c. register_presentation_notice_publisher + publish_presentation_notice (fail-closed)
    with pytest.raises(ValueError, match="Unknown presentation notice code"):
        await adapter.publish_presentation_notice("!room", "unregistered_code", {}, "txn-0", owner="@u:x")

    pres.register_presentation_notice_publisher(
        "custom_notice",
        lambda args: isinstance(args, dict) and args.get("kind") == "valid",
        owner_prefix="custom-owner:",
    )
    try:
        with pytest.raises(ValueError, match="Invalid custom_notice descriptor args"):
            await adapter.publish_presentation_notice("!room", "custom_notice", {"kind": "bad"}, "txn-1", owner="@u:x")
        box = adapter._presentation_box
        for kind in ("obsolete", "valid"):
            with pytest.raises(OSError):
                await box.effect(
                    AsyncMock(side_effect=OSError("offline")), "!room",
                    {"io.atum.presentation": pres.descriptor("custom_notice", kind=kind)},
                    f"pending-{kind}", identity="custom-owner:@u:x",
                )
        replay = AsyncMock(return_value="$recovered")
        await box.recover(replay, authorize_owner_notice=adapter._scheduled_room_is_private)
        replay.assert_awaited_once()
        assert replay.await_args.args[2] == "pending-valid"
        await adapter.publish_presentation_notice("!room", "custom_notice", {"kind": "valid"}, "txn-2", owner="@u:x")
        assert sent_payloads[-1][1]["io.atum.presentation"] == {
            "version": 1, "code": "custom_notice", "args": {"kind": "valid"},
        }
    finally:
        pres.unregister_presentation_notice_publisher("custom_notice")

    with pytest.raises(ValueError, match="Unknown presentation notice code"):
        await adapter.publish_presentation_notice("!room", "custom_notice", {"kind": "valid"}, "txn-3", owner="@u:x")

    # 13d. Turn.record_work + _prepare_final_content stamps io.atum.served + turn hooks
    hooks_map: dict = {}
    pres.register_hooks(SimpleNamespace(register_hook=lambda n, fn: hooks_map.setdefault(n, fn)))
    api_seen: list[str] = []
    tool_seen: list[str] = []
    final_seen: list[str] = []

    handle = pres.register_presentation_turn_hooks(
        on_api_response=lambda turn, _resp, meta: api_seen.append(str(meta.get("tag"))),
        on_tool_result=lambda turn, tool_name, *_a: tool_seen.append(tool_name),
        on_final_delivered=lambda _ad, turn, res: final_seen.append(res.message_id),
    )
    try:
        turn = pres.Turn(adapter._presentation_box, fake_send, "!room", "$src2", "@owner", owner_private=True)
        turn.record_work(served="managed-pool")
        adapter._presentation_turns[("!room", "$src2")] = (turn, "sess", None)
        tok = pres._current.set(turn)
        ftok = pres._final_delivery.set(True)
        try:
            chunks = adapter._prepare_final_content("!room", [{"msgtype": "m.text", "body": "hi"}], {})
            assert chunks[0]["io.atum.served"] == "managed-pool"
            hooks_map["post_api_request"](
                platform="matrix",
                response={"finish_reason": "stop", "assistant_message": {}, "metadata": {"tag": "ok"}},
            )
            hooks_map["post_tool_call"](tool_name="custom_tool", args={}, status="ok", result={})
            await adapter.send_final_ledgered(SimpleNamespace(source=SimpleNamespace(chat_id="!room"), message_id="$src2"))
            assert api_seen == ["ok"]
            assert tool_seen == ["custom_tool"]
            assert final_seen == ["$final1"]
        finally:
            pres._final_delivery.reset(ftok)
            pres._current.reset(tok)
    finally:
        pres.unregister_presentation_turn_hooks(handle)


def test_repository_obligation_fences_epoch_and_terminal_state(tmp_path):
    from persistence.authority.coordination import OwnerStamp, RecordedOwner
    from persistence_assembly import open_persistence, profile_scope

    previous = OwnerStamp(13, 42, "previous")
    current = OwnerStamp(13, 42, "current")
    with open_persistence(profile_scope(home=tmp_path)) as store:
        coord = store.coordination
        record = dict(obligation_id="owed", session_key="s", platform="matrix", chat_id="!room",
                      thread_id=None, content="response", source_event_id="$source")
        assert coord.record_delivery_obligation(**record, owner=previous) is None
        assert coord.mark_obligation_failed(obligation_id="owed", error="transient", owner=previous)
        snapshot = coord.record_delivery_obligation(**record, owner=current)
        assert isinstance(snapshot, tuple) and snapshot[-1] == previous.boot_epoch
        assert not coord.mark_obligation_attempting(obligation_id="owed", owner=current)
        assert not coord.mark_obligation_delivered(obligation_id="owed")
        assert not coord.list_runtime_retry_candidates("matrix", owner=current)
        assert not coord.list_owned_failed_obligations(owner=current)
        dead = frozenset({RecordedOwner(13, 42, "previous")})
        claimed, = coord.sweep_recoverable_obligations(owner=current, dead_owners=dead)
        assert claimed.source_event_id == "$source"
        assert not coord.release_runtime_obligation_claim(obligation_id="owed", owner=previous)
        assert coord.mark_obligation_delivered(obligation_id="owed", owner=current)
        assert not coord.mark_obligation_failed(obligation_id="owed", owner=current)
        assert not coord.sweep_recoverable_obligations(owner=previous, dead_owners=coord.list_obligation_owners())
