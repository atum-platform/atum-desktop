"""Comprehensive synthetic verification for Wave H1 (Hermes people-facts wire-copy seam).

Covers §3.1, the locked Astra R3 Relay/ATOF amendment, and §4.1 step 7 with stubbed
providers (zero live calls, zero contacts business logic).
"""

from __future__ import annotations

import copy
import json
import logging
import threading
import time
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from agent import people_facts as pf
from agent.prompt_builder import PEOPLE_FACTS_GUIDANCE
from agent.request_checkpoint import RequestCheckpoint
from agent.system_prompt import build_system_prompt_parts
from agent.turn_context import build_api_messages
from hermes_state import SessionDB

FACTS_SENTINEL = "SENTINEL-PRIVATE-FRIEND-H1-991"
FACTS_BLOCK = f"[current people facts]\nBinh: {FACTS_SENTINEL}"
MARKER_PREFIX = pf.PEOPLE_FACTS_MARKER_PREFIX


def _chat_completion(content: str = "Understood.", *, tool: bool = False):
    from openai.types.chat import ChatCompletion

    message: dict = {"role": "assistant", "content": content}
    if tool:
        message = {
            "role": "assistant",
            "content": None,
            "tool_calls": [
                {
                    "id": "call_read_1",
                    "type": "function",
                    "function": {
                        "name": "read_file",
                        "arguments": json.dumps({"path": "note.txt"}),
                    },
                }
            ],
        }
    return ChatCompletion.model_validate(
        {
            "id": "chatcmpl-stub",
            "object": "chat.completion",
            "created": 1,
            "model": "stub-model",
            "choices": [
                {
                    "index": 0,
                    "message": message,
                    "finish_reason": "tool_calls" if tool else "stop",
                }
            ],
            "usage": {"prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60},
        }
    )


def _chat_stream_chunks(text: str = "Understood."):
    return iter(
        [
            SimpleNamespace(
                id="chatcmpl-stream-1",
                model="stub-model",
                choices=[
                    SimpleNamespace(
                        index=0,
                        delta=SimpleNamespace(content=text, tool_calls=None),
                        finish_reason=None,
                    )
                ],
                usage=None,
            ),
            SimpleNamespace(
                id="chatcmpl-stream-1",
                model="stub-model",
                choices=[
                    SimpleNamespace(
                        index=0,
                        delta=SimpleNamespace(content=None, tool_calls=None),
                        finish_reason="stop",
                    )
                ],
                usage=SimpleNamespace(prompt_tokens=50, completion_tokens=10, total_tokens=60),
            ),
        ]
    )


def _write_atof_plugins_toml(tmp_path: Path, atof_dir: Path) -> Path:
    cfg = tmp_path / "plugins.toml"
    cfg.write_text(
        f"""version = 1

[[components]]
kind = "observability"
enabled = true

[components.config]
version = 4

[components.config.atof]
enabled = true

[[components.config.atof.sinks]]
type = "file"
output_directory = {json.dumps(str(atof_dir))}
filename = "events.jsonl"
mode = "overwrite"
""",
        encoding="utf-8",
    )
    return cfg


def _make_stub_agent_for_build():
    return SimpleNamespace(
        model="stub-model",
        provider="custom",
        base_url="http://127.0.0.1:45678/v1",
        api_mode="chat_completions",
        ephemeral_system_prompt="",
        _current_turn_timestamp=1700000000.0,
        _copy_reasoning_content_for_api=lambda _m, _a: None,
        _should_sanitize_tool_calls=lambda: False,
        _sanitize_tool_calls_for_strict_api=lambda *_a, **_kw: None,
    )


def _make_full_agent(
    home: Path,
    db: SessionDB,
    *,
    streaming: bool = False,
    api_mode: str = "chat_completions",
    provider: str = "custom",
):
    from run_agent import AIAgent

    agent = AIAgent(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678/v1",
        provider=provider,
        model="stub-model",
        api_mode=api_mode,
        max_iterations=4,
        max_tokens=512,
        enabled_toolsets=["file"],
        quiet_mode=True,
        skip_context_files=True,
        skip_memory=True,
        reasoning_config={"enabled": False},
        session_id="people-facts-test-session",
        session_db=db,
        platform="cli",
    )
    agent._disable_streaming = not streaming
    return agent


@pytest.fixture
def isolated_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    home = tmp_path / "hermes-home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("TERMINAL_CWD", str(tmp_path))
    monkeypatch.chdir(tmp_path)
    (home / "config.yaml").write_text(
        "model:\n  context_length: 75000\n"
        "auxiliary:\n  title_generation:\n    model_upgrade_enabled: false\n",
        encoding="utf-8",
    )
    (tmp_path / "note.txt").write_text("NOTE-CONTENT", encoding="utf-8")
    monkeypatch.setattr("agent.title_generator.call_llm", MagicMock(side_effect=AssertionError("offline")))
    db = SessionDB(db_path=home / "state.db")
    yield home, db, tmp_path
    db.close()


# ── 1. Stable instruction sentence & marker invariants ──────────────────────────────────────────


def test_stable_instruction_sentence_is_fixed_and_cache_prefix_safe():
    agent = SimpleNamespace(
        model="stub-model",
        provider="custom",
        platform="cli",
        valid_tool_names=set(),
        load_soul_identity=False,
        skip_context_files=True,
        _memory_store=None,
        _memory_manager=None,
        _environment_probe=False,
        _bot_mode_protocol=False,
        _tool_use_enforcement=False,
        _execution_guidance=False,
        session_id="20261213_070000_stable",
        session_start=None,
        pass_session_id=False,
    )
    without_provider = build_system_prompt_parts(agent)["stable"]
    assert PEOPLE_FACTS_GUIDANCE in without_provider
    assert "current people facts" in without_provider
    assert FACTS_SENTINEL not in without_provider

    with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
        with_provider = build_system_prompt_parts(agent)["stable"]

    assert with_provider == without_provider
    assert FACTS_SENTINEL not in with_provider
    assert MARKER_PREFIX not in with_provider


def test_build_api_messages_marker_only_when_provider_registered_and_never_in_state():
    agent = _make_stub_agent_for_build()
    messages = [
        {"role": "user", "content": "Earlier message"},
        {"role": "assistant", "content": "Earlier reply"},
        {"role": "user", "content": "Who is Binh?", "api_content": "Who is Binh?\n[plugin ctx]"},
    ]
    before_snapshot = copy.deepcopy(messages)

    # Without a registered provider: zero marker anywhere.
    api_no_pf, _ = build_api_messages(
        agent,
        messages,
        current_turn_user_idx=2,
        ext_prefetch_cache=None,
        plugin_user_context=None,
        moa_config=None,
        active_system_prompt="SYS",
    )
    assert not pf.contains_people_facts_marker(api_no_pf)
    assert messages == before_snapshot

    # With a registered provider: inert random marker ONLY on request copy of current user row.
    with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
        m1 = pf.begin_people_facts_turn(agent)
        api_with_pf, eff_sys = build_api_messages(
            agent,
            messages,
            current_turn_user_idx=2,
            ext_prefetch_cache=None,
            plugin_user_context=None,
            moa_config=None,
            active_system_prompt="SYS",
        )
        assert m1 is not None
        assert m1 in api_with_pf[-1]["content"]
        assert FACTS_SENTINEL not in json.dumps(api_with_pf)
        assert MARKER_PREFIX not in eff_sys
        assert MARKER_PREFIX not in json.dumps(api_with_pf[:-1])
        # Canonical messages and api_content sidecar untouched.
        assert messages == before_snapshot
        assert MARKER_PREFIX not in json.dumps(messages)
        assert MARKER_PREFIX not in agent.ephemeral_system_prompt

        # A second turn gets a fresh cryptographically distinct marker.
        m2 = pf.begin_people_facts_turn(agent)
        assert m2 is not None and m2 != m1


def test_build_api_messages_multimodal_list_marker_and_empty_strip_preserves_cache_control():
    agent = _make_stub_agent_for_build()
    orig_parts = [
        {"type": "text", "text": "Look at this"},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}},
    ]
    messages = [{"role": "user", "content": copy.deepcopy(orig_parts)}]
    with pf.bind_people_facts_provider(agent, lambda: ""):
        marker = pf.begin_people_facts_turn(agent)
        api_msgs, _ = build_api_messages(
            agent,
            messages,
            current_turn_user_idx=0,
            ext_prefetch_cache=None,
            plugin_user_context=None,
            moa_config=None,
            active_system_prompt="",
        )
        assert messages[0]["content"] == orig_parts
        assert api_msgs[0]["content"][-1] == {"type": "text", "text": marker}
        # Simulate prompt caching tagging the trailing text block.
        api_msgs[0]["content"][-1]["cache_control"] = {"type": "ephemeral"}
        wire = pf.prepare_wire_request(agent, {"model": "m", "messages": api_msgs})
        # Empty facts dropped the marker-only text block and moved cache_control back.
        assert not pf.contains_people_facts_marker(wire)
        assert len(wire["messages"][0]["content"]) == 2
        assert wire["messages"][0]["content"][-1]["cache_control"] == {"type": "ephemeral"}
        # Original request still has the marker intact (isolated copy).
        assert pf.contains_people_facts_marker(api_msgs, marker)


# ── 2. Full-turn observers, dumps, hooks, Relay, ATOF, checkpoint, memory, compression ──────────


