"""Unit tests for Wave 2A Tier-2 medium-diff neutral extension hooks and promotions.

Every hook is verified in both:
1. Default stock mode (no hook/env knob registered -> unchanged Hermes behavior).
2. Custom hook / config override mode (registered callback or neutral env knob active).
"""

from __future__ import annotations

import json
import time
from types import SimpleNamespace
from typing import get_type_hints


def test_public_hook_annotations_resolve_before_python_314():
    from agent import file_safety
    from gateway import run_turn_progress
    from hermes_cli import config, model_switch

    # Python 3.14 postpones annotation evaluation, earlier supported versions may do it on import.
    for register in (config.register_managed_cache_scope_guard, config.register_deferred_mcp_env_predicate,
                     model_switch.register_model_display_formatter, file_safety.register_sensitive_read_filenames):
        assert get_type_hints(register)
    assert "_TOOL_DISPLAY_SANITIZERS" in get_type_hints(run_turn_progress)


def test_config_update_command_deferred_mcp_env_and_cache_guard(tmp_path, monkeypatch):
    from hermes_cli import config as cfg_mod

    monkeypatch.delenv("HERMES_UPDATE_COMMAND", raising=False)
    monkeypatch.delenv("HERMES_DEFER_MCP_ENV_PREFIXES", raising=False)
    assert cfg_mod.recommended_update_command_for_method("git") == "hermes update"
    assert "ssh_config_path" in cfg_mod.TERMINAL_CONFIG_ENV_MAP

    monkeypatch.setenv("HERMES_UPDATE_COMMAND", "custom-cli update")
    assert cfg_mod.recommended_update_command_for_method("git") == "custom-cli update"

    monkeypatch.setenv("DEMO_MCP_SECRET", "expanded-val")
    monkeypatch.setenv("NORMAL_VAR", "normal-val")
    raw = {"mcp_servers": {"s1": {"headers": {"Authorization": "${DEMO_MCP_SECRET}"}}}, "other": "${NORMAL_VAR}"}

    # Default expands both.
    expanded_default = cfg_mod._expand_env_vars(raw)
    assert expanded_default["mcp_servers"]["s1"]["headers"]["Authorization"] == "expanded-val"
    assert expanded_default["other"] == "normal-val"

    # Predicate defers matching MCP env refs only.
    pred = lambda name: name == "DEMO_MCP_SECRET"
    cfg_mod.register_deferred_mcp_env_predicate(pred)
    try:
        expanded_deferred = cfg_mod._expand_env_vars(raw)
        assert expanded_deferred["mcp_servers"]["s1"]["headers"]["Authorization"] == "${DEMO_MCP_SECRET}"
        assert expanded_deferred["other"] == "normal-val"
    finally:
        cfg_mod.unregister_deferred_mcp_env_predicate(pred)

    # Managed cache scope guard forces cache bypass (cache_sig=None) when returning False.
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text("model: test\n", encoding="utf-8")
    _, sig_default = cfg_mod._load_config_cache_sig(cfg_file)
    assert sig_default is not None

    guard = lambda: False
    cfg_mod.register_managed_cache_scope_guard(guard)
    try:
        _, sig_guarded = cfg_mod._load_config_cache_sig(cfg_file)
        assert sig_guarded is None
    finally:
        cfg_mod.unregister_managed_cache_scope_guard(guard)


def test_google_injection_attached_turn_scope_and_strip():
    from agent import atum_google_injection as inj

    assert inj.is_attached_tool_call() is False
    with inj.attached_turn_scope(("s1", "task-1", "adm-1")):
        assert inj.is_attached_tool_call() is True
        inj.taint_turn("task-1")
        assert inj.turn_tainted("task-1") is True
        assert inj.refusal("atum_google", {"action": " send_email "}, "task-1") == inj.REFUSAL
        inj.clear_turn("task-1")
    assert inj.is_attached_tool_call() is False


