"""Unit tests for Wave 2A Tier-1 neutral extension hooks and config knobs.

Every hook is verified in both:
1. Default stock mode (no hook/env knob registered -> unchanged Hermes behavior).
2. Custom hook / config override mode (registered callback or neutral env knob active).
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest


def test_event_and_run_busy_media_stt_providers():
    from gateway.platforms.event import MessageEvent, MessageType, ProcessingOutcome
    from gateway.run_busy import GatewayBusySessionMixin

    assert ProcessingOutcome.NO_RESPONSE.value == "no_response"
    ev = MessageEvent(
        text="hello",
        message_type=MessageType.VOICE,
        media_urls=["/tmp/a.ogg"],
        media_types=["audio/ogg"],
        media_stt_providers=["openrouter"],
        media_event_ids=["$ev1"],
    )
    assert ev._merged_owner_event_count == 0
    assert ev._owner_event_binding_lost is False
    queued = GatewayBusySessionMixin._queued_turn_event(ev, "hello", has_media=True)
    assert queued.media_stt_providers == ["openrouter"]
    assert queued.media_event_ids == ["$ev1"]


@pytest.mark.asyncio
async def test_voice_approval_follows_merged_clip_through_gateway(tmp_path, monkeypatch):
    from gateway import run, session_envelope
    from gateway.platforms.event import MessageEvent, MessageType
    from speech.transcription import transcriber

    clip = str(tmp_path / "voice.ogg")
    event = MessageEvent(text="", message_type=MessageType.DOCUMENT,
                         media_urls=["https://example.invalid/file"], media_types=["application/pdf"])
    event.extend_media(MessageEvent(text="", message_type=MessageType.VOICE, media_urls=[clip],
                                    media_types=["audio/ogg"], media_stt_providers=["groq"], media_event_ids=["m2"]))
    assert event.media_stt_providers == [None, "groq"]
    assert event.media_event_ids == [None, "m2"]
    event = session_envelope._drop_remote_media(event)
    assert event.media_stt_providers == ["groq"] and event.media_event_ids == ["m2"]
    runner = run.GatewayRunner.__new__(run.GatewayRunner)
    runner.config = SimpleNamespace(stt_enabled=True)
    runner._should_echo_stt_transcripts = lambda: False
    assert runner._classify_inbound_media(event, False)[1:3] == ([clip], [])
    calls = []

    def transcribe(path, model, source, **kwargs):
        calls.append((path, kwargs))
        return {"success": False, "error_type": "provider_changed"}

    monkeypatch.setattr(transcriber, "transcribe_audio", transcribe)
    monkeypatch.setattr(transcriber, "transcribe_audio_local_fallback", lambda *_: pytest.fail("unexpected fallback"))
    await runner._enrich_inbound_voice(event, None, "", [clip])
    await runner._transcribe_pending_audio_event_once(event)
    assert calls == [(clip, {"expected_provider": "groq"})] * 2


def test_conversation_read_observer_hook(monkeypatch):
    from persistence.sqlite.conversation._store import messages as msg_store

    calls: list[str] = []

    def obs():
        calls.append("read")

    # Stock default: no observer called when unregistered.
    monkeypatch.setattr("agent.memory_run_lifecycle.assert_session_current", lambda *_a, **_kw: None)
    monkeypatch.setattr(msg_store, "_fetch_conversation_rows", lambda *_a, **_kw: [])
    monkeypatch.setattr(msg_store, "_rows_to_conversation", lambda *_a, **_kw: [])

    assert msg_store.get_messages_as_conversation(SimpleNamespace(), "s1") == []
    assert calls == []

    msg_store.register_conversation_read_observer(obs)
    try:
        assert msg_store.get_messages_as_conversation(SimpleNamespace(), "s1") == []
        assert calls == ["read"]
    finally:
        msg_store.unregister_conversation_read_observer(obs)

    assert msg_store.get_messages_as_conversation(SimpleNamespace(), "s1") == []
    assert calls == ["read"]


def test_session_search_policy_unchanged_post_check(monkeypatch):
    from tools import session_search_tool as sst

    monkeypatch.setattr(sst, "_dispatch", lambda *_a, **_kw: json.dumps({"results": []}))
    monkeypatch.setattr("tools.atum_advisory_search.include_source", lambda r, **_kw: r)

    # Stock persistence without policy_unchanged() succeeds normally.
    out_default = json.loads(sst.session_search(query="hi", persistence=SimpleNamespace()))
    assert out_default == {"results": []}

    # Wrapped persistence whose policy changed mid-read fails closed.
    class ChangingPolicyView:
        def policy_unchanged(self) -> bool:
            return False

    sst.set_search_persistence_wrapper(lambda _p: ChangingPolicyView())
    try:
        out_changed = json.loads(sst.session_search(query="hi", persistence=SimpleNamespace()))
        assert out_changed["success"] is False
        assert "error" in out_changed
    finally:
        sst.set_search_persistence_wrapper(None)


def test_model_display_formatter_and_inventory_hook():
    from hermes_cli import model_switch as ms

    # Stock default behavior unchanged.
    assert ms.format_model_for_display("custom/model-x") == "custom/model-x"
    assert ms.format_model_for_display("custom/model-x", provider="managed-demo") == "custom/model-x"
    assert ms.model_display_names_for_provider("managed-demo", ["m1"]) is None

    ms.register_model_display_formatter(
        "managed-demo",
        lambda name: {"m1": "Friendly M1"}.get(name, "Managed Model"),
        display_names=lambda models: {m: f"Friendly {m}" for m in models if m in {"m1", "m2"}},
    )
    try:
        assert ms.format_model_for_display("m1", provider="managed-demo") == "Friendly M1"
        assert ms.format_model_for_display("other", provider="managed-demo") == "Managed Model"
        assert ms.format_model_for_display("m1", provider="openai") == "m1"
        assert ms.model_display_names_for_provider("managed-demo", ["m1", "m3"]) == {"m1": "Friendly m1"}
    finally:
        ms.unregister_model_display_formatter("managed-demo")

    assert ms.format_model_for_display("m1", provider="managed-demo") == "m1"


def test_session_cron_run_job_flags_hook():
    from gateway import session_cron

    base = session_cron.run_job_flags()
    assert "_owner_interrupted" in base
    assert "_custom_deferred" not in base

    session_cron.register_run_job_flags("_custom_deferred", "_custom_consent")
    try:
        updated = session_cron.run_job_flags()
        assert "_custom_deferred" in updated
        assert "_custom_consent" in updated
    finally:
        session_cron.unregister_run_job_flags("_custom_deferred", "_custom_consent")

    assert session_cron.run_job_flags() == base


def test_file_safety_persistent_path_and_sensitive_read_hook(tmp_path, monkeypatch):
    from agent import file_safety
    from tools.builtin.files import guards

    home = tmp_path / "hermes_home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    (home / "SOUL.md").write_text("soul", encoding="utf-8")
    (home / "google_token.json").write_text("{}", encoding="utf-8")
    (home / "custom_secret.json").write_text("{}", encoding="utf-8")

    assert file_safety.is_persistent_hermes_path(str(home / "SOUL.md")) is True
    assert file_safety.is_persistent_hermes_path(str(tmp_path / "notes.txt")) is False
    assert file_safety.get_read_block_error(str(home / "google_token.json")) is not None

    # Extra registered sensitive filename hook.
    assert file_safety.get_read_block_error(str(home / "custom_secret.json")) is None
    file_safety.register_sensitive_read_filenames(["custom_secret.json"])
    try:
        assert file_safety.get_read_block_error(str(home / "custom_secret.json")) is not None
    finally:
        file_safety.unregister_sensitive_read_filenames(["custom_secret.json"])
    assert file_safety.get_read_block_error(str(home / "custom_secret.json")) is None

    # File write guard hook.
    def deny_marker(filepath, _candidates, _task_id):
        return "Blocked by custom guard" if filepath.endswith(".blocked") else None

    target = str(tmp_path / "demo.blocked")
    assert guards._check_sensitive_path(target) is None
    guards.register_file_write_guard(deny_marker)
    try:
        assert guards._check_sensitive_path(target) == "Blocked by custom guard"
    finally:
        guards.unregister_file_write_guard(deny_marker)
    assert guards._check_sensitive_path(target) is None


def test_user_device_schema_preserves_registry_owned_device(monkeypatch):
    from tools.user_device import schema as ud_schema

    monkeypatch.setattr(ud_schema, "agent_user_device", lambda _a: None)
    monkeypatch.setattr(ud_schema, "agent_machines", lambda _a: ())
    monkeypatch.setattr(
        ud_schema.registry,
        "get_schema",
        lambda name: {"parameters": {"properties": {"device": {"type": "string"}}}} if name == "terminal" else None,
    )
    tool = {
        "type": "function",
        "function": {
            "name": "terminal",
            "parameters": {"properties": {"command": {"type": "string"}, "device": {"type": "string"}}},
        },
    }
    result = ud_schema.apply_device_parameter(SimpleNamespace(), [tool])
    assert "device" in result[0]["function"]["parameters"]["properties"]


def test_openrouter_image_gen_payload_hook():
    from plugins.image_gen.openrouter import _CHAT_ONLY_MODELS, _build_providers

    assert "google/gemini-3.1-flash-image" in _CHAT_ONLY_MODELS
    provider = _build_providers()[0]
    payload: dict = {"model": "x"}
    # Stock hook is a no-op.
    provider._configure_generation_payload(payload, {})
    assert payload == {"model": "x"}


def test_subagents_blocked_tools_and_disabled_filter_hooks():
    from agent.subagents import toolsets as sub_ts

    assert "custom_owner_tool" not in sub_ts._all_blocked_tools()
    sub_ts.register_subagent_blocked_tools(["custom_owner_tool"])
    try:
        assert "custom_owner_tool" in sub_ts._all_blocked_tools()
    finally:
        sub_ts.unregister_subagent_blocked_tools(["custom_owner_tool"])
    assert "custom_owner_tool" not in sub_ts._all_blocked_tools()

    def disable_demo(_parent_toolsets):
        return ["mcp-demo-extra"]

    parent = SimpleNamespace(enabled_toolsets=["terminal", "file"], disabled_toolsets=[])
    _, disabled_default = sub_ts._resolve_child_toolsets(parent, None, "leaf")
    assert "mcp-demo-extra" not in disabled_default

    sub_ts.register_subagent_disabled_toolset_filter(disable_demo)
    try:
        _, disabled_hooked = sub_ts._resolve_child_toolsets(parent, None, "leaf")
        assert "mcp-demo-extra" in disabled_hooked
    finally:
        sub_ts.unregister_subagent_disabled_toolset_filter(disable_demo)


def test_memory_manager_write_gate_and_read_observer_hooks():
    from agent import memory_manager as mm

    mgr = mm.MemoryManager()
    dummy_provider = SimpleNamespace(
        name="builtin",
        system_prompt_block=lambda: "block",
        prefetch=lambda q, session_id="": f"prefetched:{q}",
    )
    mgr._providers = [dummy_provider]
    mgr._bound_scope = None

    # Stock default allows hooks and triggers no read observer.
    assert mgr._owner_allows("sync_turn") is True

    reads: list[str] = []
    mm.register_memory_read_observer(lambda: reads.append("r"))
    gate = lambda hook: False
    mm.register_memory_write_gate(gate)
    try:
        # Write/lifecycle hooks are blocked; read-only hooks remain allowed.
        assert mgr._owner_allows("sync_turn") is False
        assert mgr._owner_allows("prefetch") is True
        assert mgr._owner_allows("assert_run_authority") is True
        assert mgr.build_system_prompt() == "block"
        assert mgr.prefetch_all("hello") == "prefetched:hello"
        assert len(reads) == 2
    finally:
        mm.unregister_memory_write_gate(gate)
        mm._MEMORY_READ_OBSERVERS.clear()

    assert mgr._owner_allows("sync_turn") is True


def test_local_env_policy_and_terminal_env_hooks(monkeypatch):
    from terminal_backends import local as local_backend
    from terminal_backends import local_env_policy as policy

    variables = {"demo_named_value": "sample", "DEMO_NAMED_VALUE_2": "sample", "DEMO_NEVER_PASS": "sample"}
    policy.register_secret_env_names("DEMO_NAMED_VALUE")
    policy.register_secret_env_names("DEMO_NEVER_PASS", always_strip=True)
    try:
        assert variables.keys().isdisjoint(local_backend._sanitize_subprocess_env(variables))
        assert variables.keys().isdisjoint(local_backend.hermes_subprocess_env(base_env=variables))
        inherited = local_backend.hermes_subprocess_env(base_env=variables, inherit_credentials=True)
        assert "demo_named_value" in inherited and "DEMO_NEVER_PASS" not in inherited
    finally:
        policy.unregister_secret_env_names("DEMO_NAMED_VALUE", "DEMO_NEVER_PASS")
    assert variables.items() <= local_backend._sanitize_subprocess_env(variables).items()

    assert policy._is_hermes_internal_secret("CUSTOM_SECRET_PREFIX_TOKEN") is False
    assert policy._is_always_strip("CUSTOM_ALWAYS_STRIP_KEY") is False

    policy.register_secret_env_names("CUSTOM_ALWAYS_STRIP_KEY", always_strip=True)
    policy.register_secret_env_prefixes("CUSTOM_SECRET_PREFIX_")
    try:
        assert policy._is_always_strip("CUSTOM_ALWAYS_STRIP_KEY") is True
        assert policy._is_hermes_internal_secret("CUSTOM_SECRET_PREFIX_TOKEN") is True
    finally:
        policy.unregister_secret_env_names("CUSTOM_ALWAYS_STRIP_KEY")
        policy.unregister_secret_env_prefixes("CUSTOM_SECRET_PREFIX_")

    monkeypatch.setenv("HERMES_EXTRA_SECRET_ENV_PREFIXES", "ENV_PREFIX_SECRET_")
    assert policy._is_hermes_internal_secret("ENV_PREFIX_SECRET_1") is True

    # Bot desktop env hook inside _with_bot_desktop_env.
    monkeypatch.setattr("bots.desktop.runtime.host_published_env", lambda: {"DISPLAY": ":42"})
    marked: list[dict] = []

    def mark_hook(env_dict: dict) -> None:
        env_dict["CUSTOM_BOT_MARK"] = "1"
        marked.append(dict(env_dict))

    out_default = local_backend._with_bot_desktop_env({"WAYLAND_DISPLAY": "w0"})
    assert out_default["DISPLAY"] == ":42"
    assert "WAYLAND_DISPLAY" not in out_default
    assert "CUSTOM_BOT_MARK" not in out_default

    local_backend.register_bot_desktop_env_hook(mark_hook)
    try:
        out_hooked = local_backend._with_bot_desktop_env({})
        assert out_hooked["DISPLAY"] == ":42"
        assert out_hooked["CUSTOM_BOT_MARK"] == "1"
        assert len(marked) == 1
    finally:
        local_backend.unregister_bot_desktop_env_hook(mark_hook)


def test_gateway_response_text_sanitizer_and_stt_input():
    from gateway import run as gw_run
    from gateway.platforms.event import MessageEvent, MessageType

    ev = MessageEvent(
        text="",
        message_type=MessageType.DOCUMENT,
        media_urls=["/tmp/voice.ogg"],
        media_types=["application/octet-stream"],
        media_stt_providers=["openrouter"],
    )
    assert gw_run._event_media_is_stt_input(ev, 0) is True

    assert gw_run._sanitize_gateway_final_response("matrix", "hi ::directive::") == "hi ::directive::"

    def strip_directive(text: str) -> str:
        return text.replace("::directive::", "").strip()

    gw_run.register_response_text_sanitizer(strip_directive)
    try:
        assert gw_run._sanitize_gateway_final_response("matrix", "hi ::directive::") == "hi"
        assert gw_run._sanitize_gateway_final_response("matrix", "::directive::") == ""
    finally:
        gw_run.unregister_response_text_sanitizer(strip_directive)


def test_session_envelope_extension_and_epoch0_restore():
    from gateway import session_envelope as se
    from gateway.config import Platform
    from gateway.platforms.event import MessageEvent
    from gateway.session import SessionSource

    # Validation for media_stt_providers.
    bad_ev = MessageEvent(
        text="x",
        media_urls=["/tmp/a.ogg"],
        media_stt_providers=["x" * 33],
    )
    assert se._media_clause(bad_ev) == "media_stt_providers"

    # Extension serialize/restore round-trip.
    restored_values: list = []
    se.register_envelope_extension(
        "demo_ext",
        serialize=lambda ev: getattr(ev.source, "demo_ext", None),
        restore=lambda src, val: restored_values.append((src.chat_id, val)),
    )
    try:
        payload = {
            "text": "hello",
            "native_text_v1": {
                "source": {
                    "platform": Platform.MATRIX.value,
                    "chat_id": "!room:example.org",
                    "chat_type": "dm",
                    "is_bot": False,
                },
                "route": "r1",
                "event": {},
                "timestamp": "1970-01-01T00:00:00+00:00",
                "demo_ext": {"k": "v"},
            },
        }
        ev = se.restore_native(payload)
        assert restored_values == [("!room:example.org", {"k": "v"})]
        # Stock default preserves epoch 0 verbatim.
        assert ev.timestamp.timestamp() == 0

        # Opt-in timestamp resolver can map epoch 0 to local current time.
        from datetime import datetime as _dt

        se.register_envelope_timestamp_resolver(
            lambda ts: _dt.now() if ts.tzinfo is not None and ts.timestamp() == 0 else ts
        )
        try:
            ev_resolved = se.restore_native(payload)
            assert ev_resolved.timestamp.year >= 2020
        finally:
            se.unregister_envelope_timestamp_resolver()
    finally:
        se.unregister_envelope_extension("demo_ext")


def test_mcp_auth_error_predicate_hook():
    from tools.mcp import errors as mcp_errors

    class FakeHttpErr(Exception):
        def __init__(self, status_code: int):
            self.response = SimpleNamespace(status_code=status_code)

    orig = mcp_errors._AUTH_ERROR_TYPES
    mcp_errors._AUTH_ERROR_TYPES = ((FakeHttpErr,), (FakeHttpErr,))
    try:
        assert mcp_errors._is_auth_error(FakeHttpErr(401)) is True
        assert mcp_errors._is_auth_error(FakeHttpErr(403), server_name="srv-1") is False

        pred = lambda server, status: server == "srv-1" and status == 403
        mcp_errors.register_mcp_auth_error_predicate(pred)
        try:
            assert mcp_errors._is_auth_error(FakeHttpErr(403), server_name="srv-1") is True
            assert mcp_errors._is_auth_error(FakeHttpErr(403), server_name="srv-2") is False
            from tools.mcp import handlers, policy
            statuses = {"call": 403}
            assert not handlers._claim_tool_call_401(statuses, "srv-2")
            assert handlers._claim_tool_call_401(statuses, "srv-1")
            assert not statuses
            assert policy.classify_retry_safety("srv-1", "demo", exc=FakeHttpErr(403)) is policy.RetrySafety.PRE_DISPATCH
        finally:
            mcp_errors.unregister_mcp_auth_error_predicate(pred)
    finally:
        mcp_errors._AUTH_ERROR_TYPES = orig


def test_route_binding_guard_hook():
    from agent import route_binding

    guard = lambda _agent, _entry, provider, _model: provider != "blocked-provider"
    route_binding.register_route_binding_guard(guard)
    try:
        res = route_binding.bind_route_entry(SimpleNamespace(provider="p"), {}, "blocked-provider", "m")
        assert res is None
    finally:
        route_binding.unregister_route_binding_guard(guard)


def test_managed_config_stager_hook(monkeypatch):
    from hermes_cli import managed_scope as ms

    monkeypatch.setattr(
        "hermes_cli.config_backend.get_config_backend",
        lambda: SimpleNamespace(honors_managed_config=lambda: True),
    )
    monkeypatch.setattr(ms, "_load_managed_file", lambda *_a, **_kw: {"a": 1})

    seen: list[dict] = []

    def stager(cfg: dict) -> None:
        cfg["staged"] = True
        seen.append(dict(cfg))

    assert ms.load_managed_config() == {"a": 1}
    ms.register_managed_config_stager(stager)
    try:
        assert ms.load_managed_config() == {"a": 1, "staged": True}
        assert len(seen) == 1
        # strict=True does not run stagers.
        assert ms.load_managed_config(strict=True) == {"a": 1}
    finally:
        ms.unregister_managed_config_stager(stager)


def test_provider_custody_guard_and_env_knob(tmp_path, monkeypatch):
    from hermes_cli import auth, chatgpt_carry

    home = tmp_path / "profile"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.delenv("HERMES_DISABLE_CODEX_LOCAL_CUSTODY", raising=False)
    monkeypatch.delenv("HERMES_CODEX_CUSTODY_DISABLED_MESSAGE", raising=False)

    # Stock default: not retired.
    assert auth._codex_custody_retired({}) is False

    # Neutral env knob disables local custody.
    monkeypatch.setenv("HERMES_DISABLE_CODEX_LOCAL_CUSTODY", "1")
    monkeypatch.setenv("HERMES_CODEX_CUSTODY_DISABLED_MESSAGE", "Managed externally.")
    assert auth._codex_custody_retired({}) is True
    with pytest.raises(auth.AuthError) as exc_info:
        auth._require_codex_local_custody()
    assert exc_info.value.code == "codex_carried"
    assert "Managed externally." in str(exc_info.value)
    assert chatgpt_carry.transition(home, "begin") == {"state": "retired"}
    assert chatgpt_carry.transition(home, "rollback") == {"state": "retired"}
    monkeypatch.delenv("HERMES_DISABLE_CODEX_LOCAL_CUSTODY", raising=False)

    # Registered custody guard hook.
    auth.register_provider_custody_guard("openai-codex", lambda _s: "Guard blocked.")
    try:
        assert auth._codex_custody_retired({}) is True
        assert auth.get_codex_auth_status()["state"] == "carried"
        assert auth.read_credential_pool("openai-codex") == []
    finally:
        auth.unregister_provider_custody_guard("openai-codex")
    assert auth._codex_custody_retired({}) is False


def test_single_seat_retains_all_paused_batches_until_resume_succeeds(tmp_path, monkeypatch):
    from bots.desktop import lease

    monkeypatch.setenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", "1")
    profile = str(tmp_path)
    batches = [(11, 1.0), (12, 2.0)]
    attempts = []

    def prepare(home, remember):
        remember(batches[:1])
        remember(batches[1:])

    def resume(identities):
        attempts.append(identities)
        if len(attempts) == 1:
            raise RuntimeError("interrupted")

    lease.register_takeover_hooks(prepare=prepare, resume=resume)
    try:
        lease.acquire("viewer", profile_key=profile)
        assert lease.get(profile).paused_processes == batches
        with pytest.raises(RuntimeError, match="interrupted"):
            lease.release("viewer", profile_key=profile)
        interrupted = lease.get(profile)
        assert interrupted.paused_processes == batches
        assert lease.release(profile_key=profile).epoch == interrupted.epoch
        assert lease.get(profile).paused_processes == []
        assert attempts == [batches, batches]
    finally:
        lease.register_takeover_hooks()


def test_bot_desktop_single_seat_and_surface_note_hooks(tmp_path, monkeypatch):
    from agent.prompt_builder import bot_screen_handoff_guidance, bot_screen_note
    from bots.desktop import lease
    from gateway import session_surface

    home = tmp_path / "profile"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.delenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", raising=False)

    assert lease.is_single_seat_mode() is False
    pred = lambda: True
    lease.register_single_seat_predicate(pred)
    try:
        assert lease.is_single_seat_mode() is True
    finally:
        lease.unregister_single_seat_predicate(pred)
    assert lease.is_single_seat_mode() is False

    monkeypatch.setenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", "1")
    assert lease.is_single_seat_mode() is True
    note_plain = bot_screen_note(True, ":20", "agent")
    note_handoff = bot_screen_note(True, ":20", "agent", include_handoff=True)
    assert bot_screen_handoff_guidance() not in note_plain
    assert bot_screen_handoff_guidance() in note_handoff

    # Surface turn note hook.
    note_fn = lambda _agent: "custom-surface-note"
    session_surface.register_surface_turn_note(note_fn)
    try:
        monkeypatch.setattr("bots.desktop.runtime.published_env", dict)
        agent = SimpleNamespace()
        session_surface.arm_surface_turn(agent)
        assert "custom-surface-note" in agent._gateway_turn_context_notes
    finally:
        session_surface.unregister_surface_turn_note(note_fn)


def test_provider_recovery_helpers_and_response_metadata_enricher(monkeypatch):
    from agent import turn_recovery_autorecover as auto_rec
    from agent import turn_response_intake as intake
    from agent.error_classifier import FailoverReason
    from gateway.warning_notifications import ProviderRecoveryText

    assert auto_rec.is_provider_outage(FailoverReason.timeout) is True
    assert auto_rec.is_provider_recovery(FailoverReason.rate_limit) is True
    assert isinstance(auto_rec.recovery_diagnostic("retry", FailoverReason.rate_limit), ProviderRecoveryText)
    assert not isinstance(auto_rec.recovery_diagnostic("err", FailoverReason.auth), ProviderRecoveryText)

    captured: list[dict] = []
    monkeypatch.setattr("hermes_cli.lifecycle.has_hook", lambda name: name == "post_api_request")
    monkeypatch.setattr("hermes_cli.lifecycle.invoke_hook", lambda _name, **kw: captured.append(kw))

    agent = SimpleNamespace(
        session_id="s1",
        platform="cli",
        model="m1",
        provider="p1",
        base_url="https://example.invalid",
        api_mode="chat_completions",
        _turn_origin="user",
        _last_api_first_chunk_at=None,
        context_compressor=None,
        _usage_summary_for_api_request_hook=lambda _r: {},
    )
    from agent.api_request_hooks import ApiRequestHooksMixin
    agent._sanitize_hook_payload = ApiRequestHooksMixin._sanitize_hook_payload
    agent._api_response_payload_for_hook = ApiRequestHooksMixin._api_response_payload_for_hook.__get__(agent)
    monkeypatch.setattr("agent.conversation_loop._moa_reference_metrics_for_hook", lambda _a: {})
    resp = SimpleNamespace(id="gen-123", model="m1", metadata={"from_resp": True, "Authorization": "synthetic"})
    msg = SimpleNamespace(content="ok", tool_calls=[])

    enricher = lambda _a, _r: {"from_enricher": True, "nested": {"api_key": "synthetic"}}
    intake.register_response_metadata_enricher(enricher)
    try:
        intake._fire_post_api_request_hook(
            agent, resp, msg, "stop",
            api_messages=[], api_call_count=1, api_duration=0.1, api_start_time=1.0,
            api_request_id="req-1", effective_task_id="t1", turn_id="turn-1",
        )
    finally:
        intake.unregister_response_metadata_enricher(enricher)

    assert len(captured) == 1
    assert captured[0]["response_id"] == "gen-123"
    assert captured[0]["turn_origin"] == "user"
    assert captured[0]["response"]["metadata"] == {
        "from_resp": True, "from_enricher": True, "Authorization": "<redacted>", "nested": {"api_key": "<redacted>"},
    }
    assert resp.metadata == {"from_resp": True, "Authorization": "synthetic"}
