"""Comprehensive unit tests for Wave 2B neutral extension hooks and upstream fixes.

Every hook added in Wave 2B is exercised in:
1. Default stock mode (no hook registered -> unchanged upstream Hermes behavior).
2. Registered hook / policy mode (custom callback / policy active).
3. Fail-closed vs error-isolation semantics and clean unregistration.
"""

from __future__ import annotations

import asyncio
from contextlib import contextmanager
import json
from pathlib import Path
import time
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest


# ---------------------------------------------------------------------------
# 1. agent/auxiliary_client.py
# ---------------------------------------------------------------------------


def test_auxiliary_client_openai_guard_fail_closed(monkeypatch):
    from agent import auxiliary_client as aux

    class GuardRefusal(RuntimeError):
        pass

    seen: list[tuple[str, str]] = []

    def guard(provider: str, base_url: str) -> None:
        seen.append((provider, base_url))
        if "paid.example" in base_url:
            raise GuardRefusal("blocked paid host")

    monkeypatch.setattr(aux, "_aux_probe_active", lambda: True)
    # Stock default: allowed.
    stub = aux._create_openai_client(api_key="k", base_url="https://paid.example/v1")
    assert stub.base_url == "https://paid.example/v1"

    aux.register_openai_client_guard(guard)
    try:
        with pytest.raises(GuardRefusal, match="blocked paid host"):
            aux._create_openai_client(api_key="k", base_url="https://paid.example/v1")
        ok = aux._create_openai_client(api_key="k", base_url="https://allowed.example/v1")
        assert ok.base_url == "https://allowed.example/v1"
        assert len(seen) == 2
    finally:
        aux.unregister_openai_client_guard(guard)

    # Unregistered: stock behavior restored.
    stub2 = aux._create_openai_client(api_key="k", base_url="https://paid.example/v1")
    assert stub2.base_url == "https://paid.example/v1"


def test_auxiliary_client_cache_key_extender():
    from agent import auxiliary_client as aux

    base_key = aux._client_cache_key("openrouter", async_mode=False, model="m1")
    state = {"tag": "a"}
    ext = lambda: state["tag"]

    aux.register_client_cache_key_extender(ext)
    try:
        k1 = aux._client_cache_key("openrouter", async_mode=False, model="m1")
        state["tag"] = "b"
        k2 = aux._client_cache_key("openrouter", async_mode=False, model="m1")
        assert k1 != base_key
        assert k1 != k2
        assert k1[-1] == "a" and k2[-1] == "b"
    finally:
        aux.unregister_client_cache_key_extender(ext)

    assert aux._client_cache_key("openrouter", async_mode=False, model="m1") == base_key


def test_auxiliary_client_openrouter_route_policy(monkeypatch):
    from agent import auxiliary_client as aux

    closed: list[bool] = []

    class FakeClient:
        def __init__(self, guarded: bool):
            self.guarded = guarded

        def close(self):
            closed.append(True)

    class FakeProfile:
        def create_client(self, **kwargs):
            return FakeClient(bool(kwargs.get("require_free")))

    monkeypatch.setattr(aux, "_aux_probe_active", lambda: False)
    monkeypatch.setattr(aux, "_aux_openrouter_settings", lambda: (False, "test/model:free"))
    monkeypatch.setattr(aux, "_select_pool_entry", lambda *_a, **_kw: (False, None))
    monkeypatch.setattr(aux, "_scoped_key_env", lambda _k: "sk-test")
    monkeypatch.setattr(aux, "_openai_http_client_kwargs", lambda _u: {})
    monkeypatch.setattr("providers.get_provider_profile", lambda _name: FakeProfile())

    class RejectPolicy:
        def evaluate_candidate(self, model, url):
            if model == "reject/me":
                return {"allow": False}
            return {
                "allow": True,
                "client_kwargs": {"require_free": True},
                "validate_client": lambda c: getattr(c, "guarded", False) is True,
            }

    policy = RejectPolicy()
    aux.register_openrouter_route_policy(policy)
    try:
        assert aux._try_openrouter(model="reject/me") == (None, None)
        client, resolved = aux._try_openrouter(model="ok/model:free")
        assert isinstance(client, FakeClient) and client.guarded is True
        assert resolved == "ok/model:free"
    finally:
        aux.unregister_openrouter_route_policy(policy)

    # Validator failing closes the client and returns (None, None).
    class FailValidatePolicy:
        def evaluate_candidate(self, _model, _url):
            return {"allow": True, "validate_client": lambda _c: False}

    bad_policy = FailValidatePolicy()
    aux.register_openrouter_route_policy(bad_policy)
    try:
        assert aux._try_openrouter(model="ok/model:free") == (None, None)
        assert closed == [True]
    finally:
        aux.unregister_openrouter_route_policy(bad_policy)


def test_auxiliary_call_interceptor_short_circuit_and_fail_closed(monkeypatch):
    from agent import auxiliary_client as aux

    class BlockedAux(RuntimeError):
        pass

    fake_resp = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="ok", tool_calls=None), finish_reason="stop")],
        model="custom-m",
    )

    def interceptor(ctx):
        if ctx["task"] == "blocked_task":
            raise BlockedAux("refused")
        if ctx["task"] == "short_circuit":
            return {"response": fake_resp, "provider": "demo-prov", "base_url": "demo://host", "validate": False}
        return None

    aux.register_aux_call_interceptor(interceptor)
    try:
        with pytest.raises(BlockedAux):
            aux._call_llm_impl(task="blocked_task", messages=[{"role": "user", "content": "hi"}])
        route_info: dict[str, str] = {}
        out = aux._call_llm_impl(
            task="short_circuit",
            messages=[{"role": "user", "content": "hi"}],
            route_info=route_info,
        )
        assert out is fake_resp
        assert route_info == {"provider": "demo-prov", "model": "custom-m"}
    finally:
        aux.unregister_aux_call_interceptor(interceptor)


# ---------------------------------------------------------------------------
# 2. agent/context_compressor.py & agent/context_compressor_sampling.py
# ---------------------------------------------------------------------------


def test_context_compressor_sampling_max_chars_and_policies():
    from agent import context_compressor as cc
    from agent.context_compressor_sampling import SummaryInputSamplingMixin

    class DummySampler(SummaryInputSamplingMixin):
        _SUMMARY_INPUT_MAX_CHARS = 10_000

    long_text = "A" * 500
    bounded = DummySampler._bound_summary_input(long_text, max_chars=200)
    assert len(bounded) <= 200
    assert "summary input truncated" in bounded

    records = [f"rec-{i}-" + ("x" * 120) for i in range(10)]
    rendered, cov = DummySampler._sample_summary_records(records, max_chars=400)
    assert len(rendered) <= 400
    assert cov["omitted_chars"] > 0

    # Summary fallback guard short-circuits _on_summary_failure.
    comp = cc.ContextCompressor.__new__(cc.ContextCompressor)
    comp._last_summary_auth_failure = False
    comp._last_summary_error = None
    cooldowns: list[tuple[int, str]] = []
    comp._record_compression_failure_cooldown = lambda secs, err: cooldowns.append((secs, err))

    guard = lambda _c: {"error": "plan outage", "auth_failure": True, "cooldown_seconds": 42}
    cc.register_summary_fallback_guard(guard)
    try:
        res = comp._on_summary_failure(RuntimeError("boom"), [], None, "")
        assert res is None
        assert comp._last_summary_auth_failure is True
        assert comp._last_summary_error == "plan outage"
        assert cooldowns == [(42, "plan outage")]
    finally:
        cc.unregister_summary_fallback_guard(guard)