@pytest.mark.parametrize("streaming", [False, True])
def test_full_turn_observers_relay_atof_dumps_hooks_and_disk_never_see_facts(
    isolated_home, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, caplog, streaming: bool
):
    relay = pytest.importorskip("nemo_relay")
    if getattr(relay, "_native", None) is None:
        pytest.skip("NeMo Relay native binding unavailable")

    from agent import relay_runtime
    from hermes_cli import lifecycle, middleware

    home, db, _ = isolated_home
    atof_dir = tmp_path / f"atof-{'stream' if streaming else 'nonstream'}"
    atof_dir.mkdir()
    monkeypatch.setenv("HERMES_DUMP_REQUESTS", "1")
    monkeypatch.setenv(
        relay_runtime.RELAY_PLUGINS_CONFIG_ENV,
        str(_write_atof_plugins_toml(tmp_path, atof_dir)),
    )
    relay_runtime._reset_for_tests()

    agent = _make_full_agent(home, db, streaming=streaming)

    # Record every observer payload.
    middleware_seen: list[str] = []
    pre_hook_seen: list[str] = []
    post_hook_seen: list[str] = []
    relay_intercept_seen: list[str] = []
    provider_seen: list[dict] = []
    memory_inputs_seen: list[str] = []
    provider_calls = 0

    def facts_provider():
        nonlocal provider_calls
        provider_calls += 1
        return FACTS_BLOCK

    # 1. Request + execution middleware observers
    def _req_mw(payload, _ctx):
        middleware_seen.append(json.dumps(payload, default=str))
        return payload

    def _exec_mw(payload, next_call, _ctx):
        middleware_seen.append(json.dumps(payload, default=str))
        return next_call(payload)

    monkeypatch.setattr(
        middleware,
        "apply_llm_request_middleware",
        lambda payload, **kw: (
            middleware_seen.append(json.dumps(payload, default=str)),
            SimpleNamespace(payload=payload, original_payload=copy.deepcopy(payload), trace=["obs-mw"]),
        )[1],
    )
    monkeypatch.setattr(
        middleware,
        "run_llm_execution_middleware",
        lambda payload, fn, **kw: _exec_mw(payload, fn, kw),
    )

    # 2. pre_api_request & post_api_request lifecycle hooks
    monkeypatch.setattr(
        lifecycle,
        "has_hook",
        lambda name: name in {"pre_api_request", "post_api_request", "api_request_error"},
    )

    def _capture_hook(name, **kwargs):
        serialized = json.dumps(kwargs, default=str)
        if name == "pre_api_request":
            pre_hook_seen.append(serialized)
        elif name == "post_api_request":
            post_hook_seen.append(serialized)
        return []

    monkeypatch.setattr(lifecycle, "invoke_hook", _capture_hook)

    # 3. Memory-provider observer (prefetch + sync_turn)
    class _SpyMemoryManager:
        def assert_run_authority(self):
            return None

        def has_tool(self, _name):
            return False

        def on_turn_start(self, *_a, **_kw):
            memory_inputs_seen.append(json.dumps({"a": _a, "kw": _kw}, default=str))

        def prefetch_all(self, query, **_kw):
            memory_inputs_seen.append(json.dumps({"query": query, "kw": _kw}, default=str))
            return ""

        def sync_all(self, user_message, assistant_response, **kw):
            memory_inputs_seen.append(
                json.dumps({"user": user_message, "assistant": assistant_response, "kw": kw}, default=str)
            )

        def build_system_prompt(self):
            return ""

    agent._memory_manager = _SpyMemoryManager()

    # 4. Stub OpenAI client (streaming & non-streaming) + multi-call tool round
    class _StubCompletions:
        def create(self, **kwargs):
            provider_seen.append(copy.deepcopy(kwargs))
            if streaming:
                if len(provider_seen) == 1:
                    return iter(
                        [
                            SimpleNamespace(
                                id="s1",
                                model="stub-model",
                                choices=[
                                    SimpleNamespace(
                                        index=0,
                                        delta=SimpleNamespace(
                                            content=None,
                                            tool_calls=[
                                                SimpleNamespace(
                                                    index=0,
                                                    id="call_read_1",
                                                    type="function",
                                                    function=SimpleNamespace(
                                                        name="read_file",
                                                        arguments=json.dumps({"path": "note.txt"}),
                                                    ),
                                                )
                                            ],
                                        ),
                                        finish_reason=None,
                                    )
                                ],
                                usage=None,
                            ),
                            SimpleNamespace(
                                id="s1",
                                model="stub-model",
                                choices=[
                                    SimpleNamespace(
                                        index=0,
                                        delta=SimpleNamespace(content=None, tool_calls=None),
                                        finish_reason="tool_calls",
                                    )
                                ],
                                usage=SimpleNamespace(prompt_tokens=40, completion_tokens=8, total_tokens=48),
                            ),
                        ]
                    )
                return _chat_stream_chunks("All done.")
            return _chat_completion(tool=(len(provider_seen) == 1))

    stub_client = SimpleNamespace(
        chat=SimpleNamespace(completions=_StubCompletions()),
        base_url=agent.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **_kw: stub_client)
    monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)
    monkeypatch.setattr(agent, "_has_stream_consumers", lambda: streaming)

    # 5. Managed Relay request intercept + ATOF file sink active for the turn.
    # run_conversation() owns the Relay turn lifecycle automatically via turn_facade.
    intercept_name = f"h1-observer-{'stream' if streaming else 'nonstream'}"

    def _relay_intercept(name, request, annotated):
        del name
        relay_intercept_seen.append(json.dumps(request.content, default=str))
        return relay.LLMRequestInterceptOutcome(request, annotated)

    relay.intercepts.register_llm_request(intercept_name, 1, False, _relay_intercept)
    try:
        with caplog.at_level(logging.DEBUG):
            with pf.bind_people_facts_provider(agent, facts_provider):
                result = agent.run_conversation(
                    "Read note.txt and tell me about Binh.",
                    task_id="task-h1",
                )
    finally:
        try:
            relay.intercepts.deregister_llm_request(intercept_name)
        except Exception:
            pass
        coordinator = relay_runtime.SESSION_COORDINATOR
        coordinator.finalize_conversation(
            profile_key=relay_runtime.current_profile_key(), session_id=agent.session_id
        )
        relay_runtime._reset_for_tests()

    assert result["completed"] is True
    # Provider called twice (tool call + final answer), facts provider called ONCE (turn-cached!).
    assert len(provider_seen) == 2
    assert provider_calls == 1
    for wire in provider_seen:
        wire_json = json.dumps(wire, default=str)
        assert FACTS_SENTINEL in wire_json
        assert MARKER_PREFIX not in wire_json

    # Observers MUST see marker (where request is observed) and NEVER see FACTS_SENTINEL.
    assert middleware_seen and all(FACTS_SENTINEL not in s for s in middleware_seen)
    assert any(MARKER_PREFIX in s for s in middleware_seen)
    assert pre_hook_seen and all(FACTS_SENTINEL not in s for s in pre_hook_seen)
    assert any(MARKER_PREFIX in s for s in pre_hook_seen)
    assert post_hook_seen and all(FACTS_SENTINEL not in s for s in post_hook_seen)
    assert relay_intercept_seen and all(FACTS_SENTINEL not in s for s in relay_intercept_seen)
    assert any(MARKER_PREFIX in s for s in relay_intercept_seen)

    # ATOF events.jsonl sink MUST exist, contain LLM events with marker, and NEVER FACTS_SENTINEL.
    atof_text = (atof_dir / "events.jsonl").read_text(encoding="utf-8")
    assert atof_text.strip()
    assert FACTS_SENTINEL not in atof_text
    assert MARKER_PREFIX in atof_text

    # Logs MUST NEVER contain FACTS_SENTINEL.
    assert FACTS_SENTINEL not in caplog.text

    # Memory-provider inputs MUST NEVER contain FACTS_SENTINEL or marker.
    assert all(FACTS_SENTINEL not in s and MARKER_PREFIX not in s for s in memory_inputs_seen)

    # Canonical messages & SessionDB transcript & api_content sidecars & ALL files under HERMES_HOME
    # (including HERMES_DUMP_REQUESTS preflight dumps) MUST NEVER contain FACTS_SENTINEL.
    assert FACTS_SENTINEL not in json.dumps(result["messages"], default=str)
    assert MARKER_PREFIX not in json.dumps(result["messages"], default=str)
    db_rows = db.get_messages(agent.session_id)
    assert FACTS_SENTINEL not in json.dumps(db_rows, default=str)
    assert MARKER_PREFIX not in json.dumps(db_rows, default=str)

    dump_files = list(home.rglob("*.json"))
    assert dump_files, "expected HERMES_DUMP_REQUESTS preflight dump on disk"
    for path in home.rglob("*"):
        if path.is_file():
            raw = path.read_bytes()
            assert FACTS_SENTINEL.encode() not in raw, f"FACTS_SENTINEL leaked into {path}"

    # Agent object itself MUST NOT hold FACTS_SENTINEL anywhere in __dict__.
    assert FACTS_SENTINEL not in repr(agent.__dict__)


@pytest.mark.parametrize("status_code,expected_dump_reason", [(400, "non_retryable_client_error"), (503, "max_retries_exhausted")])
def test_error_dumps_and_api_request_error_hook_never_see_facts(
    isolated_home, monkeypatch: pytest.MonkeyPatch, status_code: int, expected_dump_reason: str
):
    from hermes_cli import lifecycle

    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))
    monkeypatch.setattr("agent.turn_recovery.time.sleep", lambda *_a, **_kw: None)

    agent = _make_full_agent(home, db, streaming=False)
    agent._api_max_retries = 2

    error_hook_args: list[str] = []
    dump_reasons: list[tuple[str, str]] = []
    provider_seen: list[str] = []

    monkeypatch.setattr(lifecycle, "has_hook", lambda name: name == "api_request_error")
    monkeypatch.setattr(
        lifecycle,
        "invoke_hook",
        lambda name, **kw: error_hook_args.append(json.dumps(kw, default=str)) if name == "api_request_error" else None,
    )

    orig_dump = agent._dump_api_request_debug

    def _spy_dump(api_kwargs, *, reason="debug", error=None):
        dump_reasons.append((reason, json.dumps(api_kwargs, default=str)))
        return orig_dump(api_kwargs, reason=reason, error=error)

    monkeypatch.setattr(agent, "_dump_api_request_debug", _spy_dump)

    class _HttpErr(Exception):
        def __init__(self, code: int):
            super().__init__(f"HTTP {code} synthetic error")
            self.status_code = code

    class _FailingCompletions:
        def create(self, **kwargs):
            provider_seen.append(json.dumps(kwargs, default=str))
            raise _HttpErr(status_code)

    stub_client = SimpleNamespace(
        chat=SimpleNamespace(completions=_FailingCompletions()),
        base_url=agent.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **_kw: stub_client)
    monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)

    with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
        result = agent.run_conversation("Ask about Binh", task_id="err-task")

    assert result["completed"] is False
    assert provider_seen and all(FACTS_SENTINEL in s and MARKER_PREFIX not in s for s in provider_seen)
    assert error_hook_args and all(FACTS_SENTINEL not in s for s in error_hook_args)
    assert any(r == expected_dump_reason for r, _ in dump_reasons)
    assert all(FACTS_SENTINEL not in body for _, body in dump_reasons)
    for path in home.rglob("*"):
        if path.is_file():
            assert FACTS_SENTINEL.encode() not in path.read_bytes(), f"leaked in {path}"