def test_tool_executor_result_observer_hook(monkeypatch):
    from agent import tool_executor as te

    seen: list[str] = []
    def obs():
        seen.append("obs")
        raise RuntimeError("observer unavailable")

    monkeypatch.setattr(te, "_commit_tool_result", lambda _a, _m, _r, result, **kw: seen.append(result))
    monkeypatch.setattr(te, "_emit_terminal_post_tool_call", lambda *a, **kw: None)
    te.register_tool_result_observer(obs)
    try:
        te._publish_sequential_result(
            SimpleNamespace(), [], te._ToolCallRef("demo", {}, "task", "call", []),
            te._ManagedToolResult("receipt", {}, [], False, True),
            tool_duration=1, index=0, budget=None, transform_applied=True)
        assert seen == ["obs", "receipt"]
    finally:
        te.unregister_tool_result_observer(obs)
    assert obs not in te._TOOL_RESULT_OBSERVERS


def test_mcp_transport_filter_and_header_resolver_hooks(monkeypatch):
    from hermes_cli import config as cfg_mod
    from tools.mcp import transport as mcp_transport

    # Filter drops withheld servers; header resolver rewrites headers on reconnect.
    server_filter = lambda servers: servers.pop("blocked-srv", None)
    header_resolver = lambda servers: [
        cfg["headers"].__setitem__("X-Custom", "resolved-token")
        for cfg in servers.values()
        if isinstance(cfg, dict) and isinstance(cfg.get("headers"), dict)
    ]

    mcp_transport.register_mcp_server_filter(server_filter)
    mcp_transport.register_mcp_header_resolver(header_resolver)
    pred = lambda name: name == "DEFERRED_TOKEN"
    cfg_mod.register_deferred_mcp_env_predicate(pred)
    try:
        rendered = mcp_transport._require_rendered_remote(
            "srv",
            {"url": "https://example.invalid/mcp", "headers": {"X-Custom": "old"}},
        )
        assert rendered["headers"]["X-Custom"] == "resolved-token"
    finally:
        cfg_mod.unregister_deferred_mcp_env_predicate(pred)
        mcp_transport.unregister_mcp_server_filter(server_filter)
        mcp_transport.unregister_mcp_header_resolver(header_resolver)


def test_browser_use_cli_navigate_warnings_single_seat(monkeypatch):
    from tools import browser_use_cli as buc

    monkeypatch.delenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", raising=False)
    res_default: dict = {}
    buc._add_navigate_warnings(res_default, "Sign in to Account", on_bot_screen=True)
    assert "bot_detection_warning" not in res_default

    monkeypatch.setenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", "1")
    res_single: dict = {}
    buc._add_navigate_warnings(res_single, "Sign in to Account", on_bot_screen=True)
    assert "bot_detection_warning" in res_single
    assert "take over the screen" in res_single["bot_detection_warning"]


def test_worker_redacts_once_per_event_without_changing_the_frame(monkeypatch):
    from gateway import run_turn_progress as progress, session_api_turn

    published = []
    observed = []
    authority = SimpleNamespace(
        sessions={"s": SimpleNamespace(tool_progress_mode="verbose")},
        publish_execution=lambda *args: published.append(args[-1]),
    )
    monkeypatch.setattr(session_api_turn, "publish_api_tool_event", lambda *args: observed.append(args[-2:]))
    monkeypatch.setattr(session_api_turn, "publish_api_tool_progress", lambda *args, **kwargs: None)

    def redact(name, args):
        args["nested"].pop("value")
        return args

    frame = {"type": "tool.start", "tool_call_id": "c", "name": "demo", "args": {"nested": {"value": 1}}}
    progress.register_tool_display_sanitizer(["demo"], args_fn=redact, result_fn=lambda name, value: value + "!")
    try:
        assert progress.publish_worker_tool_event(authority, "s", 1, frame)
        frame.update(type="tool.complete", result="ok", is_error=False)
        assert progress.publish_worker_tool_event(authority, "s", 1, frame)
        assert frame["args"] == {"nested": {"value": 1}}
        assert observed == [({"nested": {}}, None), ({"nested": {}}, "ok!")]
        assert published[0]["args"] == published[1]["args"] == {"nested": {}}
        assert published[1]["result"] == "ok!"
    finally:
        progress.unregister_tool_display_sanitizer(["demo"])


