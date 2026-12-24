"""Offline contracts separating transport health from conversation recovery."""
import asyncio
from datetime import datetime, timedelta, timezone, UTC
from types import SimpleNamespace
from unittest.mock import AsyncMock
import pytest

@pytest.mark.asyncio
@pytest.mark.parametrize('error', [TimeoutError(), ConnectionResetError(), OSError('network down')])
async def test_transient_sync_never_posts_or_wedges(tmp_path, monkeypatch, error):
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    from tests.gateway.test_matrix_durable_intake import adapter
    from gateway.status import write_runtime_status, read_runtime_status
    a = adapter(tmp_path)
    a._joined_rooms = {'!group'}
    a.send = AsyncMock()
    write_runtime_status(gateway_state='running')
    await a._intake_failure(error)
    assert not a.send.called
    assert not read_runtime_status()['platforms'].get('matrix', {}).get('needs_attention')
    a._intake.close()

@pytest.mark.asyncio
async def test_wedge_notice_only_configured_control_room(tmp_path, monkeypatch):
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    from tests.gateway.test_matrix_durable_intake import adapter
    from plugins.platforms.matrix.intake import IntakeGapError
    a = adapter(tmp_path)
    a.config.extra['control_room'] = '!owner'
    a._joined_rooms = {'!group', '!owner'}
    a.send = AsyncMock(return_value=SimpleNamespace(success=True))
    await a._intake_failure(IntakeGapError('gap'))
    await a._intake_failure(IntakeGapError('gap'))
    assert [c.kwargs['chat_id'] for c in a.send.call_args_list] == ['!owner']
    a._intake.close()





def test_restore_zero_and_missing_timestamp_not_now(tmp_path):
    from gateway.session_envelope import restore_native
    from gateway.session import SessionSource
    from gateway.config import Platform
    payload = {'text':'yes', 'native_text_v1': {'source':dict(SessionSource(platform=Platform.MATRIX, chat_id='!room').to_dict(), is_bot=False), 'timestamp':'1970-01-01T00:00:00+00:00', 'event':{}}}
    assert restore_native(payload).timestamp.timestamp() == 0
    del payload['native_text_v1']['timestamp']
    assert restore_native(payload).timestamp.timestamp() == 0

@pytest.mark.asyncio
async def test_boot_scan_only_latest_old_epoch_failure(tmp_path, monkeypatch):
    from persistence.conversation.sessions import NewSession
    from persistence.sqlite.authority._admission_store import admit_session_input, claim_session_input, settle_session_input
    from persistence.sqlite.authority._runtime_ends import begin_runtime_epoch
    from persistence_assembly import open_persistence, profile_scope
    from gateway.run_runtime import recover_profile_native_sessions
    store = open_persistence(profile_scope(home=tmp_path), eager=True)
    db = store._bound_store().holder()
    epoch = begin_runtime_epoch(db, instance_id='first')
    for sid in ['old_failure', 'eligible', 'current']:
        store.sessions.create(NewSession(session_id=sid, source='matrix'))
        row, _ = admit_session_input(db, epoch=epoch, principal_id='p', session_id=sid, request_id='fail', payload={'text':'hello'})
        claimed = claim_session_input(db, epoch=epoch, session_id=sid)
        settle_session_input(db, epoch=epoch, admission_id=row['admission_id'], generation=claimed['generation'], outcome='failed')
    row, _ = admit_session_input(db, epoch=epoch, principal_id='p', session_id='old_failure', request_id='success', payload={'text':'ok'})
    claimed = claim_session_input(db, epoch=epoch, session_id='old_failure')
    settle_session_input(db, epoch=epoch, admission_id=row['admission_id'], generation=claimed['generation'], outcome='completed')
    # The scan must exclude current-epoch failed rows and obsolete failures before binding.
    db._read_all("SELECT * FROM session_admissions WHERE target_session_id='current'")
    current_epoch = begin_runtime_epoch(db, instance_id='second')
    db._conn.execute("UPDATE session_admissions SET owner_epoch=? WHERE target_session_id='current'", (current_epoch,))
    db._conn.commit()
    from contextlib import nullcontext
    monkeypatch.setattr('gateway.session_authorities.owner_scope', lambda a: nullcontext())
    monkeypatch.setattr('gateway.session_results.admission_result', lambda db, aid: {'result':{'failure_reason':'session_persistence_failed:disk'}})
    recover = AsyncMock(return_value={})
    authority = SimpleNamespace(db=db, persistence=store, epoch=current_epoch, profile_id='default',
                                sessions={}, logical_owner=lambda sid: sid, recover_native_sessions=recover)
    runner = SimpleNamespace(session_store=SimpleNamespace(list_sessions=lambda:[SimpleNamespace(session_id=s, origin=s) for s in ['old_failure','eligible','current']]), _adapter_for_source=lambda s:s, _restored_source=lambda e: e.origin)
    await recover_profile_native_sessions(runner, authority)
    assert [b[0] for b in recover.call_args.args[0]] == ['eligible']
    store.close()

@pytest.mark.asyncio
async def test_long_outage_alert_is_quiet_and_healthy(tmp_path, monkeypatch):
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    (tmp_path/'config.yaml').write_text('agent:\n  reconnect_attention_after: 60\n')
    from tests.gateway.test_matrix_durable_intake import adapter
    from gateway.status import write_runtime_status, read_runtime_status
    from gateway.readiness import collect_runtime_readiness
    a = adapter(tmp_path)
    a.send = AsyncMock()
    write_runtime_status(gateway_state='running')
    await a._intake_failure(TimeoutError())
    a._sync_outage_started -= 61
    await a._intake_failure(TimeoutError())
    result = collect_runtime_readiness(configured_model='fixture', runtime_status=read_runtime_status())
    assert result['process_healthy'] is True
    assert result['alert']['code'] == 'sync_outage'
    assert result['wedge'] is None
    a.send.assert_not_called()
    a._intake.close()



@pytest.mark.asyncio
async def test_broken_intake_journal_can_still_notice_owner_once(tmp_path, monkeypatch):
    import sqlite3
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    from tests.gateway.test_matrix_durable_intake import adapter
    from gateway.readiness import collect_runtime_readiness
    from gateway.status import write_runtime_status, read_runtime_status
    a = adapter(tmp_path)
    a.config.extra['control_room'] = '!owner'
    a.send = AsyncMock(return_value=SimpleNamespace(success=True))
    write_runtime_status(gateway_state='running')
    a._intake.close()
    for _ in range(2):
        await a._intake_failure(sqlite3.OperationalError('disk full'))
    a.send.assert_awaited_once()
    assert a.send.call_args.kwargs['chat_id'] == '!owner'
    result = collect_runtime_readiness(configured_model='fixture', runtime_status=read_runtime_status())
    assert result['wedge']['kind'] == 'journal'
    assert result['alert']['code'] == 'intake_wedged'
    assert result['process_healthy'] is False


@pytest.mark.asyncio
async def test_wedge_without_owner_control_never_broadcasts(tmp_path, monkeypatch):
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    from tests.gateway.test_matrix_durable_intake import adapter
    from plugins.platforms.matrix.intake import IntakeGapError
    a = adapter(tmp_path)
    a._joined_rooms = {'!group'}
    a.send = AsyncMock()
    await a._intake_failure(IntakeGapError('gap'))
    a.send.assert_not_called()
    a._intake.close()