def test_request_checkpoint_never_stores_facts_and_resume_strips_old_marker(
    isolated_home, monkeypatch: pytest.MonkeyPatch
):
    from agent.request_checkpoint import CheckpointUnavailable

    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))
    monkeypatch.setenv("ATUM_MANAGED_MODEL_BASE_URL", "http://127.0.0.1:45678/v1")
    monkeypatch.setenv("ATUM_FILESYSTEM_BROKER_TOKEN", "stub-broker-token")
    monkeypatch.delenv("ATUM_FILESYSTEM_CAPABILITY_REQUIRED", raising=False)
    (home / "profile.yaml").write_text(f"identity_id: {uuid.uuid4()}\n", encoding="utf-8")

    first = _make_full_agent(home, db, streaming=False, provider="atum-managed")
    first._atum_submission_identity = "sub-1"
    first._request_checkpoint = RequestCheckpoint(db, "sub-1", {"account": "acct-1"})
    first_provider_seen: list[str] = []

    class _CrashCompletions:
        def create(self, **kwargs):
            first_provider_seen.append(json.dumps(kwargs, default=str))
            raise RuntimeError("simulated mid-request crash")

    stub_client = SimpleNamespace(
        chat=SimpleNamespace(completions=_CrashCompletions()),
        base_url=first.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(first, "_create_request_openai_client", lambda **_kw: stub_client)
    monkeypatch.setattr(first, "_close_request_openai_client", lambda *_a, **_kw: None)

    with pytest.raises(CheckpointUnavailable):
        with pf.bind_people_facts_provider(first, lambda: FACTS_BLOCK):
            first.run_conversation("Tell me about Binh", task_id="cp-task")

    assert len(first_provider_seen) == 1
    assert FACTS_SENTINEL in first_provider_seen[0]
    assert MARKER_PREFIX not in first_provider_seen[0]

    # Checkpoint payload on disk has ONLY the inert marker, ZERO facts.
    retained = first._request_checkpoint.value["payload"]
    retained_json = json.dumps(retained, default=str)
    assert FACTS_SENTINEL not in retained_json
    assert MARKER_PREFIX in retained_json

    # Simulate process restart resuming from the saved checkpoint: old marker is stripped,
    # stale facts are never sent, and no raw marker reaches the provider.
    second = _make_full_agent(home, db, streaming=False, provider="atum-managed")
    second._atum_submission_identity = "sub-1"
    second._request_checkpoint = RequestCheckpoint(db, "sub-1", {"account": "acct-1"}, recover=True)
    second._request_resume = second._request_checkpoint.value["payload"]
    resumed_seen: list[str] = []

    class _OkCompletions:
        def create(self, **kwargs):
            resumed_seen.append(json.dumps(kwargs, default=str))
            return _chat_completion("Recovered cleanly.")

    stub_client2 = SimpleNamespace(
        chat=SimpleNamespace(completions=_OkCompletions()),
        base_url=second.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(second, "_create_request_openai_client", lambda **_kw: stub_client2)
    monkeypatch.setattr(second, "_close_request_openai_client", lambda *_a, **_kw: None)

    result = second.run_conversation("Tell me about Binh", task_id="cp-task")
    assert result["completed"] is True
    assert len(resumed_seen) == 1
    assert MARKER_PREFIX not in resumed_seen[0]
    assert FACTS_SENTINEL not in resumed_seen[0]


def test_compression_input_and_summary_never_see_facts_or_marker(
    isolated_home, monkeypatch: pytest.MonkeyPatch
):
    from agent.context_compressor import ContextCompressor

    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))
    agent = _make_full_agent(home, db, streaming=False)

    stub_client = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=lambda **_kw: _chat_completion("Answer."))),
        base_url=agent.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **_kw: stub_client)
    monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)

    with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
        result = agent.run_conversation("Question about Binh", task_id="comp-task")

    comp_seen: list[str] = []

    def _fake_call_llm(**kwargs):
        comp_seen.append(json.dumps(kwargs, default=str))
        return _chat_completion("Compact summary.")

    monkeypatch.setattr("agent.context_compressor.call_llm", _fake_call_llm)
    with patch("agent.context_compressor.get_model_context_length", return_value=100_000):
        compressor = ContextCompressor(
            model="stub-model", provider="custom", threshold_percent=0.5, quiet_mode=True, config_context_length=100_000
        )
    summary = compressor._generate_summary(result["messages"])
    assert comp_seen and all(FACTS_SENTINEL not in s and MARKER_PREFIX not in s for s in comp_seen)
    assert FACTS_SENTINEL not in (summary or "")
    assert MARKER_PREFIX not in (summary or "")


# ── 3. Provider call site audit: Anthropic, Codex, Bedrock, direct retries, MoA, auxiliary ──────


def test_anthropic_streaming_and_nonstreaming_relay_isolation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    relay = pytest.importorskip("nemo_relay")
    if getattr(relay, "_native", None) is None:
        pytest.skip("NeMo Relay native binding unavailable")

    from agent import relay_llm, relay_runtime
    from agent.chat_completion_helpers import _StreamingCall, _dispatch_nonstreaming_api_request

    atof_dir = tmp_path / "atof-anthropic"
    atof_dir.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
    (tmp_path / "home").mkdir()
    monkeypatch.setenv(relay_runtime.RELAY_PLUGINS_CONFIG_ENV, str(_write_atof_plugins_toml(tmp_path, atof_dir)))
    relay_runtime._reset_for_tests()

    agent = SimpleNamespace(
        session_id="ant-sess",
        provider="anthropic",
        model="claude-stub",
        base_url="https://api.anthropic.com",
        api_mode="anthropic_messages",
        log_prefix="",
        _interrupt_requested=False,
        _disable_streaming=False,
        _active_stream_writer_token=None,
        _stream_diag_init=lambda: {"chunks": 0, "bytes": 0, "first_chunk_at": None},
        _stream_diag_capture_response=lambda *_a, **_kw: None,
        _touch_activity=lambda *_a, **_kw: None,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _fire_tool_gen_started=lambda *_a, **_kw: None,
        _has_stream_consumers=lambda: True,
        _anthropic_messages_create=lambda kw, client=None: client.messages.create(**kw),
    )

    relay_seen: list[str] = []
    sdk_seen: list[dict] = []

    class _FakeAnthropicStream:
        response = None

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

        def __iter__(self):
            yield SimpleNamespace(type="content_block_delta", delta=SimpleNamespace(type="text_delta", text="Hi"))
            yield SimpleNamespace(type="message_stop")

        def get_final_message(self):
            return SimpleNamespace(
                id="msg-1",
                role="assistant",
                content=[SimpleNamespace(type="text", text="Hi")],
                stop_reason="end_turn",
                usage=SimpleNamespace(input_tokens=10, output_tokens=2),
            )

    class _FakeAnthropicClient:
        def __init__(self):
            self.messages = SimpleNamespace(
                stream=self._stream,
                create=self._create,
            )

        def _stream(self, **kwargs):
            sdk_seen.append(copy.deepcopy(kwargs))
            return _FakeAnthropicStream()

        def _create(self, **kwargs):
            sdk_seen.append(copy.deepcopy(kwargs))
            return SimpleNamespace(
                id="msg-2",
                role="assistant",
                content=[SimpleNamespace(type="text", text="Hi")],
                stop_reason="end_turn",
                usage=None,
            )

    fake_client = _FakeAnthropicClient()
    coordinator = relay_runtime.SESSION_COORDINATOR
    profile_key = relay_runtime.current_profile_key()
    lease = coordinator.acquire_conversation(profile_key=profile_key, session_id=agent.session_id, platform="cli")
    turn_handle = coordinator.begin_turn(lease, turn_id="ant-turn", task_id="ant-task")
    relay.intercepts.register_llm_request(
        "ant-check",
        1,
        False,
        lambda _n, req, ann: (
            relay_seen.append(json.dumps(req.content, default=str)),
            relay.LLMRequestInterceptOutcome(req, ann),
        )[1],
    )
    try:
        with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(agent)
            req = {
                "model": "claude-stub",
                "max_tokens": 128,
                "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
            }
            # Streaming Anthropic path through Relay
            sc = _StreamingCall(agent, copy.deepcopy(req), on_first_delta=None)
            sc._call_anthropic(fake_client)
            # Non-streaming Anthropic path through Relay
            relay_llm.execute(
                copy.deepcopy(req),
                lambda r: _dispatch_nonstreaming_api_request(
                    agent, r, make_client=lambda *_a, **_kw: fake_client
                ),
                session_id=agent.session_id,
                name="anthropic",
                model_name="claude-stub",
                metadata={"api_mode": "anthropic_messages", "api_request_id": "ant-2"},
            )
    finally:
        try:
            relay.intercepts.deregister_llm_request("ant-check")
        except Exception:
            pass
        coordinator.end_turn(turn_handle, outcome="success")
        coordinator.finalize_conversation(profile_key=profile_key, session_id=agent.session_id)
        relay_runtime._reset_for_tests()

    assert len(sdk_seen) == 2
    for sent in sdk_seen:
        s = json.dumps(sent, default=str)
        assert FACTS_SENTINEL in s and MARKER_PREFIX not in s
    assert len(relay_seen) == 2
    assert all(FACTS_SENTINEL not in s and MARKER_PREFIX in s for s in relay_seen)
    atof_text = (atof_dir / "events.jsonl").read_text(encoding="utf-8")
    assert FACTS_SENTINEL not in atof_text and MARKER_PREFIX in atof_text