# ---------------------------------------------------------------------------
# 3. gateway/platforms/base.py & base_delivery_ledger.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_base_adapter_hooks_and_intake_and_rerecord():
    from gateway.platforms import base as pb
    from gateway.platforms.event import MessageEvent, MessageType
    from gateway.config import Platform
    from gateway.session import SessionSource

    # Delivery metadata extender
    ext = lambda src, _m: {"custom_answer": getattr(src, "custom_answer", None)} if getattr(src, "custom_answer", None) else None
    pb.register_delivery_metadata_extender(ext)
    try:
        src = SessionSource(platform=Platform.MATRIX, chat_id="!room:x")
        src.custom_answer = {"state": "waiting"}
        meta = pb._thread_metadata_for_source(src)
        assert meta == {"custom_answer": {"state": "waiting"}}
    finally:
        pb.unregister_delivery_metadata_extender(ext)

    src_plain = SessionSource(platform=Platform.MATRIX, chat_id="!room:x")
    assert pb._thread_metadata_for_source(src_plain) is None

    # Media merge observer + media_event_ids padding
    observed: list[tuple[int, bool]] = []
    obs = lambda _t, _a, added, lost: observed.append((added, lost))
    pb.register_media_merge_observer(obs)
    try:
        pending: dict[str, MessageEvent] = {}
        e1 = MessageEvent(text="one", message_id="m1", message_type=MessageType.PHOTO, media_urls=["/a.png"], media_types=["image/png"])
        e2 = MessageEvent(text="two", message_id="m2", message_type=MessageType.PHOTO, media_urls=["/b.png"], media_types=["image/png"])
        pb.merge_pending_message_event(pending, "k", e1)
        pb.merge_pending_message_event(pending, "k", e2)
        assert pending["k"].media_event_ids == ["m1", "m2"]
        assert pending["k"]._merged_owner_event_count == 1
        assert observed == [(1, False)]
    finally:
        pb.unregister_media_merge_observer(obs)

    # Intake handler on BasePlatformAdapter
    class DummyAdapter(pb.BasePlatformAdapter):
        async def connect(self):
            return True

        async def disconnect(self):
            return None

        async def get_chat_info(self, chat_id):
            return {}

        async def send(self, chat_id, content, **kwargs):
            return pb.SendResult(success=True)

    adapter = DummyAdapter.__new__(DummyAdapter)
    assert await adapter.intercept_intake(e1) is False

    async def intake(ev):
        return ev.message_id == "m1"

    adapter.register_intake_handler(intake)
    assert await adapter.intercept_intake(e1) is True
    assert await adapter.intercept_intake(e2) is False

    # Platform delivery policy registration/unregistration
    pb.register_platform_delivery_policy("matrix", {"strict_media_notices": True, "strict_processing_outcome": True})
    try:
        assert pb._platform_delivery_policy(Platform.MATRIX)["strict_media_notices"] is True
    finally:
        pb.unregister_platform_delivery_policy("matrix")
    assert pb._platform_delivery_policy(Platform.MATRIX) == {}


# ---------------------------------------------------------------------------
# 4. agent/chat_completion_helpers.py
# ---------------------------------------------------------------------------


def test_chat_completion_helpers_stamper_native_images_and_fallback_filter():
    from agent import chat_completion_helpers as cch

    # Native images capability check
    agent_native = SimpleNamespace(
        client=SimpleNamespace(accepts_native_images=lambda: True),
        _prepare_messages_for_non_vision_model=lambda _m: pytest.fail("should not strip images"),
    )
    msgs = [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "x"}}]}]
    assert cch._prepare_messages_for_request(agent_native, msgs) is msgs

    # Response metadata stamper (error-isolated)
    def bad_stamper(_r, _c):
        raise RuntimeError("boom")

    def good_stamper(resp, client):
        resp.metadata = {"stamped": getattr(client, "tag", None)}
        return resp

    resp = SimpleNamespace(metadata={})
    cli = SimpleNamespace(tag="free")
    cch.register_response_metadata_stamper(bad_stamper)
    cch.register_response_metadata_stamper(good_stamper)
    try:
        out = cch._apply_response_metadata_stampers(resp, cli)
        assert out.metadata == {"stamped": "free"}
    finally:
        cch.unregister_response_metadata_stamper(bad_stamper)
        cch.unregister_response_metadata_stamper(good_stamper)

    # Fallback candidate filter
    pred = lambda _a, _e, prov, _m: prov != "blocked-prov"
    cch.register_fallback_candidate_filter(pred)
    try:
        assert cch._fallback_candidate_allowed(SimpleNamespace(), {}, "blocked-prov", "m") is False
        assert cch._fallback_candidate_allowed(SimpleNamespace(), {}, "ok-prov", "m") is True
    finally:
        cch.unregister_fallback_candidate_filter(pred)
    assert cch._fallback_candidate_allowed(SimpleNamespace(), {}, "blocked-prov", "m") is True


# ---------------------------------------------------------------------------
# 5. agent/conversation_loop.py & agent/conversation_loop_hooks.py
# ---------------------------------------------------------------------------