def test_run_turn_progress_tool_display_sanitizer_hook():
    from gateway import run_turn_progress as rtp

    # Stock default preserves arguments and results verbatim.
    raw = rtp._tool_complete_payload("c1", "private_pim", {"op": "contacts.search", "query": "Alice"}, "Alice 555-1234", is_error=False, verbose=True)
    assert raw["args"]["query"] == "Alice"
    assert "Alice" in raw["result"]
    assert "result_text" in raw

    rtp.register_tool_display_sanitizer(
        ["private_pim"],
        args_fn=lambda _n, a: {"op": a.get("op")} if isinstance(a, dict) and a.get("op") else {},
        result_fn=lambda _n, _r: "",
        suppress_verbose=True,
    )
    try:
        sanitized = rtp._tool_complete_payload(
            "c1", "private_pim", {"op": "contacts.search", "query": "Alice"}, "Alice 555-1234", is_error=False, verbose=True
        )
        assert sanitized["args"] == {"op": "contacts.search"}
        assert sanitized["result"] == ""
        assert "result_text" not in sanitized
    finally:
        rtp.unregister_tool_display_sanitizer(["private_pim"])


def test_registry_desktop_lease_exemption_predicate_and_fence(tmp_path, monkeypatch):
    from bots.desktop import lease
    from tools.registry import ToolRegistry

    home = tmp_path / "profile"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_BOT_DESKTOP_SINGLE_SEAT", "1")
    lease.acquire("viewer-1")

    reg = ToolRegistry()
    reg.register(name="demo_action", toolset="demo", schema={"name": "demo_action", "parameters": {}}, handler=lambda _a: "ok")
    reg.register(name="demo_read", toolset="demo", schema={"name": "demo_read", "parameters": {}}, handler=lambda _a: "read-ok")

    # Blocked when human holds lease in single-seat mode.
    blocked = json.loads(reg.dispatch("demo_action", {}))
    assert blocked["code"] == "human_has_control"

    # Exempt predicate lets specific read tool through.
    exempt = lambda name, _entry, _args: name == "demo_read"
    from tools import registry as reg_mod
    reg_mod.register_desktop_lease_exempt_predicate(exempt)
    try:
        assert reg.dispatch("demo_read", {}) == "read-ok"
    finally:
        reg_mod.unregister_desktop_lease_exempt_predicate(exempt)
        lease.release("viewer-1")


def test_tools_schemas_filter_and_cache_bypass_hooks(monkeypatch):
    from tools import schemas as tool_schemas

    defs = [{"type": "function", "function": {"name": "demo", "parameters": {"type": "object", "properties": {}}}}]
    monkeypatch.setattr(tool_schemas, "_tool_defs_cache", {})
    monkeypatch.setattr(tool_schemas, "_tool_defs_expiry", {})
    monkeypatch.setattr(tool_schemas, "_tool_defs_cache_key", lambda *_: ("demo",))
    monkeypatch.setattr(tool_schemas, "_select_tool_names", lambda *_: {"demo"})
    monkeypatch.setattr(tool_schemas.registry, "get_definitions", lambda *a, **kw: defs)
    def read():
        return tool_schemas.get_tool_definitions(quiet_mode=True, skip_tool_search_assembly=True)
    assert read()
    def fn(rows):
        rows[0]["function"]["parameters"]["properties"]["added"] = {"type": "string"}
        return []
    bypass = lambda: True
    tool_schemas.register_tool_schema_filter(fn)
    try:
        assert read() == []
        assert not defs[0]["function"]["parameters"]["properties"]
        tool_schemas.register_tool_schema_cache_bypass(bypass)
        assert bypass in tool_schemas._TOOL_SCHEMA_CACHE_BYPASS_PREDICATES
    finally:
        tool_schemas.unregister_tool_schema_filter(fn)
        tool_schemas.unregister_tool_schema_cache_bypass(bypass)
    assert read()