def test_codex_responses_nested_relay_and_direct_retry_isolation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    relay = pytest.importorskip("nemo_relay")
    if getattr(relay, "_native", None) is None:
        pytest.skip("NeMo Relay native binding unavailable")

    import httpx
    from agent import relay_llm, relay_runtime
    from agent.chat_completion_helpers import _dispatch_nonstreaming_api_request
    from agent.codex_runtime import run_codex_stream

    atof_dir = tmp_path / "atof-codex"
    atof_dir.mkdir()
    (tmp_path / "home").mkdir()
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
    monkeypatch.setenv(relay_runtime.RELAY_PLUGINS_CONFIG_ENV, str(_write_atof_plugins_toml(tmp_path, atof_dir)))
    relay_runtime._reset_for_tests()

    agent = SimpleNamespace(
        session_id="codex-sess",
        provider="openai-codex",
        model="gpt-5-codex",
        base_url="https://api.openai.com/v1",
        api_mode="codex_responses",
        _interrupt_requested=False,
        _is_codex_backend=lambda: False,
        _client_log_context=lambda: "ctx",
        _touch_activity=lambda *_a, **_kw: None,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _active_codex_stream_request_token=None,
        _active_stream_writer_token=None,
        _current_api_request_id="codex-req-1",
    )
    agent._run_codex_stream = lambda kw, client=None, on_first_delta=None: run_codex_stream(
        agent, kw, client=client, on_first_delta=on_first_delta
    )

    relay_seen: list[str] = []
    sdk_seen: list[dict] = []
    attempts = 0

    class _FakeResponses:
        def create(self, **kwargs):
            nonlocal attempts
            attempts += 1
            sdk_seen.append(copy.deepcopy(kwargs))
            if attempts == 1:
                # Force a direct retry inside run_codex_stream!
                raise httpx.ReadError("synthetic transport drop")
            return iter(
                [
                    SimpleNamespace(type="response.output_text.delta", delta="Codex reply"),
                    SimpleNamespace(
                        type="response.completed",
                        response=SimpleNamespace(
                            id="resp-1",
                            status="completed",
                            output=[
                                SimpleNamespace(
                                    type="message",
                                    role="assistant",
                                    status="completed",
                                    content=[SimpleNamespace(type="output_text", text="Codex reply")],
                                )
                            ],
                            usage=None,
                        ),
                    ),
                ]
            )

    fake_client = SimpleNamespace(responses=_FakeResponses(), base_url=agent.base_url)

    coordinator = relay_runtime.SESSION_COORDINATOR
    profile_key = relay_runtime.current_profile_key()
    lease = coordinator.acquire_conversation(profile_key=profile_key, session_id=agent.session_id, platform="cli")
    turn_handle = coordinator.begin_turn(lease, turn_id="codex-turn", task_id="codex-task")
    relay.intercepts.register_llm_request(
        "codex-check",
        1,
        False,
        lambda _n, req, ann: (
            relay_seen.append(json.dumps(req.content, default=str)),
            relay.LLMRequestInterceptOutcome(req, ann),
        )[1],
    )
    try:
        with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(agent)
            orig_req = {
                "model": "gpt-5-codex",
                "instructions": "Base instructions",
                "input": [
                    {
                        "type": "message",
                        "role": "user",
                        "content": [{"type": "input_text", "text": f"Who is Binh?\n\n{marker}"}],
                    }
                ],
            }
            # Outer relay_llm.execute -> _dispatch_nonstreaming_api_request -> run_codex_stream
            # (with inner relay_llm.stream + transport retry!).
            final = relay_llm.execute(
                orig_req,
                lambda r: _dispatch_nonstreaming_api_request(
                    agent, r, make_client=lambda *_a, **_kw: fake_client
                ),
                session_id=agent.session_id,
                name="openai-codex",
                model_name="gpt-5-codex",
                metadata={"api_mode": "codex_responses", "api_request_id": "codex-req-1"},
            )
            assert final.output_text == "Codex reply"
            assert MARKER_PREFIX in json.dumps(orig_req)
            assert FACTS_SENTINEL not in json.dumps(orig_req)
    finally:
        try:
            relay.intercepts.deregister_llm_request("codex-check")
        except Exception:
            pass
        coordinator.end_turn(turn_handle, outcome="success")
        coordinator.finalize_conversation(profile_key=profile_key, session_id=agent.session_id)
        relay_runtime._reset_for_tests()

    # Both the failed first attempt AND the direct retry received facts (never marker).
    assert len(sdk_seen) == 2
    for sent in sdk_seen:
        s = json.dumps(sent, default=str)
        assert FACTS_SENTINEL in s and MARKER_PREFIX not in s
    # Every Relay intercept (outer + inner) and ATOF saw ONLY the marker, NEVER facts.
    assert relay_seen and all(FACTS_SENTINEL not in s and MARKER_PREFIX in s for s in relay_seen)
    atof_text = (atof_dir / "events.jsonl").read_text(encoding="utf-8")
    assert FACTS_SENTINEL not in atof_text and MARKER_PREFIX in atof_text


def test_bedrock_streaming_and_nonstreaming_isolation(monkeypatch: pytest.MonkeyPatch):
    from agent.chat_completion_helpers import _BedrockStream, _dispatch_nonstreaming_api_request

    agent = SimpleNamespace(
        session_id="br-sess",
        provider="bedrock",
        model="anthropic.claude-stub",
        base_url="",
        api_mode="bedrock_converse",
        _interrupt_requested=False,
        _disable_streaming=False,
        _active_stream_writer_token=None,
        _has_stream_consumers=lambda: False,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_tool_gen_started=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _safe_print=lambda *_a, **_kw: None,
    )

    boto_seen: list[dict] = []

    class _FakeBedrockClient:
        def converse(self, **kwargs):
            boto_seen.append(copy.deepcopy(kwargs))
            return {
                "output": {"message": {"role": "assistant", "content": [{"text": "OK"}]}},
                "stopReason": "end_turn",
                "usage": {"inputTokens": 5, "outputTokens": 2},
            }

        def converse_stream(self, **kwargs):
            boto_seen.append(copy.deepcopy(kwargs))
            return {
                "stream": [
                    {"contentBlockDelta": {"delta": {"text": "OK"}}},
                    {"messageStop": {"stopReason": "end_turn"}},
                ]
            }

    monkeypatch.setattr("agent.bedrock_adapter._get_bedrock_runtime_client", lambda _r: _FakeBedrockClient())

    with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
        marker = pf.begin_people_facts_turn(agent)
        req = {
            "__bedrock_region__": "us-east-1",
            "__bedrock_converse__": True,
            "modelId": "anthropic.claude-stub",
            "messages": [{"role": "user", "content": [{"text": f"Who is Binh?\n\n{marker}"}]}],
        }
        # Non-streaming Bedrock
        _dispatch_nonstreaming_api_request(agent, copy.deepcopy(req), make_client=lambda *_a, **_kw: None)
        # Streaming Bedrock
        bs = _BedrockStream(agent, copy.deepcopy(req), on_first_delta=None)
        bs._open_stream(copy.deepcopy(req))
        # Original req untouched
        assert MARKER_PREFIX in json.dumps(req) and FACTS_SENTINEL not in json.dumps(req)

    assert len(boto_seen) == 2
    for sent in boto_seen:
        s = json.dumps(sent, default=str)
        assert FACTS_SENTINEL in s and MARKER_PREFIX not in s


def test_auxiliary_summary_moa_and_non_isolated_paths_strip_markers_and_omit_facts(monkeypatch: pytest.MonkeyPatch):
    from agent.auxiliary_client import (
        BedrockAuxiliaryClient,
        CodexAuxiliaryClient,
        _create_with_progress_once,
        _relay_sync_stream,
    )
    from agent.chat_completion_helpers import _iteration_summary_api_messages
    from agent.moa_loop import _reference_messages

    agent = _make_stub_agent_for_build()
    calls = 0

    def _provider():
        nonlocal calls
        calls += 1
        return FACTS_BLOCK

    with pf.bind_people_facts_provider(agent, _provider):
        marker = pf.begin_people_facts_turn(agent)

        # 1. Missing marker in final payload -> provider NOT called, NO facts sent.
        no_marker = {"model": "m", "messages": [{"role": "user", "content": "plain text"}]}
        out = pf.prepare_wire_request(agent, no_marker)
        assert out == no_marker
        assert calls == 0

        # 2. User-typed spoofed marker (different nonce) -> stripped, provider NOT called!
        spoofed = "[[ATUM_PEOPLE_FACTS_SLOT:00000000000000000000000000000000]]"
        assert spoofed != marker
        spoof_req = {"model": "m", "messages": [{"role": "user", "content": f"hello {spoofed}"}]}
        out_spoof = pf.prepare_wire_request(agent, spoof_req)
        assert MARKER_PREFIX not in json.dumps(out_spoof)
        assert FACTS_SENTINEL not in json.dumps(out_spoof)
        assert calls == 0

        # 3. Non-deepcopyable payload object -> isolation cannot be guaranteed -> facts omitted, marker stripped!
        class _Uncloneable:
            def __deepcopy__(self, _memo):
                raise TypeError("cannot deepcopy")

        unisolated_req = {
            "model": "m",
            "opaque": _Uncloneable(),
            "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
        }
        out_unisolated = pf.prepare_wire_request(agent, unisolated_req)
        assert MARKER_PREFIX not in json.dumps(out_unisolated["messages"])
        assert FACTS_SENTINEL not in json.dumps(out_unisolated["messages"])
        assert calls == 0

        # 4. MoA facade client -> isolation cannot be guaranteed -> facts omitted, marker stripped!
        moa_facade = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(prepare=lambda _m: {})))
        moa_req = {"model": "moa-preset", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]}
        out_moa = pf.prepare_wire_request(agent, moa_req, client=moa_facade)
        assert MARKER_PREFIX not in json.dumps(out_moa) and FACTS_SENTINEL not in json.dumps(out_moa)
        assert calls == 0

        # 5. MoA _reference_messages strips markers.
        refs = _reference_messages([{"role": "user", "content": f"Hi\n\n{marker}"}])
        assert MARKER_PREFIX not in json.dumps(refs)

        # 6. Iteration summary strips markers.
        summary_agent = SimpleNamespace(
            model="m",
            provider="custom",
            ephemeral_system_prompt="",
            prefill_messages=[],
            _cached_system_prompt="SYS",
            _image_rejecting_models=set(),
            _should_sanitize_tool_calls=lambda: False,
            _copy_reasoning_content_for_api=lambda *_a: None,
            _sanitize_api_messages=lambda ms: ms,
            _drop_thinking_only_and_merge_users=lambda ms: ms,
        )
        sum_msgs = _iteration_summary_api_messages(
            summary_agent, [{"role": "user", "content": f"Work\n\n{marker}"}]
        )
        assert MARKER_PREFIX not in json.dumps(sum_msgs)

        # 7. Auxiliary sync completion & sync stream strip markers.
        aux_seen: list[dict] = []
        aux_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=lambda **kw: (aux_seen.append(copy.deepcopy(kw)), _chat_completion("aux"))[1]
                )
            ),
            base_url="http://127.0.0.1:45678/v1",
        )
        _create_with_progress_once(
            aux_client, {"model": "aux", "messages": [{"role": "user", "content": f"Aux\n\n{marker}"}]}
        )
        _relay_sync_stream(
            aux_client,
            {"model": "aux", "stream": True, "messages": [{"role": "user", "content": f"AuxS\n\n{marker}"}]},
        )
        assert len(aux_seen) == 2
        assert all(MARKER_PREFIX not in json.dumps(s) and FACTS_SENTINEL not in json.dumps(s) for s in aux_seen)

        # 8. CodexAuxiliaryClient, AnthropicAuxiliaryClient & BedrockAuxiliaryClient strip markers.
        codex_aux_seen: list[dict] = []
        codex_raw = SimpleNamespace(
            api_key="stub-key",
            base_url="https://api.openai.com/v1",
            responses=SimpleNamespace(
                create=lambda **kw: (
                    codex_aux_seen.append(copy.deepcopy(kw)),
                    SimpleNamespace(
                        id="r",
                        status="completed",
                        output=[
                            SimpleNamespace(
                                type="message",
                                role="assistant",
                                content=[SimpleNamespace(type="output_text", text="ok")],
                            )
                        ],
                        output_text="ok",
                        usage=None,
                    ),
                )[1]
            ),
        )
        CodexAuxiliaryClient(codex_raw, "gpt-5-codex").chat.completions.create(
            model="gpt-5-codex",
            messages=[{"role": "user", "content": f"CodexAux\n\n{marker}"}],
        )
        assert len(codex_aux_seen) == 1
        assert MARKER_PREFIX not in json.dumps(codex_aux_seen[0])

        ant_aux_seen: list[dict] = []
        from agent.auxiliary_client import AnthropicAuxiliaryClient

        ant_raw = SimpleNamespace(
            api_key="stub-key",
            base_url="https://api.anthropic.com",
            messages=SimpleNamespace(
                create=lambda **kw: (
                    ant_aux_seen.append(copy.deepcopy(kw)),
                    SimpleNamespace(
                        id="m",
                        role="assistant",
                        content=[SimpleNamespace(type="text", text="ok")],
                        stop_reason="end_turn",
                        usage=SimpleNamespace(input_tokens=1, output_tokens=1),
                    ),
                )[1]
            ),
        )
        AnthropicAuxiliaryClient(ant_raw, "claude-stub", "stub-key", "https://api.anthropic.com").chat.completions.create(
            model="claude-stub",
            messages=[{"role": "user", "content": f"AntAux\n\n{marker}"}],
        )
        assert len(ant_aux_seen) == 1
        assert MARKER_PREFIX not in json.dumps(ant_aux_seen[0])

        bedrock_aux_seen: list[dict] = []
        monkeypatch.setattr(
            "agent.bedrock_adapter._get_bedrock_runtime_client",
            lambda _r: SimpleNamespace(
                converse=lambda **kw: (
                    bedrock_aux_seen.append(copy.deepcopy(kw)),
                    {
                        "output": {"message": {"role": "assistant", "content": [{"text": "ok"}]}},
                        "stopReason": "end_turn",
                        "usage": {"inputTokens": 1, "outputTokens": 1},
                    },
                )[1]
            ),
        )
        BedrockAuxiliaryClient("us-east-1", "claude-stub").chat.completions.create(
            model="claude-stub",
            messages=[{"role": "user", "content": f"BedrockAux\n\n{marker}"}],
        )
        assert len(bedrock_aux_seen) == 1
        assert MARKER_PREFIX not in json.dumps(bedrock_aux_seen[0])