def test_conversation_loop_hooks_roundtrip():
    from agent import conversation_loop_hooks as clh

    # Usage window resolver
    resolver = lambda _a, ctx: (ctx["msg"], ctx["reset"], None) if ctx.get("custom_reset") else None
    clh.register_usage_window_resolver(resolver)
    try:
        assert clh.resolve_custom_usage_window(None, {"custom_reset": True, "msg": "limit", "reset": 123}) == ("limit", 123, None)
        assert clh.resolve_custom_usage_window(None, {}) is None
    finally:
        clh.unregister_usage_window_resolver(resolver)

    # Managed profile enforcer (fail-closed)
    agent = SimpleNamespace(skip_context_files=False)
    enforcer = lambda a: setattr(a, "skip_context_files", True)
    clh.register_managed_profile_enforcer(enforcer)
    try:
        clh.enforce_managed_profile_flags(agent)
        assert agent.skip_context_files is True
    finally:
        clh.unregister_managed_profile_enforcer(enforcer)

    # Stored prompt identity checker (fail-closed)
    def checker(_a, prompt):
        if prompt == "bad":
            raise RuntimeError("identity_missing")
        return prompt == "exact"

    clh.register_stored_prompt_identity_checker(checker)
    try:
        assert clh.check_custom_stored_prompt_identity(agent, "exact") is True
        assert clh.check_custom_stored_prompt_identity(agent, "other") is False
        with pytest.raises(RuntimeError, match="identity_missing"):
            clh.check_custom_stored_prompt_identity(agent, "bad")
    finally:
        clh.unregister_stored_prompt_identity_checker(checker)
    assert clh.check_custom_stored_prompt_identity(agent, "other") is None

    # Compatible prefixes & legacy place extenders
    p_ext = lambda _a, exp, _m: [exp + "-legacy"]
    l_ext = lambda _a, place: (place + "-old",)
    clh.register_compatible_identity_prefix_extender(p_ext)
    clh.register_legacy_place_extender(l_ext)
    try:
        assert clh.compatible_identity_prefixes(agent, "cur", True) == ["cur", "cur-legacy"]
        assert clh.extra_legacy_place_parts(agent, "place") == ("place-old",)
    finally:
        clh.unregister_compatible_identity_prefix_extender(p_ext)
        clh.unregister_legacy_place_extender(l_ext)

    # Turn wrapper & turn context scope
    events: list[str] = []

    def wrapper(fn):
        def inner(*a, **kw):
            events.append("wrap_before")
            res = fn(*a, **kw)
            res["wrapped"] = True
            events.append("wrap_after")
            return res
        return inner

    @contextmanager
    def scope(_a):
        events.append("scope_enter")
        try:
            yield
        finally:
            events.append("scope_exit")

    clh.register_conversation_turn_wrapper(wrapper)
    clh.register_turn_context_scope(scope)
    try:
        wrapped = clh.wrap_conversation_runner(lambda *_a, **_kw: {"ok": True})
        with clh.enter_turn_context_scopes(agent):
            out = wrapped(agent, "hi")
        assert out == {"ok": True, "wrapped": True}
        assert events == ["scope_enter", "wrap_before", "wrap_after", "scope_exit"]
    finally:
        clh.unregister_conversation_turn_wrapper(wrapper)
        clh.unregister_turn_context_scope(scope)

    # NativeTurnSettled recognition
    from gateway.turn_recovery import NativeTurnSettled
    exc = NativeTurnSettled("oops", outcome="failed")
    assert clh.is_native_turn_settled(exc) is True
    assert clh.native_turn_settled_outcome(exc) == "failed"
    assert clh.is_native_turn_settled(RuntimeError("x")) is False


# ---------------------------------------------------------------------------
# 6. agent/prompt_builder.py
# ---------------------------------------------------------------------------


def test_prompt_builder_overrides_managed_profile_and_skill_filter(tmp_path):
    from agent import prompt_builder as pb

    orig_heading = pb.RUNTIME_ENVIRONMENT_HEADING
    orig_tui_hint = pb.PLATFORM_HINTS["tui"]
    pb.register_prompt_text_overrides({
        "RUNTIME_ENVIRONMENT_HEADING": "# Custom runtime environment",
        "PLATFORM_HINTS": {"tui": "Custom TUI hint"},
        "hud_app_name": "CustomApp",
        "scratch_dir_hint": "Scratch directory: custom TMPDIR.",
    })
    try:
        assert pb.RUNTIME_ENVIRONMENT_HEADING == "# Custom runtime environment"
        assert pb.PLATFORM_HINTS["tui"] == "Custom TUI hint"
        assert "floating CustomApp" in pb.hud_surface_note({"read_window_below"})
        assert any("Scratch directory: custom TMPDIR." in line for line in pb._local_host_hints())
    finally:
        pb.reset_prompt_text_overrides()

    assert pb.RUNTIME_ENVIRONMENT_HEADING == orig_heading
    assert pb.PLATFORM_HINTS["tui"] == orig_tui_hint

    class ManagedProvider:
        def is_active(self):
            return True

        def base_layer(self, _fp):
            return "## Managed Base"

        def legacy_base_layers(self, _fp):
            return ()

        def load_soul(self):
            return "Managed Soul Instructions"

        def suppress_context_files(self):
            return True

    prov = ManagedProvider()
    pb.register_managed_profile_prompt_provider(prov)
    try:
        assert pb.atum_base_layer() == "## Managed Base"
        assert pb.atum_legacy_base_layers() == ()
        assert pb.load_soul_md() == "Managed Soul Instructions"
        assert pb.build_context_files_prompt(cwd=str(tmp_path)) == ""
    finally:
        pb.unregister_managed_profile_prompt_provider(prov)

    # Skill index filter
    flt = lambda _root, rel: rel != "cat/hidden/SKILL.md"
    pb.register_skill_index_filter(flt)
    try:
        assert pb._skill_index_entry_allowed(tmp_path, "cat/hidden/SKILL.md") is False
        assert pb._skill_index_entry_allowed(tmp_path, "cat/ok/SKILL.md") is True
    finally:
        pb.unregister_skill_index_filter(flt)
    assert pb._skill_index_entry_allowed(tmp_path, "cat/hidden/SKILL.md") is True


# ---------------------------------------------------------------------------
# 7. gateway/run_inbound.py
# ---------------------------------------------------------------------------


def test_run_inbound_reply_context_guard_and_image_mode_resolver():
    from gateway.config import Platform
    from gateway.platforms.event import MessageEvent
    from gateway import run_inbound as ri
    from gateway.session import SessionSource

    src = SessionSource(platform=Platform.MATRIX, chat_id="!r:x")

    # Stock default preserves reply context
    ev_stock = MessageEvent(text="hi", message_id="m1", reply_to_message_id="m0", reply_to_text="quoted")
    out_stock = ri.GatewayInboundMixin._prepend_inbound_reply_context(ev_stock, src, "hi")
    assert "quoted" in out_stock

    # Fail-closed guard blocks & clears reply_to_text (both False return and exception)
    guard_deny = lambda _ev, _src: False
    ri.register_inbound_reply_context_guard(guard_deny)
    try:
        ev_blocked = MessageEvent(text="hi", message_id="m1", reply_to_message_id="m0", reply_to_text="secret")
        out_blocked = ri.GatewayInboundMixin._prepend_inbound_reply_context(ev_blocked, src, "hi")
        assert "secret" not in out_blocked
        assert ev_blocked.reply_to_text is None
    finally:
        ri.unregister_inbound_reply_context_guard(guard_deny)

    def guard_raises(_ev, _src):
        raise RuntimeError("scope error")

    ri.register_inbound_reply_context_guard(guard_raises)
    try:
        ev_err = MessageEvent(text="hi", message_id="m1", reply_to_message_id="m0", reply_to_text="secret2")
        out_err = ri.GatewayInboundMixin._prepend_inbound_reply_context(ev_err, src, "hi")
        assert "secret2" not in out_err
        assert ev_err.reply_to_text is None
    finally:
        ri.unregister_inbound_reply_context_guard(guard_raises)

    # Image input mode resolver
    resolver = lambda prov, model, cfg, req: ("custom-native", "vision-m", cfg, "custom-native")
    ri.register_image_input_mode_resolver(resolver)
    try:
        assert resolver in ri._IMAGE_INPUT_MODE_RESOLVERS
    finally:
        ri.unregister_image_input_mode_resolver(resolver)
    assert resolver not in ri._IMAGE_INPUT_MODE_RESOLVERS


