import json
import os
import stat

import pytest

from hermes_cli.remote_brain import enroll, validate_cutover
from hermes_yaml import safe_dump, safe_load


ENDPOINT = 'https://brain.example/mcp'


@pytest.mark.parametrize('machine', [False, True])
def test_enroll_migrates_managed_legacy_to_read_only_gbrain(tmp_path, machine):
    path = tmp_path / 'config.yaml'
    legacy = {'url': ENDPOINT, 'auth': 'oauth', 'tools': {'include': ['search', 'get_page']}}
    unrelated = {'command': 'notes-mcp'}
    client = None
    if machine:
        legacy['oauth'] = {'grant_type': 'client_credentials', 'scope': 'read'}
        client = {'client_id': 'fixture-brain-client', 'client_secret': 'fixture-client-secret'}
    path.write_text(safe_dump({'mcp_servers': {'atum-brain': legacy, 'notes': unrelated}}))

    enroll(tmp_path, ENDPOINT, client)
    enroll(tmp_path, ENDPOINT, client)

    gbrain = {**legacy, 'tools': {'include': ['search', 'query', 'get_page']}}
    assert safe_load(path.read_text())['mcp_servers'] == {'gbrain': gbrain, 'notes': unrelated}
    skill = (tmp_path / 'skills/knowledge/remote-brain/SKILL.md').read_text()
    assert 'gbrain search or query, then get_page' in skill
    if machine:
        credentials = tmp_path / 'mcp-tokens/gbrain.client.json'
        assert json.loads(credentials.read_text()) == {
            **client, 'grant_types': ['client_credentials'],
            'token_endpoint_auth_method': 'client_secret_post', 'scope': 'read',
        }
        if os.name != 'nt':
            assert stat.S_IMODE(credentials.stat().st_mode) == 0o600
        assert client['client_secret'] not in path.read_text()
        assert not (tmp_path / 'mcp-tokens/atum-brain.client.json').exists()


def test_enroll_preserves_unrelated_server_under_legacy_name(tmp_path):
    path = tmp_path / 'config.yaml'
    unrelated = {'url': 'https://other.example/mcp', 'auth': 'oauth', 'tools': {'include': ['lookup']}}
    path.write_text(safe_dump({'mcp_servers': {'atum-brain': unrelated}}))

    enroll(tmp_path, ENDPOINT)

    servers = safe_load(path.read_text())['mcp_servers']
    assert servers['atum-brain'] == unrelated
    assert servers['gbrain']['url'] == ENDPOINT


def test_enroll_preserves_conflicting_gbrain_and_oauth_state(tmp_path):
    path = tmp_path / 'config.yaml'
    before = safe_dump({'mcp_servers': {'gbrain': {'url': 'https://other.example/mcp'}}})
    path.write_text(before)

    with pytest.raises(ValueError, match='unmanaged_gbrain_mcp_server'):
        enroll(tmp_path, ENDPOINT, {'client_id': 'fixture-brain-client', 'client_secret': 'fixture-client-secret'})

    assert path.read_text() == before
    assert not (tmp_path / 'mcp-tokens').exists()


@pytest.mark.parametrize('endpoint', [
    'http://brain.example/mcp',
    'https://brain.example/mcp?extra=1',
    'https://user@localhost/mcp',
    'https://brain.example/other',
])
def test_enroll_refuses_invalid_endpoint_before_writing(tmp_path, endpoint):
    home = tmp_path / 'profile'
    with pytest.raises(ValueError, match='https_brain_endpoint_required'):
        enroll(home, endpoint)
    assert not home.exists()


def test_freeze_requires_all_coverage_and_transport_before_any_write(tmp_path):
    root = tmp_path / 'local-brain'
    root.mkdir()
    home = tmp_path / 'home'
    with pytest.raises(ValueError, match='complete_coverage'):
        enroll(home, 'https://brain.example/mcp', local_brain_root=root)
    assert not home.exists() and not (root / 'cloud-readonly.json').exists()
    receipt = dict(schema='atum.awareness-cutover/1', localRoot=str(root),
        completeInventory=True, liveTransportProven=True,
        reports=[dict(complete=True, cutoverAllowed=True, gaps=[], ledgerSeq=1, approvedSha256='a'*64)])
    file = tmp_path / 'cutover.json'
    def write():
        file.write_text(json.dumps(receipt))
        file.chmod(0o600)
    write()
    assert validate_cutover(root, file) == receipt
    for flag in ('completeInventory', 'liveTransportProven'):
        receipt[flag] = False
        write()
        with pytest.raises(ValueError): validate_cutover(root, file)
        receipt[flag] = True
    receipt['reports'][0]['gaps'] = [{'reason':'missing'}]
    write()
    with pytest.raises(ValueError): validate_cutover(root, file)