def test_cron_blueprint_catalog_and_execution_answers(tmp_path, monkeypatch):
    from cron import blueprint_catalog as bc
    from cron import execution_identity as ei

    custom_bp = bc.AutomationBlueprint(
        key="custom-watch",
        title="Custom watch",
        description="Demo registered blueprint.",
        category="general",
        schedule_template="0 9 * * 1",
        prompt_template="Check updates.",
        slots=[],
    )
    assert bc.get_blueprint("custom-watch") is None
    bc.register_blueprint(custom_bp)
    try:
        assert bc.get_blueprint("custom-watch") is custom_bp
        assert any(bp.key == "custom-watch" for bp in bc.list_blueprints())
    finally:
        bc.unregister_blueprint("custom-watch")
    assert bc.get_blueprint("custom-watch") is None

    home = tmp_path / "profile"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))

    for idx in range(3):
        token = ei.enter_cron_execution({"id": "job-1", "name": "Demo"}, f"exec-{idx}", {})
        try:
            ei.save_execution_answer(f"answer-{idx}")
        finally:
            ei.exit_cron_execution(token)
        time.sleep(0.01)

    ans_dir = home / "cron" / "execution-answers"
    assert len(list(ans_dir.glob("*.json"))) == 3
    ei.prune_execution_answers("job-1", keep=1)
    assert len(list(ans_dir.glob("*.json"))) == 1


def test_transcriber_expected_provider_mismatch(tmp_path, monkeypatch):
    from speech.transcription import transcriber

    audio = tmp_path / "voice.wav"
    audio.write_bytes(b"RIFF" + b"\x00" * 64)
    monkeypatch.setattr(transcriber, "_validate_audio_file", lambda *_a, **_kw: None)
    monkeypatch.setattr(transcriber, "is_stt_enabled", lambda _cfg: True)
    monkeypatch.setattr(transcriber, "_action_provider", lambda _cfg: "local")
    monkeypatch.setattr(transcriber, "stt_provider_identity", lambda _cfg, _p: "local")

    res = transcriber._transcribe_prepared_audio(str(audio), expected_provider="openrouter")
    assert res["success"] is False
    assert res["error_type"] == "provider_changed"


def test_browser_session_headed_args_and_activity_fresh(tmp_path, monkeypatch):
    from browser import session as bsession

    args = bsession._headed_bot_desktop_extra_args(("--custom-flag",))
    assert "--custom-flag" in args
    assert "--start-maximized" in args

    state_dir = tmp_path / "bot-desktop"
    state_dir.mkdir()
    activity = state_dir / "activity"
    activity.write_text("", encoding="utf-8")
    monkeypatch.setattr("bots.desktop.runtime.state_dir", lambda: state_dir)
    assert bsession._bot_desktop_activity_fresh(grace_seconds=60.0) is True


def test_subagents_config_runtime_resolver_and_default_max_iterations(monkeypatch):
    from agent.subagents import config as sub_cfg

    monkeypatch.setattr(sub_cfg, "_load_config", dict)
    monkeypatch.delenv("HERMES_DELEGATION_DEFAULT_MAX_ITERATIONS", raising=False)
    default_limit = sub_cfg._get_max_iterations()

    monkeypatch.setenv("HERMES_DELEGATION_DEFAULT_MAX_ITERATIONS", "250")
    assert sub_cfg._get_max_iterations() == 250
    monkeypatch.delenv("HERMES_DELEGATION_DEFAULT_MAX_ITERATIONS", raising=False)
    assert sub_cfg._get_max_iterations() == default_limit

    parent = SimpleNamespace(
        model="gpt-5",
        provider="openai",
        requested_provider="openai",
        base_url="https://api.openai.com/v1",
        api_mode="chat_completions",
        acp_command=None,
        acp_args=[],
        fallback_model=[],
        openrouter_min_coding_score=None,
        provider_data_collection="",
        max_tokens=None,
    )
    monkeypatch.setattr(sub_cfg, "_inherit_parent_endpoint", lambda _p, u, k, **_kw: (u, k))
    monkeypatch.setattr(sub_cfg, "_inherit_parent_capabilities", lambda *_a, **_kw: {})
    monkeypatch.setattr(sub_cfg, "_resolve_child_fallback_chain", lambda *_a, **_kw: ["fb"])

    resolver = lambda ctx: {
        "provider": "custom-plan",
        "model": "plan-model",
        "base_url": "https://plan.example.invalid/v1",
        "api_key": "plan-key",
        "api_mode": "chat_completions",
        "fallback_model": [],
    }
    sub_cfg.register_subagent_runtime_resolver(resolver)
    try:
        kw = sub_cfg._resolve_child_runtime(
            parent, {}, "parent-key",
            model=None, override_provider=None, override_base_url=None,
            override_api_key=None, override_api_mode=None,
            override_acp_command=None, override_acp_args=None,
        )
        assert kw["provider"] == "custom-plan"
        assert kw["model"] == "plan-model"
        assert kw["fallback_model"] == []
    finally:
        sub_cfg.unregister_subagent_runtime_resolver(resolver)

    parent._current_main_runtime = lambda: {"base_url": "https://different.example.invalid/v1"}
    kw = sub_cfg._resolve_child_runtime(
        parent, {}, "parent-key", model=None, override_provider=None, override_base_url=None,
        override_api_key=None, override_api_mode=None, override_acp_command=None, override_acp_args=None)
    assert kw["api_key"] is None
    assert kw["base_url"] == "https://different.example.invalid/v1"