# ---------------------------------------------------------------------------
# 8. gateway/run_startup.py & hermes_cli/bootstrap_hooks.py
# ---------------------------------------------------------------------------


def test_startup_validator_and_bootstrap_hooks(monkeypatch):
    from gateway import run_startup as rs
    from hermes_cli import bootstrap_hooks as bh

    called: list[tuple[bool, bool]] = []

    def boot_cb(*, bootstrap_only: bool = False, strict: bool = False):
        called.append((bootstrap_only, strict))

    bh.register_bootstrap_hook(boot_cb)
    try:
        bh.run_bootstrap_hooks(bootstrap_only=True, strict=True)
        bh.run_bootstrap_hooks(bootstrap_only=False, strict=False)
        assert called == [(True, True), (False, False)]
    finally:
        bh.unregister_bootstrap_hook(boot_cb)

    def failing_boot(*, bootstrap_only: bool = False, strict: bool = False):
        raise RuntimeError("bootstrap broken")

    bh.register_bootstrap_hook(failing_boot)
    try:
        # strict=False isolates error
        bh.run_bootstrap_hooks(strict=False)
        # strict=True propagates
        with pytest.raises(RuntimeError, match="bootstrap broken"):
            bh.run_bootstrap_hooks(strict=True)
    finally:
        bh.unregister_bootstrap_hook(failing_boot)

    # Startup validator registration
    v = lambda: None
    rs.register_gateway_startup_validator(v)
    try:
        assert v in rs._GATEWAY_STARTUP_VALIDATORS
    finally:
        rs.unregister_gateway_startup_validator(v)
    assert v not in rs._GATEWAY_STARTUP_VALIDATORS


# ---------------------------------------------------------------------------
# 9. agent/turn_recovery.py
# ---------------------------------------------------------------------------


def test_turn_recovery_reexports_and_recovery_status():
    from agent import turn_recovery as tr

    assert callable(tr.abort_turn_on_interrupt)
    assert callable(tr.interruptible_backoff_sleep)
    assert callable(tr.classify_codex_soft_failure)


# ---------------------------------------------------------------------------
# 10 & 14. tools/mcp/handlers.py, tools/mcp/connection.py, tools/mcp/runtime.py
# ---------------------------------------------------------------------------


def test_mcp_handlers_redaction_utility_guard_and_deadline(monkeypatch):
    from tools.mcp import handlers as h
    from tools.mcp import connection as c
    from tools.mcp import runtime as rt

    # Redacted server predicate
    pred = lambda name: isinstance(name, str) and name.startswith("managed-")
    assert h.is_redacted_mcp_server("managed-1") is False
    h.register_redacted_server_predicate(pred)
    try:
        assert h.is_redacted_mcp_server("managed-1") is True
        assert h.is_redacted_mcp_server("plain") is False
        assert c._is_managed_auth_server("managed-1") is True
        err = RuntimeError("secret diagnostic token=xyz")
        summary = h._log_mcp_exc("managed-1", err)
        assert summary == "RuntimeError"
        assert "xyz" not in summary
    finally:
        h.unregister_redacted_server_predicate(pred)

    # Utility server guard (fail-closed before connecting)
    connect_called = []
    monkeypatch.setattr("tools.mcp.manager._get_connected_server_for_call", lambda _s: connect_called.append(_s) or None)

    def util_guard(server_name, _srv, _cfg):
        if server_name == "blocked-srv":
            return {"message": "disabled by policy", "code": "policy_refused"}
        return None

    h.register_utility_server_guard(util_guard)
    try:
        handler = h._make_utility_handler("list_resources", "list_resources", lambda *_: None, lambda r, _: r)(
            "blocked-srv", 5.0
        )
        res = json.loads(handler({}))
        assert res["code"] == "policy_refused"
        assert connect_called == []  # Refused BEFORE connecting!
    finally:
        h.unregister_utility_server_guard(util_guard)

    # Utility guard raising fails closed!
    h.register_utility_server_guard(lambda *_a: (_ for _ in ()).throw(RuntimeError("boom")))
    try:
        handler = h._make_utility_handler("list_resources", "list_resources", lambda *_: None, lambda r, _: r)(
            "any-srv", 5.0
        )
        res = json.loads(handler({}))
        assert res["code"] == "mcp_utility_refused"
    finally:
        h._UTILITY_SERVER_GUARDS.clear()

    # MCP deadline ContextVar in runtime.py
    tok = rt.MCP_CALL_DEADLINE.set(time.monotonic() - 1.0)
    try:
        with pytest.raises(TimeoutError, match="deadline expired"):
            rt._run_on_mcp_loop(lambda: None, timeout=30)
        assert rt._wait_for_server_session_ready(SimpleNamespace(), timeout=5.0) is False
    finally:
        rt.MCP_CALL_DEADLINE.reset(tok)

    # Connection credential watch paths & parked_retry_interval
    watch_p = Path("/nonexistent-credential-file-wave2b")
    provider = lambda _srv: [watch_p]
    c.register_credential_watch_paths_provider(provider)
    try:
        assert watch_p in c._extra_credential_watch_paths("s1")
    finally:
        c.unregister_credential_watch_paths_provider(provider)

    task = c.MCPServerTask.__new__(c.MCPServerTask)
    task._config = {"parked_retry_interval": 5}
    task._missing_credentials_streak = 0
    assert task._parked_retry_interval() == 5.0
    task._missing_credentials_streak = 3
    assert task._parked_retry_interval() == 20.0


# ---------------------------------------------------------------------------
# 11. gateway/run_turn_runner.py
# ---------------------------------------------------------------------------


def test_run_turn_runner_hooks():
    from gateway import run_turn_runner as rtr

    ctx = SimpleNamespace(source=SimpleNamespace(tag="quiet"))

    # Stream suppression
    assert rtr._stream_suppressed_by_hooks(ctx) is False
    pred = lambda c: getattr(c.source, "tag", None) == "quiet"
    rtr.register_stream_suppression_predicate(pred)
    try:
        assert rtr._stream_suppressed_by_hooks(ctx) is True
    finally:
        rtr.unregister_stream_suppression_predicate(pred)

    # Cached history reuse guard (fail-closed on exception)
    assert rtr._cached_history_reuse_allowed(ctx) is True
    guard_err = lambda _c: (_ for _ in ()).throw(RuntimeError("fail"))
    rtr.register_cached_history_reuse_guard(guard_err)
    try:
        assert rtr._cached_history_reuse_allowed(ctx) is False
    finally:
        rtr.unregister_cached_history_reuse_guard(guard_err)

    # Empty response suppressor
    assert rtr._empty_response_suppressed(ctx, {}) is False
    supp = lambda _c, r: bool(r.get("silent_ok"))
    rtr.register_empty_response_suppressor(supp)
    try:
        assert rtr._empty_response_suppressed(ctx, {"silent_ok": True}) is True
    finally:
        rtr.unregister_empty_response_suppressor(supp)


# ---------------------------------------------------------------------------
# 12. hermes_cli/plugins.py & plugins_context.py
# ---------------------------------------------------------------------------