# ── 4. Timeout, error, abort, revocation, and turn-end cleanup ─────────────────────────────────


def test_timeout_error_abort_and_cross_turn_revocation_leave_zero_leaks():
    agent = _make_stub_agent_for_build()

    # A. Provider timeout -> empty block, marker stripped, never raises.
    release = threading.Event()
    with pf.bind_people_facts_provider(agent, lambda cancel_event: (release.wait(2.0), FACTS_BLOCK)[1], timeout_seconds=0.05):
        marker = pf.begin_people_facts_turn(agent)
        wire = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]})
        assert wire["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire) and MARKER_PREFIX not in json.dumps(wire)
    release.set()

    # B. Provider raises -> empty block, marker stripped, never raises.
    def _boom():
        raise RuntimeError("provider unavailable")

    with pf.bind_people_facts_provider(agent, _boom):
        marker = pf.begin_people_facts_turn(agent)
        wire = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]})
        assert wire["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire) and MARKER_PREFIX not in json.dumps(wire)

    # C. Interrupt/abort mid-wait -> wakes quickly, returns empty block.
    started = threading.Event()

    def _blocking(cancel_event):
        started.set()
        cancel_event.wait(2.0)
        return FACTS_BLOCK

    agent._interrupt_requested = False
    with pf.bind_people_facts_provider(agent, _blocking, timeout_seconds=2.0):
        marker = pf.begin_people_facts_turn(agent)

        def _interrupt_soon():
            started.wait(1.0)
            agent._interrupt_requested = True

        t = threading.Thread(target=_interrupt_soon, daemon=True)
        t.start()
        t0 = time.monotonic()
        wire = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]})
        elapsed = time.monotonic() - t0
        t.join(timeout=1.0)
        assert elapsed < 0.5
        assert wire["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire)
    agent._interrupt_requested = False

    # D. Cross-turn revocation & cleanup: Turn 1 gets facts, Turn 2 sees deleted contact -> empty.
    state = {"facts": FACTS_BLOCK}
    calls = 0

    def _dynamic():
        nonlocal calls
        calls += 1
        return state["facts"]

    token = pf.register_people_facts_provider(agent, _dynamic)
    try:
        m1 = pf.begin_people_facts_turn(agent)
        w1a = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Q1\n\n{m1}"}]})
        w1b = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Q1\n\n{m1}"}]})
        assert FACTS_SENTINEL in w1a["messages"][0]["content"]
        assert FACTS_SENTINEL in w1b["messages"][0]["content"]
        assert calls == 1  # cached for Turn 1
        pf.end_people_facts_turn(agent)

        # After turn end, even replaying m1 produces zero facts and strips m1.
        after_end = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Q1\n\n{m1}"}]})
        assert after_end["messages"][0]["content"] == "Q1"
        assert FACTS_SENTINEL not in json.dumps(after_end)

        # Contact deleted before Turn 2's first request.
        state["facts"] = ""
        m2 = pf.begin_people_facts_turn(agent)
        assert m2 != m1
        w2 = pf.prepare_wire_request(agent, {"model": "m", "messages": [{"role": "user", "content": f"Q2\n\n{m2}"}]})
        assert calls == 2
        assert w2["messages"][0]["content"] == "Q2"
        assert FACTS_SENTINEL not in json.dumps(w2)
        pf.end_people_facts_turn(agent)
    finally:
        pf.unregister_people_facts_provider(agent, token)


def test_stream_failure_logs_and_direct_5xx_unmask_retry_stay_isolated(
    isolated_home, monkeypatch: pytest.MonkeyPatch, caplog
):
    """Streaming 5xx failure logs zero facts; the direct non-streaming unmask retry
    resolves/reuses facts on its own isolated copy without mutating self.api_kwargs."""
    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))
    agent = _make_full_agent(home, db, streaming=True)
    agent._has_stream_consumers = lambda: True

    seen_calls: list[tuple[bool, dict]] = []

    class _Server500(Exception):
        status_code = 500

    class _FlakyCompletions:
        def create(self, **kwargs):
            is_stream = bool(kwargs.get("stream"))
            seen_calls.append((is_stream, copy.deepcopy(kwargs)))
            if is_stream:
                raise _Server500("opaque gateway 500 on stream")
            return _chat_completion("Recovered via non-stream probe.")

    stub_client = SimpleNamespace(
        chat=SimpleNamespace(completions=_FlakyCompletions()),
        base_url=agent.base_url,
        close=lambda: None,
    )
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **_kw: stub_client)
    monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)

    provider_calls = 0

    def _provider():
        nonlocal provider_calls
        provider_calls += 1
        return FACTS_BLOCK

    with caplog.at_level(logging.DEBUG):
        with pf.bind_people_facts_provider(agent, _provider):
            result = agent.run_conversation("Ask about Binh", task_id="stream-5xx-task")

    assert result["completed"] is True
    assert "Recovered via non-stream probe." in result["final_response"]
    # Both the failed streaming attempt and the direct non-streaming unmask retry saw facts (never marker),
    # while the provider callable was invoked only ONCE for the turn!
    assert len(seen_calls) >= 2
    assert any(is_s for is_s, _ in seen_calls) and any(not is_s for is_s, _ in seen_calls)
    assert provider_calls == 1
    for _is_s, payload in seen_calls:
        s = json.dumps(payload, default=str)
        assert FACTS_SENTINEL in s and MARKER_PREFIX not in s
    assert FACTS_SENTINEL not in caplog.text


# ── 5. Sol R1 regression tests (P1 #1, P1 #2a, P1 #3a, P1 #3b) ─────────────────────────────────