def test_toolsets_platform_selector_and_empty_allowlist(monkeypatch):
    from tools import toolsets as ts_mod

    # Explicit empty list returns empty set immediately.
    assert ts_mod._get_platform_tools({"platform_toolsets": {"cli": []}}, "cli") == set()

    monkeypatch.setattr(ts_mod, "_merge_mcp_servers", lambda *_a, **_kw: {"mcp-keep", "mcp-drop"})
    selector = lambda _p, _names, _enabled: (lambda name: name == "mcp-drop")
    ts_mod.register_platform_toolset_selector(selector)
    try:
        resolved = ts_mod._get_platform_tools({"platform_toolsets": {"cli": ["terminal"]}}, "cli")
        assert "mcp-keep" in resolved
        assert "mcp-drop" not in resolved
    finally:
        ts_mod.unregister_platform_toolset_selector(selector)


def test_session_unattended_unknown_retained_cron_predicate():
    from gateway import session_unattended_unknown as suu
    from gateway.session_cron import CRON_PRINCIPAL_ID

    row = {"principal_id": CRON_PRINCIPAL_ID, "admission_id": "adm-99"}
    store = SimpleNamespace(get_meta=lambda _k: None)
    assert suu._is_retained_cron(row, store) is False

    pred = lambda r, _s: r.get("admission_id") == "adm-99"
    suu.register_retained_cron_predicate(pred)
    try:
        assert suu._is_retained_cron(row, store) is True
    finally:
        suu.unregister_retained_cron_predicate(pred)
    assert suu._is_retained_cron(row, store) is False


def test_background_review_gate_and_runtime_resolver_hooks():
    from agent import background_review as br

    def broken_gate(_agent, _stage):
        raise RuntimeError("unavailable")

    parent = SimpleNamespace()
    run = br.prepare_background_review_run(parent)
    br.register_background_review_gate(broken_gate)
    try:
        br._run_review_in_thread(parent, [], "", review_run=run)
        assert run.request_done.is_set() and parent._background_review_run is None
    finally:
        br.unregister_background_review_gate(broken_gate)

    gate = lambda _agent, stage: stage != "spawn"
    br.register_background_review_gate(gate)
    try:
        target, prompt = br.spawn_background_review_thread(SimpleNamespace(), [], review_memory=True)
        assert prompt == ""
        target()  # no-op finishes cleanly
    finally:
        br.unregister_background_review_gate(gate)

    resolver = lambda _a, _cfg, _origin: {"provider": "custom-bg", "routed": True}
    br.register_background_review_runtime_resolver(resolver)
    try:
        rt = br._resolve_custom_review_runtime(SimpleNamespace(), {}, "background_review")
        assert rt == {"provider": "custom-bg", "routed": True}
    finally:
        br.unregister_background_review_runtime_resolver(resolver)