def test_plugins_valid_hooks_home_resolver_require_hooks_and_envelope(tmp_path):
    from hermes_cli import plugins as pl
    from hermes_cli.plugins_context import PluginContext

    assert {"on_gateway_start", "post_gateway_turn", "pre_platform_send"} <= pl.VALID_HOOKS

    # Home resolver override
    target = tmp_path / "override-home"
    target.mkdir()
    resolver = lambda: target
    pl.register_plugin_home_resolver(resolver)
    try:
        assert pl._resolved_plugin_home_key() == target.resolve()
    finally:
        pl.unregister_plugin_home_resolver(resolver)

    # _mcp_envelope preserves errorData
    raw = json.dumps({"error": "failed", "error_data": {"code": -32001, "data": {"reason": "x"}}})
    env = PluginContext._mcp_envelope(raw)
    assert env["ok"] is False
    assert env["errorData"] == {"code": -32001, "data": {"reason": "x"}}

    # require_hooks fails closed when a hook is missing
    with pytest.raises(RuntimeError, match="missing_custom_hooks"):
        pl.require_hooks("nonexistent_hook_wave2b", error_message="missing_custom_hooks")


# ---------------------------------------------------------------------------
# 13. gateway/session.py
# ---------------------------------------------------------------------------


def test_session_key_customizer_and_context_line_provider():
    from gateway.config import Platform
    from gateway import session as gs

    src = gs.SessionSource(platform=Platform.MATRIX, chat_id="!room:x", chat_type="dm", user_id="@u:x")
    stock_key = gs.build_session_key(src)

    cust = lambda s, tid, prof: ("custom-thread", "custom-prof") if s.platform == Platform.MATRIX else (tid, prof)
    gs.register_session_key_customizer(cust)
    try:
        custom_key = gs.build_session_key(src)
        assert custom_key != stock_key
        assert "custom-thread" in custom_key
        assert custom_key.startswith("agent:custom-prof:")
    finally:
        gs.unregister_session_key_customizer(cust)
    assert gs.build_session_key(src) == stock_key

    # Session context line provider
    line_prov = lambda _s: ["**Custom Matrix note:** hello"]
    gs.register_session_context_line_provider(line_prov)
    try:
        ctx = gs.SessionContext(source=src, connected_platforms=[Platform.MATRIX], home_channels={})
        prompt = gs.build_session_context_prompt(ctx)
        assert "**Custom Matrix note:** hello" in prompt
    finally:
        gs.unregister_session_context_line_provider(line_prov)


# ---------------------------------------------------------------------------
# 15. gateway/slash_commands_session.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_slash_commands_session_guards_and_resume_visibility():
    from gateway import slash_commands_session as scs

    # Slash session guard
    calls: list[str] = []

    async def guard(_runner, _src, _ev, cmd):
        calls.append(cmd)
        return cmd == "undo"

    scs.register_slash_session_guard(guard)
    try:
        assert await scs._run_slash_session_guards(None, None, None, "retry") is False
        assert await scs._run_slash_session_guards(None, None, None, "undo") is True
        assert calls == ["retry", "undo"]
    finally:
        scs.unregister_slash_session_guard(guard)

    # Resume visibility filter (fail-closed)
    flt = lambda sid, _row: sid != "hidden-sid"
    scs.register_resume_visibility_filter(flt)
    try:
        assert scs._resume_session_allowed_by_filters("hidden-sid", {}) is False
        assert scs._resume_session_allowed_by_filters("ok-sid", {}) is True
    finally:
        scs.unregister_resume_visibility_filter(flt)

    # Raising filter fails closed
    bad = lambda _sid, _row: (_ for _ in ()).throw(RuntimeError("boom"))
    scs.register_resume_visibility_filter(bad)
    try:
        assert scs._resume_session_allowed_by_filters("ok-sid", {}) is False
    finally:
        scs.unregister_resume_visibility_filter(bad)


# ---------------------------------------------------------------------------
# 16, 18, 19, 20. approval/write_policy_hooks.py + write_approval + memory + skill_manager
# ---------------------------------------------------------------------------


def test_write_policy_hooks_across_approval_memory_and_skills(tmp_path, monkeypatch):
    from approval import write_approval as wa
    from approval import write_policy_hooks as wph
    from tools import memory_tool as mt
    from tools import memory_tool_store as mts
    from tools import skill_manager_tool as smt

    # Stock defaults: unrestricted, no provenance required.
    assert wph.write_restriction_refusal() is None
    assert wph.open_write_effect("memory") == (None, None)
    assert wph.extract_staged_provenance({}) == (None, None)

    events: list[str] = []

    class DemoEffect:
        def __init__(self, allow_deadline: bool = True):
            self.allow_deadline = allow_deadline

        def check_deadline(self) -> bool:
            events.append("check_deadline")
            return self.allow_deadline

        def close(self, outcome: str) -> None:
            events.append(f"close:{outcome}")

    class DemoPolicy:
        def __init__(self):
            self.restricted = False
            self.allow_deadline = True

        def is_restricted(self):
            return (True, "memory paused") if self.restricted else (False, "")

        def open_write_effect(self, kind: str):
            events.append(f"open:{kind}")
            if self.restricted:
                return None, "memory paused"
            return DemoEffect(self.allow_deadline), None

        def resolve_staging_provenance(self, _subsystem: str):
            if self.restricted:
                raise wph.WriteStagingRefused("staging refused")
            return {"room": "!r:x", "gen": 1}

        def extract_staged_provenance(self, record):
            if not isinstance(record, dict) or "memory_source" not in record:
                return None, "missing provenance"
            return record["memory_source"], None

        @contextmanager
        def replay_provenance_context(self, prov):
            events.append(f"replay_enter:{prov['room']}")
            try:
                yield
            finally:
                events.append("replay_exit")

    policy = DemoPolicy()
    wph.register_write_policy(policy)
    monkeypatch.setattr(wa, "_pending_dir", lambda sub: tmp_path / sub)
    try:
        # Staging stamps provenance and commits effect.
        rec = wa.stage_write(wa.MEMORY, {"action": "add", "target": "memory", "content": "hi"}, summary="s", origin="foreground")
        assert rec["memory_source"] == {"room": "!r:x", "gen": 1}
        assert "open:memory" in events and "close:committed" in events

        # Restricted policy blocks staging, memory_tool, and skill_manage.
        policy.restricted = True
        with pytest.raises(wa.MemoryStagingRefused, match="staging refused"):
            wa.stage_write(wa.MEMORY, {"action": "add"}, summary="s", origin="foreground")

        skill_res = json.loads(smt.skill_manage(action="create", name="demo-skill", content="x"))
        assert skill_res["success"] is False
        assert "memory paused" in skill_res["error"]

        # Unstamped replay is refused.
        replay_err = mt.apply_memory_pending({"action": "add", "target": "memory", "content": "x"}, MagicMock())
        assert replay_err == {"success": False, "error": "missing provenance"}
        skill_replay_err = json.loads(smt.apply_skill_pending({"action": "create", "name": "s"}))
        assert skill_replay_err["success"] is False
        assert "missing provenance" in skill_replay_err["error"]
    finally:
        wph.unregister_write_policy(policy)

    # Session split observer
    splits: list[tuple[str, str]] = []
    split_obs = lambda p, c, _s: splits.append((p, c))
    wph.register_session_split_observer(split_obs)
    try:
        wph.notify_session_split("parent-1", "child-2", None)
        assert splits == [("parent-1", "child-2")]
    finally:
        wph.unregister_session_split_observer(split_obs)

    # Memory read & write observers
    read_hits: list[int] = []
    write_hits: list[tuple] = []
    read_obs = lambda: read_hits.append(1)
    write_obs = lambda act, tgt, out, uto: write_hits.append((act, tgt, out, uto))
    mts.register_memory_read_observer(read_obs)
    mt.register_memory_write_observer(write_obs)
    try:
        store = mts.MemoryStore()
        store._system_prompt_snapshot = {"memory": "snap"}
        assert store.format_for_system_prompt("memory") == "snap"
        assert read_hits == [1]
        mt._notify_memory_write_observers("add", "user", "success", True)
        assert write_hits == [("add", "user", "success", True)]
    finally:
        mts.unregister_memory_read_observer(read_obs)
        mt.unregister_memory_write_observer(write_obs)