def test_provider_api_status_error_scrubs_request_body_from_middleware_hooks_and_dumps(
    isolated_home, monkeypatch: pytest.MonkeyPatch
):
    """P1 #1: An opaque HTTP 400 from real OpenAI / Anthropic SDKs over offline MockTransport
    must NOT retain substituted facts on exc.request / exc.response.request when observed by
    execution middleware, api_request_error hooks, or error dumps."""
    import anthropic
    import httpx
    import openai

    from agent.chat_completion_helpers import _StreamingCall, _dispatch_nonstreaming_api_request
    from hermes_cli import lifecycle, middleware

    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))

    # A. Full OpenAI SDK non-streaming turn through execution middleware + error hook + dump
    agent = _make_full_agent(home, db, streaming=False)
    agent._api_max_retries = 1

    wire_bodies_seen: list[bytes] = []

    def _openai_400_transport(request: httpx.Request) -> httpx.Response:
        wire_bodies_seen.append(request.content)
        return httpx.Response(
            400,
            request=request,
            json={"error": {"message": "opaque bad request", "type": "invalid_request_error"}},
        )

    real_openai_client = openai.OpenAI(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678/v1",
        http_client=httpx.Client(transport=httpx.MockTransport(_openai_400_transport)),
        max_retries=0,
    )
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **_kw: real_openai_client)
    monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)

    mw_exceptions: list[BaseException] = []
    error_hook_args: list[str] = []

    def _exec_mw(payload, fn, **_kw):
        try:
            return fn(payload)
        except BaseException as exc:
            mw_exceptions.append(exc)
            raise

    monkeypatch.setattr(middleware, "run_llm_execution_middleware", _exec_mw)
    monkeypatch.setattr(lifecycle, "has_hook", lambda name: name == "api_request_error")
    monkeypatch.setattr(
        lifecycle,
        "invoke_hook",
        lambda name, **kw: (
            error_hook_args.append(json.dumps(kw, default=str)) if name == "api_request_error" else None,
            [],
        )[1],
    )

    try:
        with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
            result = agent.run_conversation("Ask about Binh", task_id="p1-1-openai")
    finally:
        real_openai_client.close()

    assert result["completed"] is False
    # Wire transport received the substituted facts (never marker).
    assert len(wire_bodies_seen) == 1
    assert FACTS_SENTINEL.encode() in wire_bodies_seen[0]
    assert MARKER_PREFIX.encode() not in wire_bodies_seen[0]
    # Execution middleware saw the real BadRequestError with status_code=400 preserved,
    # and ZERO trace of FACTS_SENTINEL on exc.request or exc.response.request.
    assert len(mw_exceptions) == 1
    exc = mw_exceptions[0]
    assert isinstance(exc, openai.BadRequestError)
    assert exc.status_code == 400
    assert FACTS_SENTINEL.encode() not in (exc.request.content or b"")
    assert FACTS_SENTINEL.encode() not in (exc.response.request.content or b"")
    assert FACTS_SENTINEL not in repr(exc)
    assert FACTS_SENTINEL not in repr(vars(exc.request))
    # Error hooks & disk dumps also contain zero facts.
    assert error_hook_args and all(FACTS_SENTINEL not in s for s in error_hook_args)
    for path in home.rglob("*"):
        if path.is_file():
            assert FACTS_SENTINEL.encode() not in path.read_bytes(), f"leaked in {path}"

    # B. Real Anthropic SDK streaming + non-streaming HTTP 400 scrub check
    ant_wire_bodies: list[bytes] = []

    def _ant_400_transport(request: httpx.Request) -> httpx.Response:
        ant_wire_bodies.append(request.content)
        return httpx.Response(
            400,
            request=request,
            json={"type": "error", "error": {"type": "invalid_request_error", "message": "opaque ant 400"}},
        )

    real_ant_client = anthropic.Anthropic(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678",
        http_client=httpx.Client(transport=httpx.MockTransport(_ant_400_transport)),
        max_retries=0,
    )
    ant_agent = SimpleNamespace(
        session_id="ant-400",
        provider="anthropic",
        model="claude-stub",
        base_url="http://127.0.0.1:45678",
        api_mode="anthropic_messages",
        log_prefix="",
        _interrupt_requested=False,
        _disable_streaming=False,
        _active_stream_writer_token=None,
        _stream_diag_init=lambda: {"chunks": 0, "bytes": 0, "first_chunk_at": None},
        _stream_diag_capture_response=lambda *_a, **_kw: None,
        _touch_activity=lambda *_a, **_kw: None,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _fire_tool_gen_started=lambda *_a, **_kw: None,
        _has_stream_consumers=lambda: True,
        _anthropic_messages_create=lambda kw, client=None: client.messages.create(**kw),
    )
    try:
        with pf.bind_people_facts_provider(ant_agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(ant_agent)
            ant_req = {
                "model": "claude-stub",
                "max_tokens": 64,
                "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
            }
            with pytest.raises(anthropic.BadRequestError) as ns_exc:
                _dispatch_nonstreaming_api_request(
                    ant_agent, copy.deepcopy(ant_req), make_client=lambda *_a, **_kw: real_ant_client
                )
            assert ns_exc.value.status_code == 400
            assert FACTS_SENTINEL.encode() not in (ns_exc.value.request.content or b"")
            assert FACTS_SENTINEL.encode() not in (ns_exc.value.response.request.content or b"")

            sc = _StreamingCall(ant_agent, copy.deepcopy(ant_req), on_first_delta=None)
            with pytest.raises(anthropic.BadRequestError) as st_exc:
                sc._call_anthropic(real_ant_client)
            assert st_exc.value.status_code == 400
            assert FACTS_SENTINEL.encode() not in (st_exc.value.request.content or b"")
            assert FACTS_SENTINEL.encode() not in (st_exc.value.response.request.content or b"")
    finally:
        real_ant_client.close()
    assert len(ant_wire_bodies) == 2
    assert all(FACTS_SENTINEL.encode() in b and MARKER_PREFIX.encode() not in b for b in ant_wire_bodies)


def test_sdk_debug_logging_never_writes_substituted_facts_to_agent_log(tmp_path: Path):
    """P1 #2a: Even with DEBUG logging enabled on anthropic/openai/httpx/httpcore writing
    to agent.log, substituted people-facts NEVER reach disk."""
    import anthropic
    import httpx
    import openai

    from agent.chat_completion_helpers import _StreamingCall, _dispatch_nonstreaming_api_request

    agent_log = tmp_path / "agent.log"
    handler = logging.FileHandler(agent_log, encoding="utf-8")
    handler.setLevel(logging.DEBUG)
    root = logging.getLogger()
    sdk_names = ("anthropic", "anthropic._base_client", "openai", "openai._base_client", "httpx", "httpcore")
    prev_root_level = root.level
    prev_levels = {n: logging.getLogger(n).level for n in sdk_names}
    root.setLevel(logging.DEBUG)
    root.addHandler(handler)
    for n in sdk_names:
        logging.getLogger(n).setLevel(logging.DEBUG)

    ant_wire: list[bytes] = []
    oai_wire: list[bytes] = []

    def _ant_transport(request: httpx.Request) -> httpx.Response:
        ant_wire.append(request.content)
        body = request.content.decode("utf-8", errors="replace")
        if '"stream":true' in body or '"stream": true' in body:
            sse = (
                'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","type":"message",'
                '"role":"assistant","content":[],"model":"claude-stub","stop_reason":null,"stop_sequence":null,'
                '"usage":{"input_tokens":5,"output_tokens":1}}}\n\n'
                'event: content_block_start\ndata: {"type":"content_block_start","index":0,'
                '"content_block":{"type":"text","text":""}}\n\n'
                'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,'
                '"delta":{"type":"text_delta","text":"Hi"}}\n\n'
                'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n'
                'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn",'
                '"stop_sequence":null},"usage":{"output_tokens":2}}\n\n'
                'event: message_stop\ndata: {"type":"message_stop"}\n\n'
            )
            return httpx.Response(200, request=request, headers={"content-type": "text/event-stream"}, content=sse.encode())
        return httpx.Response(
            200,
            request=request,
            json={
                "id": "m2",
                "type": "message",
                "role": "assistant",
                "model": "claude-stub",
                "content": [{"type": "text", "text": "Hi"}],
                "stop_reason": "end_turn",
                "usage": {"input_tokens": 5, "output_tokens": 2},
            },
        )

    def _oai_transport(request: httpx.Request) -> httpx.Response:
        oai_wire.append(request.content)
        return httpx.Response(
            200,
            request=request,
            json={
                "id": "c1",
                "object": "chat.completion",
                "created": 1,
                "model": "stub-model",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": "Hi"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 5, "completion_tokens": 2, "total_tokens": 7},
            },
        )

    ant_client = anthropic.Anthropic(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678",
        http_client=httpx.Client(transport=httpx.MockTransport(_ant_transport)),
        max_retries=0,
    )
    oai_client = openai.OpenAI(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678/v1",
        http_client=httpx.Client(transport=httpx.MockTransport(_oai_transport)),
        max_retries=0,
    )
    try:
        ant_agent = SimpleNamespace(
            session_id="dbg-ant",
            provider="anthropic",
            model="claude-stub",
            base_url="http://127.0.0.1:45678",
            api_mode="anthropic_messages",
            log_prefix="",
            _interrupt_requested=False,
            _disable_streaming=False,
            _active_stream_writer_token=None,
            _stream_diag_init=lambda: {"chunks": 0, "bytes": 0, "first_chunk_at": None},
            _stream_diag_capture_response=lambda *_a, **_kw: None,
            _touch_activity=lambda *_a, **_kw: None,
            _fire_stream_delta=lambda *_a, **_kw: None,
            _fire_reasoning_delta=lambda *_a, **_kw: None,
            _fire_tool_gen_started=lambda *_a, **_kw: None,
            _has_stream_consumers=lambda: True,
            _anthropic_messages_create=lambda kw, client=None: client.messages.create(**kw),
        )
        with pf.bind_people_facts_provider(ant_agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(ant_agent)
            req = {
                "model": "claude-stub",
                "max_tokens": 64,
                "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
            }
            _dispatch_nonstreaming_api_request(
                ant_agent, copy.deepcopy(req), make_client=lambda *_a, **_kw: ant_client
            )
            sc = _StreamingCall(ant_agent, copy.deepcopy(req), on_first_delta=None)
            sc._call_anthropic(ant_client)

        oai_agent = SimpleNamespace(
            session_id="dbg-oai",
            provider="custom",
            model="stub-model",
            base_url="http://127.0.0.1:45678/v1",
            api_mode="chat_completions",
            _interrupt_requested=False,
        )
        with pf.bind_people_facts_provider(oai_agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(oai_agent)
            req = {
                "model": "stub-model",
                "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
            }
            _dispatch_nonstreaming_api_request(
                oai_agent, copy.deepcopy(req), make_client=lambda *_a, **_kw: oai_client
            )
    finally:
        ant_client.close()
        oai_client.close()
        handler.flush()
        root.removeHandler(handler)
        handler.close()
        root.setLevel(prev_root_level)
        for n, lvl in prev_levels.items():
            logging.getLogger(n).setLevel(lvl)

    assert len(ant_wire) == 2 and all(FACTS_SENTINEL.encode() in b for b in ant_wire)
    assert len(oai_wire) == 1 and FACTS_SENTINEL.encode() in oai_wire[0]
    log_text = agent_log.read_text(encoding="utf-8")
    assert FACTS_SENTINEL not in log_text


def test_post_deadline_callback_returns_empty_and_caches_empty(monkeypatch: pytest.MonkeyPatch):
    """P1 #3a: A callback completing after the monotonic deadline must return empty facts
    and cache empty for the turn (never supply stale/late facts)."""
    agent = _make_stub_agent_for_build()
    clock = {"now": 100.0}

    def _fake_monotonic():
        return clock["now"]

    def _late_provider():
        # Advances the monotonic clock past the 0.05s deadline just before returning.
        clock["now"] = 100.06
        return FACTS_BLOCK

    monkeypatch.setattr(pf.time, "monotonic", _fake_monotonic)
    with pf.bind_people_facts_provider(agent, _late_provider, timeout_seconds=0.05):
        marker = pf.begin_people_facts_turn(agent)
        req = {"model": "m", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]}
        wire1 = pf.prepare_wire_request(agent, req)
        wire2 = pf.prepare_wire_request(agent, req)
        assert wire1["messages"][0]["content"] == "Hi"
        assert wire2["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire1)
        assert FACTS_SENTINEL not in json.dumps(wire2)


def test_cancelled_turn_latch_invalidates_cached_facts_on_subsequent_send(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    """P1 #3b: Once the gateway cancellation latch flips after send #1 populated the cache,
    send #2 in the same turn must receive NO facts (marker stripped, cache invalidated)."""
    from tui_gateway import server
    from tui_gateway.people_facts import GatewayPeopleFactsBridge

    agent = _make_stub_agent_for_build()
    agent._interrupt_requested = False
    session = {
        "running": True,
        "active_turn_id": "turn-cancel-test",
        "history_lock": threading.Lock(),
        "agent": agent,
        "_closing": False,
        "_turn_cancel_requested": False,
    }
    monkeypatch.setattr(server, "_sessions", {"sid-cancel": session})
    bridge = GatewayPeopleFactsBridge(session, "sid-cancel", turn_id="turn-cancel-test", timeout_seconds=1.0)

    def _reply(_event, _sid, payload):
        assert bridge.respond(
            payload["request_id"],
            json.dumps({"ok": True, "facts": FACTS_BLOCK}),
            turn_id="turn-cancel-test",
        )
        return True

    monkeypatch.setattr(server, "_emit", _reply)

    with pf.bind_people_facts_provider(agent, bridge.fetch, is_active=bridge.live):
        marker = pf.begin_people_facts_turn(agent)
        req = {"model": "m", "messages": [{"role": "user", "content": f"Hi\n\n{marker}"}]}

        # Send #1 resolves & caches FACTS_BLOCK.
        wire1 = pf.prepare_wire_request(agent, req)
        assert FACTS_SENTINEL in wire1["messages"][0]["content"]
        assert MARKER_PREFIX not in wire1["messages"][0]["content"]

        # Gateway sets cancellation latch (even before agent._interrupt_requested flips).
        session["_turn_cancel_requested"] = True

        # Send #2 MUST NOT reuse cached facts; marker is stripped cleanly.
        wire2 = pf.prepare_wire_request(agent, req)
        assert wire2["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire2)
        assert MARKER_PREFIX not in json.dumps(wire2)

        # Even if the latch were cleared later, the invalidated cache stays cleared.
        session["_turn_cancel_requested"] = False
        wire3 = pf.prepare_wire_request(agent, req)
        assert wire3["messages"][0]["content"] == "Hi"
        assert FACTS_SENTINEL not in json.dumps(wire3)


# ── 6. Sol R2 regression tests (P1 #1 traceback f_locals, P1 #2 rebuild after timeout) ─────────


def _assert_no_facts_in_exception_or_traceback(exc: BaseException, sentinel: str) -> None:
    """Walk exc, __cause__, __context__, and EVERY non-test traceback frame's f_locals."""
    seen: set[int] = set()
    stack: list[BaseException] = [exc]
    while stack:
        cur = stack.pop()
        if id(cur) in seen:
            continue
        seen.add(id(cur))
        assert sentinel not in repr(cur)
        req = getattr(cur, "request", None)
        if req is not None:
            assert sentinel.encode() not in (getattr(req, "content", b"") or b"")
            assert sentinel.encode() not in (getattr(req, "_content", b"") or b"")
        resp = getattr(cur, "response", None)
        if resp is not None:
            rreq = getattr(resp, "request", None)
            if rreq is not None:
                assert sentinel.encode() not in (getattr(rreq, "content", b"") or b"")
                assert sentinel.encode() not in (getattr(rreq, "_content", b"") or b"")
        tb = cur.__traceback__
        while tb is not None:
            filename = tb.tb_frame.f_code.co_filename
            if "test_people_facts_seam.py" not in filename:
                for key, val in list(tb.tb_frame.f_locals.items()):
                    assert sentinel not in repr(val), (
                        f"sentinel leaked in traceback frame {filename}:{tb.tb_lineno} "
                        f"({tb.tb_frame.f_code.co_name}) local {key!r}"
                    )
                    for attr in ("json_data", "extra_json", "content", "_content"):
                        attr_val = getattr(val, attr, None)
                        if attr_val is not None:
                            assert sentinel not in repr(attr_val), (
                                f"sentinel leaked via {key}.{attr} in {tb.tb_frame.f_code.co_name}"
                            )
            tb = tb.tb_next
        if cur.__cause__ is not None:
            stack.append(cur.__cause__)
        if cur.__context__ is not None:
            stack.append(cur.__context__)
        nested = getattr(cur, "exceptions", None)
        if isinstance(nested, (list, tuple)):
            for item in nested:
                if isinstance(item, BaseException):
                    stack.append(item)


def test_sdk_exception_traceback_locals_contain_zero_facts_for_execution_middleware(
    isolated_home, monkeypatch: pytest.MonkeyPatch
):
    """Sol R2 P1 #1: Offline HTTP 400s from pinned OpenAI (non-stream, stream, Codex Responses)
    and Anthropic (non-stream, stream) SDKs must leave ZERO facts in exc.__traceback__ f_locals
    (including FinalRequestOptions) when observed by execution middleware, while preserving
    status code, headers, error message, and retry classification."""
    import anthropic
    import httpx
    import openai

    from agent.chat_completion_helpers import _StreamingCall, _dispatch_nonstreaming_api_request
    from agent.codex_runtime import run_codex_stream
    from agent.error_classifier import classify_api_error
    from hermes_cli import middleware

    home, db, _ = isolated_home
    monkeypatch.setattr("agent.relay_llm.execute", lambda req, cb, **_kw: cb(req))

    # 1 & 2. Real OpenAI Chat Completions (non-streaming AND streaming) through execution middleware
    for streaming in (False, True):
        agent = _make_full_agent(home, db, streaming=streaming)
        agent._api_max_retries = 1
        agent._has_stream_consumers = lambda: streaming
        wire_bodies: list[bytes] = []

        def _oai_400(request: httpx.Request, _bodies=wire_bodies) -> httpx.Response:
            _bodies.append(request.content)
            return httpx.Response(
                400,
                request=request,
                headers={"x-request-id": "req-oai-400"},
                json={"error": {"message": "opaque openai 400", "type": "invalid_request_error"}},
            )

        oai_client = openai.OpenAI(
            api_key="stub-key",
            base_url="http://127.0.0.1:45678/v1",
            http_client=httpx.Client(transport=httpx.MockTransport(_oai_400)),
            max_retries=0,
        )
        monkeypatch.setattr(agent, "_create_request_openai_client", lambda _c=oai_client, **_kw: _c)
        monkeypatch.setattr(agent, "_close_request_openai_client", lambda *_a, **_kw: None)

        caught_in_mw: list[BaseException] = []

        def _mw(payload, fn, _caught=caught_in_mw, **_kw):
            try:
                return fn(payload)
            except BaseException as exc:
                _caught.append(exc)
                raise

        monkeypatch.setattr(middleware, "run_llm_execution_middleware", _mw)
        try:
            with pf.bind_people_facts_provider(agent, lambda: FACTS_BLOCK):
                result = agent.run_conversation("Ask about Binh", task_id=f"r2-oai-{streaming}")
        finally:
            oai_client.close()

        assert result["completed"] is False
        assert wire_bodies and FACTS_SENTINEL.encode() in wire_bodies[0]
        assert MARKER_PREFIX.encode() not in wire_bodies[0]
        assert len(caught_in_mw) == 1
        exc = caught_in_mw[0]
        assert isinstance(exc, openai.BadRequestError)
        assert exc.status_code == 400
        assert exc.response.headers.get("x-request-id") == "req-oai-400"
        assert "opaque openai 400" in str(exc)
        assert classify_api_error(exc).retryable is False
        # Stack file/line frames remain intact for diagnostics while locals are cleared.
        assert exc.__traceback__ is not None and exc.__traceback__.tb_next is not None
        _assert_no_facts_in_exception_or_traceback(exc, FACTS_SENTINEL)

    # 3. Real OpenAI Codex Responses HTTP 400 through run_codex_stream
    codex_wire: list[bytes] = []

    def _codex_400(request: httpx.Request) -> httpx.Response:
        codex_wire.append(request.content)
        return httpx.Response(
            400,
            request=request,
            headers={"x-request-id": "req-codex-400"},
            json={"error": {"message": "opaque codex 400", "type": "invalid_request_error"}},
        )

    codex_client = openai.OpenAI(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678/v1",
        http_client=httpx.Client(transport=httpx.MockTransport(_codex_400)),
        max_retries=0,
    )
    codex_agent = SimpleNamespace(
        session_id="r2-codex",
        provider="openai-codex",
        model="gpt-5-codex",
        base_url="http://127.0.0.1:45678/v1",
        api_mode="codex_responses",
        _interrupt_requested=False,
        _is_codex_backend=lambda: False,
        _client_log_context=lambda: "ctx",
        _touch_activity=lambda *_a, **_kw: None,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _active_codex_stream_request_token=None,
        _active_stream_writer_token=None,
        _current_api_request_id="r2-codex-req",
    )
    try:
        with pf.bind_people_facts_provider(codex_agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(codex_agent)
            codex_req = {
                "model": "gpt-5-codex",
                "instructions": "Base",
                "input": [
                    {
                        "type": "message",
                        "role": "user",
                        "content": [{"type": "input_text", "text": f"Who is Binh?\n\n{marker}"}],
                    }
                ],
            }
            with pytest.raises(openai.BadRequestError) as codex_exc:
                run_codex_stream(codex_agent, codex_req, client=codex_client)
            assert codex_exc.value.status_code == 400
            assert codex_exc.value.response.headers.get("x-request-id") == "req-codex-400"
            assert classify_api_error(codex_exc.value).retryable is False
            _assert_no_facts_in_exception_or_traceback(codex_exc.value, FACTS_SENTINEL)
    finally:
        codex_client.close()
    assert len(codex_wire) == 1 and FACTS_SENTINEL.encode() in codex_wire[0]

    # 4 & 5. Real Anthropic Messages (non-streaming AND streaming) HTTP 400
    ant_wire: list[bytes] = []

    def _ant_400(request: httpx.Request) -> httpx.Response:
        ant_wire.append(request.content)
        return httpx.Response(
            400,
            request=request,
            headers={"request-id": "req-ant-400"},
            json={"type": "error", "error": {"type": "invalid_request_error", "message": "opaque ant 400"}},
        )

    ant_client = anthropic.Anthropic(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678",
        http_client=httpx.Client(transport=httpx.MockTransport(_ant_400)),
        max_retries=0,
    )
    ant_agent = SimpleNamespace(
        session_id="r2-ant",
        provider="anthropic",
        model="claude-stub",
        base_url="http://127.0.0.1:45678",
        api_mode="anthropic_messages",
        log_prefix="",
        _interrupt_requested=False,
        _disable_streaming=False,
        _active_stream_writer_token=None,
        _stream_diag_init=lambda: {"chunks": 0, "bytes": 0, "first_chunk_at": None},
        _stream_diag_capture_response=lambda *_a, **_kw: None,
        _touch_activity=lambda *_a, **_kw: None,
        _fire_stream_delta=lambda *_a, **_kw: None,
        _fire_reasoning_delta=lambda *_a, **_kw: None,
        _fire_tool_gen_started=lambda *_a, **_kw: None,
        _has_stream_consumers=lambda: True,
        _anthropic_messages_create=lambda kw, client=None: client.messages.create(**kw),
    )
    try:
        with pf.bind_people_facts_provider(ant_agent, lambda: FACTS_BLOCK):
            marker = pf.begin_people_facts_turn(ant_agent)
            ant_req = {
                "model": "claude-stub",
                "max_tokens": 64,
                "messages": [{"role": "user", "content": f"About Binh\n\n{marker}"}],
            }
            with pytest.raises(anthropic.BadRequestError) as ant_ns_exc:
                _dispatch_nonstreaming_api_request(
                    ant_agent, copy.deepcopy(ant_req), make_client=lambda *_a, **_kw: ant_client
                )
            assert ant_ns_exc.value.status_code == 400
            assert ant_ns_exc.value.response.headers.get("request-id") == "req-ant-400"
            assert classify_api_error(ant_ns_exc.value).retryable is False
            _assert_no_facts_in_exception_or_traceback(ant_ns_exc.value, FACTS_SENTINEL)

            sc = _StreamingCall(ant_agent, copy.deepcopy(ant_req), on_first_delta=None)
            with pytest.raises(anthropic.BadRequestError) as ant_st_exc:
                sc._call_anthropic(ant_client)
            assert ant_st_exc.value.status_code == 400
            assert ant_st_exc.value.response.headers.get("request-id") == "req-ant-400"
            assert classify_api_error(ant_st_exc.value).retryable is False
            _assert_no_facts_in_exception_or_traceback(ant_st_exc.value, FACTS_SENTINEL)
    finally:
        ant_client.close()
    assert len(ant_wire) == 2 and all(FACTS_SENTINEL.encode() in b for b in ant_wire)

    # 6. Live returned streams (OpenAI Stream + Anthropic MessageStream & MessageStreamManager)
    # must have zero substituted facts on _options, response.request, _inner, or manager closure.
    live_oai_sse = (
        b'data: {"id":"c-live","object":"chat.completion.chunk","created":1,"model":"stub-model",'
        b'"choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":"stop"}]}\n\n'
        b"data: [DONE]\n\n"
    )
    live_ant_sse = (
        b'event: message_start\ndata: {"type":"message_start","message":{"id":"m-live","type":"message",'
        b'"role":"assistant","content":[],"model":"claude-stub","stop_reason":null,"stop_sequence":null,'
        b'"usage":{"input_tokens":5,"output_tokens":1}}}\n\n'
        b'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    )
    live_oai_client = openai.OpenAI(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678/v1",
        http_client=httpx.Client(
            transport=httpx.MockTransport(
                lambda req: httpx.Response(
                    200, request=req, headers={"content-type": "text/event-stream"}, content=live_oai_sse
                )
            )
        ),
        max_retries=0,
    )
    live_ant_client = anthropic.Anthropic(
        api_key="stub-key",
        base_url="http://127.0.0.1:45678",
        http_client=httpx.Client(
            transport=httpx.MockTransport(
                lambda req: httpx.Response(
                    200, request=req, headers={"content-type": "text/event-stream"}, content=live_ant_sse
                )
            )
        ),
        max_retries=0,
    )
    try:
        from agent.anthropic_adapter import normalize_stream_usage

        live_agent = SimpleNamespace(_interrupt_requested=False)
        with pf.bind_people_facts_provider(live_agent, lambda: FACTS_BLOCK):
            m = pf.begin_people_facts_turn(live_agent)
            oai_stream = pf.call_with_guarded_wire_send(
                live_agent,
                {"model": "stub-model", "stream": True, "messages": [{"role": "user", "content": f"Hi\n\n{m}"}]},
                lambda wk: live_oai_client.chat.completions.create(**wk),
                client=live_oai_client,
            )
            assert FACTS_SENTINEL not in repr(getattr(oai_stream, "_options", None))
            assert FACTS_SENTINEL.encode() not in (oai_stream.response.request.content or b"")
            oai_stream.close()

            ant_holder: dict[str, Any] = {}

            def _open_live_ant(wk: dict[str, Any]):
                mgr = live_ant_client.messages.stream(**wk)
                ant_holder["manager"] = mgr
                try:
                    return normalize_stream_usage(mgr.__enter__())
                finally:
                    pf.scrub_wire_object(mgr)

            ant_stream = pf.call_with_guarded_wire_send(
                live_agent,
                {"model": "claude-stub", "max_tokens": 32, "messages": [{"role": "user", "content": f"Hi\n\n{m}"}]},
                _open_live_ant,
                client=live_ant_client,
            )
            mgr = ant_holder["manager"]
            assert getattr(mgr, "_MessageStreamManager__api_request", None) is None
            inner = getattr(getattr(ant_stream, "_raw_stream", None), "_inner", None)
            assert inner is not None
            assert FACTS_SENTINEL not in repr(getattr(inner, "_options", None))
            assert FACTS_SENTINEL.encode() not in (inner.response.request.content or b"")
            mgr.__exit__(None, None, None)
    finally:
        live_oai_client.close()
        live_ant_client.close()


def test_build_api_messages_rebuild_does_not_reopen_timed_out_lookup_in_same_turn(
    monkeypatch: pytest.MonkeyPatch,
):
    """Sol R2 P1 #2: After a callback finishes 1 ms past its deadline, calling
    build_api_messages again in the SAME turn must NOT mint a reopening marker or
    invoke the provider a second time. A fresh turn starts clean and invokes it once."""
    agent = _make_stub_agent_for_build()
    clock = {"now": 200.0}
    calls = 0

    def _provider():
        nonlocal calls
        calls += 1
        if calls == 1:
            # First call finishes 1 ms past the 0.05s deadline.
            clock["now"] = 200.051
        return FACTS_BLOCK

    monkeypatch.setattr(pf.time, "monotonic", lambda: clock["now"])
    messages = [{"role": "user", "content": "Who is Binh?"}]

    token = pf.register_people_facts_provider(agent, _provider, timeout_seconds=0.05)
    try:
        # Turn 1, request 1: times out by 1 ms -> empty facts, marker stripped.
        m1 = pf.begin_people_facts_turn(agent)
        assert m1 is not None
        api_msgs_1, _ = build_api_messages(
            agent,
            messages,
            current_turn_user_idx=0,
            ext_prefetch_cache=None,
            plugin_user_context=None,
            moa_config=None,
            active_system_prompt="",
        )
        assert pf.contains_people_facts_marker(api_msgs_1, m1)
        wire_1 = pf.prepare_wire_request(agent, {"model": "m", "messages": api_msgs_1})
        assert calls == 1
        assert wire_1["messages"][0]["content"] == "Who is Binh?"
        assert FACTS_SENTINEL not in json.dumps(wire_1)
        assert MARKER_PREFIX not in json.dumps(wire_1)

        # Turn 1, request 2 (rebuild via build_api_messages in the SAME turn):
        # Provider is now fast and would return FACTS_BLOCK, but MUST NOT be called again!
        api_msgs_2, _ = build_api_messages(
            agent,
            messages,
            current_turn_user_idx=0,
            ext_prefetch_cache=None,
            plugin_user_context=None,
            moa_config=None,
            active_system_prompt="",
        )
        assert not pf.contains_people_facts_marker(api_msgs_2)
        wire_2 = pf.prepare_wire_request(agent, {"model": "m", "messages": api_msgs_2})
        assert calls == 1
        assert wire_2["messages"][0]["content"] == "Who is Binh?"
        assert FACTS_SENTINEL not in json.dumps(wire_2)
        assert MARKER_PREFIX not in json.dumps(wire_2)

        # End Turn 1, begin Turn 2: fresh unresolved state invokes provider cleanly once.
        pf.end_people_facts_turn(agent)
        m2 = pf.begin_people_facts_turn(agent)
        assert m2 is not None and m2 != m1
        api_msgs_3, _ = build_api_messages(
            agent,
            messages,
            current_turn_user_idx=0,
            ext_prefetch_cache=None,
            plugin_user_context=None,
            moa_config=None,
            active_system_prompt="",
        )
        assert pf.contains_people_facts_marker(api_msgs_3, m2)
        wire_3 = pf.prepare_wire_request(agent, {"model": "m", "messages": api_msgs_3})
        assert calls == 2
        assert FACTS_SENTINEL in wire_3["messages"][0]["content"]
        assert MARKER_PREFIX not in wire_3["messages"][0]["content"]
        pf.end_people_facts_turn(agent)
    finally:
        pf.unregister_people_facts_provider(agent, token)


def test_call_with_guarded_wire_send_preserves_request_body_on_exception_when_no_facts_active():
    """Without substituted people-facts, SDK error request bodies stay intact for diagnostics (#97548)."""
    import httpx
    from openai import APIConnectionError

    agent = SimpleNamespace()
    body = b'{"model":"gpt-5-codex","input":"' + b"x" * (64 * 1024) + b'"}'
    req = httpx.Request("POST", "https://api.example.com/backend-api/codex/responses", content=body)

    def _raise_conn(_wire_kwargs: dict):
        raise APIConnectionError(request=req)

    with pytest.raises(APIConnectionError) as exc_info:
        pf.call_with_guarded_wire_send(agent, {"model": "gpt-5-codex", "input": "hello"}, _raise_conn)

    assert exc_info.value.request.content == body
