"""Focused verification for neutral CLI promotions, defaults, and plugin hook parity."""

from __future__ import annotations

import time
import pytest

from approval import write_approval as wa
from hermes_cli.config_defaults import DEFAULT_CONFIG
from hermes_cli.managed_scope import load_managed_config
from hermes_cli.middleware import LLM_REQUEST_MIDDLEWARE, VALID_MIDDLEWARE
from hermes_cli.plugins import VALID_HOOKS, PluginManager
from hermes_cli.plugins_dispatch import _HOOK_TIMEOUT_FAIL_CLOSED_HOOKS
from hermes_cli.terminal_env import TERMINAL_CONFIG_ENV_MAP


def test_config_defaults_preserve_ssh_config_path_and_delegation_max_iterations():
    assert DEFAULT_CONFIG["terminal"]["ssh_config_path"] == ""
    assert TERMINAL_CONFIG_ENV_MAP["ssh_config_path"] == "TERMINAL_SSH_CONFIG_PATH"
    assert DEFAULT_CONFIG["delegation"]["max_iterations"] == 250


def test_pre_platform_send_and_admission_hooks_are_registered_with_expected_semantics():
    public_hooks = {
        "pre_gateway_dispatch",
        "post_gateway_admission",
        "pre_turn_admission",
        "pre_tool_call",
        "pre_platform_send",
    }
    assert public_hooks <= VALID_HOOKS
    assert LLM_REQUEST_MIDDLEWARE in VALID_MIDDLEWARE
    assert {"pre_tool_call", "pre_platform_send"} <= _HOOK_TIMEOUT_FAIL_CLOSED_HOOKS


def test_pre_platform_send_hook_timeout_and_exception_fail_closed(monkeypatch):
    mgr = PluginManager()

    def _slow_hook(**_kwargs):
        time.sleep(0.2)
        return {"action": "allow"}

    mgr._hooks.setdefault("pre_platform_send", []).append(_slow_hook)
    mgr._hook_owners[("pre_platform_send", id(_slow_hook))] = "slow-plugin"
    monkeypatch.setattr("hermes_cli.plugins._resolve_hook_callback_timeout", lambda: 0.02)

    results = mgr.invoke_hook("pre_platform_send", platform="slack", content="hello")
    assert results
    assert results[0]["action"] == "block"

    mgr2 = PluginManager()

    def _raising_hook(**_kwargs):
        raise RuntimeError("guard failure")

    mgr2._hooks.setdefault("pre_platform_send", []).append(_raising_hook)
    mgr2._hook_owners[("pre_platform_send", id(_raising_hook))] = "broken-plugin"
    err_results = mgr2.invoke_hook("pre_platform_send", platform="slack", content="hello")
    assert err_results
    assert err_results[0]["action"] == "block"
    assert "broken-plugin" in err_results[0]["message"]


def test_write_approval_commands_forward_record_when_accepted(monkeypatch):
    from hermes_cli import write_approval_commands as wac

    seen = {}

    def _apply_memory(payload, memory_store, *, record=None):
        seen["memory_payload"] = payload
        seen["memory_record"] = record
        return {"success": True}

    def _apply_skill(payload, *, origin="foreground", record=None):
        import json
        seen["skill_payload"] = payload
        seen["skill_record"] = record
        return json.dumps({"success": True})

    monkeypatch.setattr("tools.memory_tool.apply_memory_pending", _apply_memory)
    monkeypatch.setattr("tools.skill_manager_tool.apply_skill_pending", _apply_skill)

    mem_rec = {
        "id": "wa_mem_1",
        "payload": {"action": "add", "content": "remember"},
    }
    ok, _msg, _res = wac._apply_one(wa.MEMORY, mem_rec, memory_store=object())
    assert ok is True
    assert seen["memory_record"] is mem_rec

    skill_rec = {
        "id": "wa_skill_1",
        "payload": {"action": "create", "name": "demo"},
    }
    ok, _msg, _res = wac._apply_one(wa.SKILLS, skill_rec, memory_store=None)
    assert ok is True
    assert seen["skill_record"] is skill_rec


def test_write_approval_commands_remain_compatible_without_record_param(monkeypatch):
    from hermes_cli import write_approval_commands as wac

    called = {}

    def _legacy_apply(payload, memory_store):
        called["payload"] = payload
        return {"success": True}

    monkeypatch.setattr("tools.memory_tool.apply_memory_pending", _legacy_apply)

    mem_rec = {
        "id": "wa_mem_legacy",
        "payload": {"action": "add", "content": "remember"},
    }
    ok, _msg, _res = wac._apply_one(wa.MEMORY, mem_rec, memory_store=object())
    assert ok is True
    assert called["payload"] == {"action": "add", "content": "remember"}


def test_managed_scope_strict_fails_closed_for_missing_explicit_dir(tmp_path, monkeypatch):
    missing = tmp_path / "does-not-exist"
    monkeypatch.setenv("HERMES_MANAGED_DIR", str(missing))
    with pytest.raises(ValueError, match="managed directory is unavailable"):
        load_managed_config(strict=True)