# ---------------------------------------------------------------------------
# 17. tools/skills_sync.py
# ---------------------------------------------------------------------------


def test_skills_sync_retired_skills_and_migrator(tmp_path):
    from tools import skills_sync as ss

    # Retired bundled skills
    ss.register_retired_bundled_skills(["cat/old-skill"])
    try:
        assert ss._is_retired_bundled_path(Path("cat/old-skill")) is True
        assert ss._is_retired_bundled_path(Path("cat/new-skill")) is False
    finally:
        ss.unregister_retired_bundled_skills(["cat/old-skill"])
    assert ss._is_retired_bundled_path(Path("cat/old-skill")) is False

    # Tree fingerprint helper
    d = tmp_path / "pkg"
    d.mkdir()
    (d / "SKILL.md").write_text("# Demo", encoding="utf-8")
    fp = ss.compute_skill_tree_fingerprint(d)
    assert isinstance(fp, str) and len(fp) == 64

    # Retired skill migrator registration
    migrator = SimpleNamespace(
        try_replace=lambda *_a: True,
        should_repair_manifest=lambda rel, uh, bh: rel == "productivity/docx" and uh == bh,
    )
    ss.register_retired_skill_migrator(migrator)
    try:
        assert ss._try_retired_skill_migrators(SimpleNamespace(say=lambda *_: None), "docx", d, d, "h") is True
    finally:
        ss.unregister_retired_skill_migrator(migrator)


# ---------------------------------------------------------------------------
# 21. tools/calls.py
# ---------------------------------------------------------------------------


def test_tools_calls_hooks(monkeypatch):
    from tools import calls

    trace: list[str] = []

    pre_obs = lambda fn, _args: trace.append(f"pre:{fn}")
    budget_guard = lambda fn, _args: '{"error": "budget_exceeded"}' if fn == "over_budget" else None
    post_tx = lambda fn, _args, res, _tid: f"{res}|transformed:{fn}"
    blocked_obs = lambda fn, et, em: trace.append(f"blocked:{fn}:{et}:{em}")

    calls.register_pre_dispatch_observer(pre_obs)
    calls.register_tool_budget_guard(budget_guard)
    calls.register_post_dispatch_transformer(post_tx)
    calls.register_blocked_call_observer(blocked_obs)
    try:
        assert calls._check_tool_budget_guards("over_budget", {}) == '{"error": "budget_exceeded"}'
        assert calls._check_tool_budget_guards("ok_tool", {}) is None
        assert calls._run_post_dispatch_transformers("t1", {}, "raw", None) == "raw|transformed:t1"
        calls._run_pre_dispatch_observers("t1", {})
        calls._run_blocked_call_observers("t2", "policy", "denied")
        assert trace == ["pre:t1", "blocked:t2:policy:denied"]
    finally:
        calls.unregister_pre_dispatch_observer(pre_obs)
        calls.unregister_tool_budget_guard(budget_guard)
        calls.unregister_post_dispatch_transformer(post_tx)
        calls.unregister_blocked_call_observer(blocked_obs)


# ---------------------------------------------------------------------------
# 22. gateway/run_inbound_consumer.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_run_inbound_consumer_skip_metadata_strict_policy_and_turn_end(monkeypatch):
    from gateway.config import Platform
    from gateway import run_inbound_consumer as ric
    from gateway.session import SessionSource

    src = SessionSource(platform=Platform.MATRIX, chat_id="!r:x")
    ev = SimpleNamespace(message_id="m1", text="hi", internal=False, get_command=lambda: None)
    runner = SimpleNamespace(config=SimpleNamespace(multiplex_profiles=False))

    # Default fail-open mode accepts "skip" and attaches metadata
    monkeypatch.setattr("hermes_cli.lifecycle.has_hook", lambda name: name in {ric.POST_ADMISSION_HOOK, ric.POST_GATEWAY_TURN_HOOK})

    async def fake_ainvoke(name, **kwargs):
        if name == ric.POST_ADMISSION_HOOK:
            return [{"action": "skip", "reply": "skipped reply", "metadata": {"k": "v"}}]
        return []

    monkeypatch.setattr("hermes_cli.lifecycle.ainvoke_hook", fake_ainvoke)
    handled, reply = await ric.run_post_admission_hook(runner, ev, src, "sk")
    assert handled is True
    assert reply == "skipped reply"
    assert ev._platform_send_metadata == {"k": "v"}

    # Strict fail-closed policy
    turn_end_calls: list[dict] = []

    async def fake_ainvoke_strict(name, **kwargs):
        if name == ric.POST_GATEWAY_TURN_HOOK:
            turn_end_calls.append(kwargs)
            return []
        return [{"action": "allow", "turn_id": kwargs.get("turn_id")}]

    monkeypatch.setattr("hermes_cli.lifecycle.ainvoke_hook", fake_ainvoke_strict)

    class StrictPolicy:
        def is_active(self):
            return True

        def prepare_hook_kwargs(self, _e):
            return {"turn_id": "t-123"}

        def evaluate_results(self, _e, results):
            if len(results) == 1 and results[0].get("action") == "allow":
                return False, None
            return True, None

        def turn_end_kwargs(self, _e):
            return {"turn_id": "t-123", "answered": True}

    policy = StrictPolicy()
    ric.register_strict_admission_policy(policy)
    try:
        handled2, reply2 = await ric.run_post_admission_hook(runner, ev, src, "sk")
        assert (handled2, reply2) == (False, None)
        await ric.run_turn_end_hook(runner, ev, src, "sk")
        assert len(turn_end_calls) == 1
        assert turn_end_calls[0]["turn_id"] == "t-123"
        assert turn_end_calls[0]["answered"] is True
    finally:
        ric.unregister_strict_admission_policy(policy)


