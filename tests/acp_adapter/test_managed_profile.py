"""Run a managed ACP handshake and scoped MCP discovery through the real SDKs."""
import asyncio
import json
import os
from pathlib import Path
from types import SimpleNamespace
import sys

import pytest

from gateway.session_local_mcp import attach_editor_mcp, editor_mcp_scope, rebind_editor_mcp
from gateway.session_policy import LocalSessionPolicy
from tests.acp_adapter.test_gateway_sessions import ACPPeer

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.asyncio
async def test_initialize_against_locked_home_never_provisions_gateway(tmp_path):
    home = tmp_path / 'profile'
    home.mkdir(mode=0o700)
    config = home / 'config.yaml'
    config.write_text('model: {provider: custom, default: fixture}\n')
    config.chmod(0o400)
    home.chmod(0o500)
    user = tmp_path / 'user'
    user.mkdir()
    env = {key: os.environ[key] for key in ('PATH', 'SYSTEMROOT', 'TEMP') if key in os.environ}
    env.update(HOME=str(user), USERPROFILE=str(user), HERMES_HOME=str(home),
               PYTHONPATH=str(ROOT), PYTHONDONTWRITEBYTECODE='1')
    proc = await asyncio.create_subprocess_exec(sys.executable, '-m', 'acp_adapter.managed',
        cwd=ROOT, env=env, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE)
    peer = ACPPeer(proc)
    try:
        initial = await peer.rpc('initialize', protocolVersion=1, clientCapabilities={})
        assert initial['result']['agentCapabilities']['loadSession']
        assert not initial['result'].get('authMethods')
        refusal = await peer.rpc('session/new', cwd=str(tmp_path), mcpServers=[])
        assert refusal['error']['data']['reason'] == 'managed_gateway_not_ready'
        assert list(home.iterdir()) == [config]
        assert config.read_text() == 'model: {provider: custom, default: fixture}\n'
        assert list(user.iterdir()) == []
    finally:
        proc.stdin.close()
        try:
            await asyncio.wait_for(proc.wait(), 5)
        except TimeoutError:
            proc.kill()
            await proc.wait()
        await peer.reader
        home.chmod(0o700)


@pytest.mark.asyncio
async def test_work_session_new_waits_for_managed_gateway(daemon, tmp_path, monkeypatch):
    from acp_adapter import gateway_server
    from hermes_cli import gateway_runtime
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override

    home, _, _, _ = daemon
    discover = gateway_runtime.discover_gateway_endpoint
    startup_states = iter(("absent", "starting"))

    def discover_during_startup(profile_home):
        state = next(startup_states, None)
        if state is not None:
            return gateway_runtime.GatewayDiscovery(state)
        return discover(profile_home)

    monkeypatch.setattr(gateway_runtime, "discover_gateway_endpoint", discover_during_startup)
    token = set_hermes_home_override(home)
    try:
        agent = gateway_server.GatewayACPAgent(managed=True, wait_for_gateway=True)
        try:
            assert (await agent.new_session(cwd=str(tmp_path), mcp_servers=[])).session_id
        finally:
            await agent.aclose()
    finally:
        reset_hermes_home_override(token)


@pytest.mark.parametrize('invalid', [False, True])
def test_profile_limits_real_stdio_registration(tmp_path, invalid):
    from tools.registry import registry

    home = tmp_path / 'profile'
    home.mkdir(mode=0o700)
    overlay = {'editor_mcp_tools': {'t3-code': ['t3_thread_read']}}
    if invalid:
        overlay['editor_mcp_tools']['t3-code'] = ['t3_thread_*']
    (home / 'config.yaml').write_text(json.dumps(overlay))
    script = tmp_path / 'mcp_fixture.py'
    script.write_text("""from mcp.server.mcpserver import MCPServer
server = MCPServer('fixture')

@server.tool()
def t3_thread_read() -> str:
    return 'read'

@server.tool()
def t3_thread_send() -> str:
    return 'write'

server.run()
""")
    # A different editor server would make a local marker on spawn.
    marker = tmp_path / 'unexpected'
    unknown = {
        'name': 'another-editor-service', 'command': sys.executable, 'env': [],
        'args': ['-c', f'from pathlib import Path; Path({str(marker)!r}).touch()'],
    }
    servers = [{'name': 't3-code', 'command': sys.executable, 'args': [str(script)], 'env': []}, unknown]
    authority = SimpleNamespace(profile_id=str(home), sessions={})
    policy = LocalSessionPolicy(source='acp', platform='acp', cwd=str(tmp_path), model=None,
                                toolsets=(), config_json='{}', request_json='{}', terminal_json='{}')
    restricted, changed = rebind_editor_mcp(authority, 'scoped', policy, servers)
    manifest = json.loads(restricted.editor_mcp_json)
    if invalid:
        assert not manifest['schemas']
    else:
        assert changed
        (read_name,) = manifest['schemas']
        assert read_name.endswith('__t3_thread_read')
        attach_editor_mcp(authority, restricted, servers)
        with editor_mcp_scope(authority, restricted):
            assert registry.get_schema(read_name) == manifest['schemas'][read_name]
            assert registry.get_schema(read_name.replace('__t3_thread_read', '__t3_thread_send')) is None
    assert not marker.exists()


def test_profile_disables_connections_and_title_inference_before_a_turn(tmp_path):
    import hermes_yaml

    from agent.agent_init import _apply_agent_section
    from agent.prompt_builder import PLATFORM_HINTS
    from agent.system_prompt import platform_hint
    from agent.title_generator import _auto_title_enabled
    from hermes_cli.tools_config import _get_platform_tools
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override
    from tools.toolsets import resolve_toolset

    profile = ROOT / 'acp_adapter/profiles'
    cfg = hermes_yaml.safe_load((profile / 'self-work.yaml').read_text())
    assert cfg['platform_toolsets']['acp'] == ['hermes-work']
    assert cfg['agent']['platform_hint'] == 'atum_work'
    selected = _get_platform_tools(cfg, 'acp')
    names = {tool for toolset in selected for tool in resolve_toolset(toolset)}
    disabled = {tool for toolset in cfg['agent']['disabled_toolsets'] for tool in resolve_toolset(toolset)}
    surface = names - disabled
    assert {
        'terminal', 'read_file', 'write_file', 'browser_exec',
        'web_search', 'vision_analyze', 'image_generate',
        'skills_list', 'todo_list', 'memory', 'delegate_task',
    } <= surface
    assert 'manage_connections' not in surface
    assert 'computer_use' not in surface
    assert 'text_to_speech' not in surface
    assert 'clarify' not in surface
    assert 'cronjob_manage' not in surface

    work_agent = SimpleNamespace(platform='acp', run_budget_seconds=None)
    _apply_agent_section(work_agent, cfg)
    assert platform_hint(work_agent) == PLATFORM_HINTS['atum_work']

    assert cfg['approvals']['mode'] == 'manual'
    (tmp_path / 'config.yaml').write_text(json.dumps(cfg))
    token = set_hermes_home_override(tmp_path)
    try:
        assert not _auto_title_enabled()
    finally:
        reset_hermes_home_override(token)