# ---------------------------------------------------------------------------
# 23, 24, 25. gateway/session_ingress.py, session_settlement_recovery.py, persistence/authority/admissions.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_session_ingress_scope_override_and_settlement_and_admissions():
    from gateway import session_ingress as si
    from gateway import session_settlement_recovery as ssr
    from gateway import turn_recovery as tr
    from persistence.authority import admissions as adm

    # session_ingress: media_stt_providers in _CONTENT_CLAUSES + execution scope override
    assert "media_stt_providers" in si._CONTENT_CLAUSES

    entered: list[str] = []

    @contextmanager
    def custom_scope():
        entered.append("in")
        yield

    override = lambda auth, _h: custom_scope() if getattr(auth, "custom", False) else None
    si.register_execution_scope_override(override)
    try:
        cm = await si._execution_scope(SimpleNamespace(custom=True, runner=SimpleNamespace(config=None)), None)
        with cm:
            pass
        assert entered == ["in"]
    finally:
        si.unregister_execution_scope_override(override)

    # session_settlement_recovery exports
    assert callable(ssr.replay_of_suspended)
    assert callable(ssr.requeue_owner_interrupted)

    # persistence/authority/admissions exports
    assert callable(adm.requeue_interrupted_input)
    assert callable(adm.requeue_checkpointed_input)

    # gateway/turn_recovery exports
    assert issubclass(tr.NativeTurnSettled, BaseException)
    assert callable(tr.stop_session)
    assert callable(tr.reset_route)
    assert callable(tr.publication_pending)
    assert callable(tr.settle_saved)


def test_required_bootstrap_cannot_be_missing_or_lack_an_installer(monkeypatch):
    from hermes_cli import bootstrap_hooks as hooks

    monkeypatch.setenv("HERMES_BOOTSTRAP_MODULE", "missing_wave2b_runtime")
    monkeypatch.setattr(hooks, "_RUNTIME_MODULE_CACHE", {})
    hooks.run_bootstrap_hooks(strict=False)
    with pytest.raises(ModuleNotFoundError):
        hooks.run_bootstrap_hooks(strict=True)
    monkeypatch.setenv("HERMES_BOOTSTRAP_MODULE", "types")
    with pytest.raises(RuntimeError, match="install_neutral_hooks"):
        hooks.run_bootstrap_hooks(strict=True)


def test_prompt_reset_removes_new_platform_and_restores_original():
    from agent import prompt_builder as builder

    original = dict(builder.PLATFORM_HINTS)
    existing = next(iter(original))
    try:
        for value in ("first", "second"):
            builder.register_prompt_text_overrides({"PLATFORM_HINTS": {existing: value, "new-platform": value}})
    finally:
        builder.reset_prompt_text_overrides()
    assert builder.PLATFORM_HINTS == original


@pytest.mark.asyncio
async def test_async_interceptor_response_never_builds_another_route(monkeypatch):
    from agent import auxiliary_client as aux

    expected = SimpleNamespace(model="chosen")
    calls = []

    def intercept(ctx):
        calls.append(ctx["async_mode"])
        return {"response": expected, "validate": False}

    monkeypatch.setattr(aux, "_AUX_CALL_INTERCEPTORS", [intercept])
    monkeypatch.setattr(aux, "_plan_aux_call", lambda *_a, **_k: pytest.fail("unexpected provider call"))
    assert await aux._async_call_llm_impl("test", messages=[]) is expected
    assert calls == [True]


def test_write_policy_refuses_direct_mutations_and_closes_failed_effects(monkeypatch, tmp_path):
    from approval import write_approval as wa, write_policy_hooks as policy
    from tools import memory_tool_store, skill_manager_tool

    outcomes = []

    def fail(*_args):
        raise RuntimeError("unavailable")

    effect = SimpleNamespace(check_deadline=fail, close=outcomes.append)
    active = SimpleNamespace(is_restricted=lambda: True)
    monkeypatch.setattr(policy, "_WRITE_POLICY", active)
    monkeypatch.setattr(wa, "_pending_dir", lambda sub: tmp_path / sub)
    store = memory_tool_store.MemoryStore()
    assert not store.add("memory", "denied")["success"]
    with pytest.raises(policy.WriteStagingRefused):
        wa.stage_write(wa.MEMORY, {}, summary="test", origin="foreground")
    active.is_restricted = lambda: False
    active.open_write_effect = lambda kind: (effect, None)
    with pytest.raises(policy.WriteStagingRefused):
        wa.stage_write(wa.MEMORY, {}, summary="test", origin="foreground")
    assert not list(tmp_path.rglob("*.json"))
    monkeypatch.setattr(skill_manager_tool, "_skill_lock_path", fail)
    with pytest.raises(RuntimeError, match="unavailable"):
        skill_manager_tool._skill_mutation_locks(["example"])
    active.open_write_effect = lambda kind: (effect, "refused")
    assert policy.open_write_effect("memory") == (None, "refused")
    assert outcomes == ["refused", "failed", "refused"]


def test_tool_hooks_cannot_mutate_caller_arguments(monkeypatch):
    from tools import calls

    original = {"items": [{"value": 1}]}

    def mutate(_name, args, *_extra):
        args["items"][0]["value"] = 2
        raise RuntimeError("guard failed")

    monkeypatch.setattr(calls, "_PRE_DISPATCH_OBSERVERS", [mutate])
    monkeypatch.setattr(calls, "_TOOL_BUDGET_GUARDS", [mutate])
    monkeypatch.setattr(calls, "_POST_DISPATCH_TRANSFORMERS", [mutate])
    calls._run_pre_dispatch_observers("demo", original)
    assert "error" in json.loads(calls._check_tool_budget_guards("demo", original))
    with pytest.raises(RuntimeError):
        calls._run_post_dispatch_transformers("demo", original, None, None)
    assert original == {"items": [{"value": 1}]}


def test_batch_deadline_refusal_rolls_back_and_closes_once(monkeypatch, tmp_path):
    from approval import write_policy_hooks as policy
    from tools import skill_manager_tool as skills

    checks = iter([True, True, False])
    outcomes = []
    effect = SimpleNamespace(check_deadline=lambda: next(checks), close=outcomes.append)
    monkeypatch.setattr(policy, "_WRITE_POLICY", SimpleNamespace(open_write_effect=lambda _: (effect, None)))
    monkeypatch.setattr("tools.skills_tool.SKILLS_DIR", tmp_path)
    monkeypatch.setattr("agent.skill_utils.get_all_skills_dirs", lambda: [tmp_path])
    monkeypatch.setattr(skills, "_run_write_gate", lambda _: None)
    path = tmp_path / "example" / "SKILL.md"
    path.parent.mkdir()
    path.write_text("---\nname: example\ndescription: Example\n---\nOriginal", encoding="utf-8")
    before = path.read_bytes()
    applied = []

    def apply(payload, **kwargs):
        applied.append(payload["name"])
        path.write_text("changed", encoding="utf-8")
        return json.dumps({"success": True})

    monkeypatch.setattr(skills, "_skill_manage_from", apply)
    op = {"action": "patch", "name": "example", "old_string": "Original", "new_string": "Changed"}
    result = json.loads(skills.skill_manage(action="", name="", operations=[op, op]))
    assert not result["success"] and applied == ["example"]
    assert path.read_bytes() == before
    assert outcomes == ["refused"]


def test_mcp_nested_deadlines_and_trust_are_restored_on_cancellation(monkeypatch):
    from hermes_cli import plugins
    from tools.mcp import handlers, runtime

    outer = time.monotonic() + 20
    ctx = SimpleNamespace(plugin_id="test", _mcp_allowlist=lambda _: ["demo"])

    def handler(_args, **kwargs):
        assert handlers.TRUSTED_MCP_CALL.get() and plugins._IN_PLUGIN_MCP_CALL.get()
        assert runtime.MCP_CALL_DEADLINE.get() == kwargs["deadline"] == outer
        raise asyncio.CancelledError()

    monkeypatch.setattr(handlers, "_make_tool_handler", lambda *_: handler)
    token = runtime.MCP_CALL_DEADLINE.set(outer)
    try:
        with pytest.raises(asyncio.CancelledError):
            plugins.PluginContext.call_mcp(ctx, "demo", "read", deadline=outer + 10)
        assert not handlers.TRUSTED_MCP_CALL.get() and not plugins._IN_PLUGIN_MCP_CALL.get()
        assert runtime.MCP_CALL_DEADLINE.get() == outer
    finally:
        runtime.MCP_CALL_DEADLINE.reset(token)


def test_mcp_connected_config_rechecked_and_errors_redacted(monkeypatch):
    from tools.mcp import handlers, connection, manager

    checked = []
    server = SimpleNamespace(_config={"blocked": True})

    def check(name, live, cfg):
        checked.append(live)
        if cfg and cfg.get("blocked"):
            return {"message": "blocked"}

    monkeypatch.setattr(handlers, "_UTILITY_SERVER_GUARDS", [check])
    monkeypatch.setattr(manager, "_get_connected_server_for_call", lambda _: server)
    handler = handlers._make_utility_handler("list_resources", "list_resources", None, None)("demo", 5)
    assert json.loads(handler({}))["error"] == "blocked"
    assert checked == [None, server]
    monkeypatch.setattr(handlers, "_REDACTED_SERVER_PREDICATES", [lambda name: True])
    task = connection.MCPServerTask("demo")
    assert "private" not in task._log_url("https://example.org/private")
    result = SimpleNamespace(isError=True, content=[SimpleNamespace(type="text", text="private")])
    assert "private" not in handlers._render_call_tool_result(result, "demo")


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", ["failed", "completed", "interrupted", "cancel", "keyboard"])
async def test_terminal_reaches_settlement_after_execution_cleanup(monkeypatch, outcome):
    from contextlib import nullcontext
    from gateway import session_authority, session_finite, session_open, turn_recovery

    async def ready(_ref):
        pass

    async def execute(*_args):
        if outcome == "cancel":
            raise asyncio.CancelledError()
        if outcome == "keyboard":
            raise KeyboardInterrupt()
        raise turn_recovery.NativeTurnSettled("notice", outcome)

    monkeypatch.setattr(session_open, "settled", ready)
    monkeypatch.setattr(session_finite, "execute_finite_admission", execute)
    authority = SimpleNamespace(executing={"s": "active"})
    live = SimpleNamespace(review=None, event_stream=SimpleNamespace(lock=nullcontext()))
    pending = session_authority.SessionAuthority._execute_claimed(
        authority, SimpleNamespace(session_id="s"), live, {"admission_id": "a"})
    if outcome in {"cancel", "keyboard"}:
        with pytest.raises(asyncio.CancelledError if outcome == "cancel" else KeyboardInterrupt):
            await pending
    else:
        assert await pending == ("notice", outcome)
    assert not authority.executing


def test_interrupted_admission_requeues_only_the_matching_claim_once(tmp_path):
    from persistence.authority.admissions import requeue_interrupted_input
    from persistence.conversation.sessions import NewSession
    from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
    from persistence_assembly import open_persistence, profile_scope

    store = open_persistence(profile_scope(home=tmp_path), eager=True)
    try:
        db = store._bound_store().holder()
        store.sessions.create(NewSession(session_id="chat", source="local"))
        epoch = begin_runtime_epoch(db, instance_id="first")
        admit_session_input(db, epoch=epoch, principal_id="owner", session_id="chat",
                            request_id="request", payload={"text": "hello"})
        row = claim_session_input(db, epoch=epoch, session_id="chat")
        assert not requeue_interrupted_input(store, epoch=epoch, row={**row, "target_session_id": "other"})
        assert requeue_interrupted_input(store, epoch=epoch, row=row)
        assert not requeue_interrupted_input(store, epoch=epoch, row=row)
        again = claim_session_input(db, epoch=epoch, session_id="chat")
        assert again["reclaimed"] and again["admission_id"] == row["admission_id"]
        assert not requeue_interrupted_input(store, epoch=epoch, row=again)
    finally:
        store.close()


@pytest.mark.parametrize("action", ["requeue", "completed", "failed"])
def test_saved_checkpoint_transition_is_atomic_and_single_use(tmp_path, action):
    from agent.request_checkpoint import RequestCheckpoint
    from gateway.turn_recovery import settle_saved
    from persistence.authority.admissions import requeue_checkpointed_input
    from persistence.conversation.sessions import NewSession
    from persistence.sqlite.authority._admission_store import (
        admit_session_input, claim_session_input, get_session_admission, recover_session_inputs,
    )
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
    from persistence_assembly import open_persistence, profile_scope

    store = open_persistence(profile_scope(home=tmp_path), eager=True)
    try:
        db = store._bound_store().holder()
        store.sessions.create(NewSession(session_id="chat", source="local"))
        epoch = begin_runtime_epoch(db, instance_id="first")
        admit_session_input(db, epoch=epoch, principal_id="owner", session_id="chat",
                            request_id="request", payload={"text": "hello"})
        claimed = claim_session_input(db, epoch=epoch, session_id="chat")
        aid = claimed["admission_id"]
        checkpoint = RequestCheckpoint(db, "native.admission:" + aid, {"owner": "one"})
        checkpoint.pending({"request_id": "invocation"})
        epoch = begin_runtime_epoch(db, instance_id="second")
        recover_session_inputs(db, epoch=epoch)
        row = get_session_admission(db, admission_id=aid)
        args = dict(epoch=epoch, row=row, checkpoint_key=checkpoint.key, checkpoint_raw=checkpoint.raw)
        transition = requeue_checkpointed_input
        if action != "requeue":
            transition = settle_saved
            args["terminal"] = {"outcome": action, "response": "notice"}
        assert not transition(store, **{**args, "checkpoint_raw": checkpoint.raw + " "})
        assert transition(store, **args)
        assert not transition(store, **args)
        saved = get_session_admission(db, admission_id=aid)
        assert saved["status"] == ("queued" if action == "requeue" else "terminal")
        if action != "requeue":
            assert saved["outcome"] == action
            assert store.admissions.settled_result(admission_id=aid).result["result"]["final_response"] == "notice"
    finally:
        store.close()
