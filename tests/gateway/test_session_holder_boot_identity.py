"""Durable session/compression owners must survive PID reuse across sandbox boots."""
import json
import os
import subprocess
import sys
import time

import pytest

from gateway import status
from hermes_state import SessionDB
from process_identity import holder_namespace_token, holder_process_is_dead as _compression_lock_holder_process_is_dead
from persistence.sqlite._state import common


@pytest.fixture
def boot(monkeypatch):
    monkeypatch.setattr(status, 'get_process_epoch', lambda: 'boot-A:1')
    return monkeypatch


def holder(turn):
    return f'pid={os.getpid()}{holder_namespace_token()}:turn={turn}'


@pytest.mark.parametrize('kind', ['turn', 'compression'])
def test_restart_reclaims_without_wait_even_when_pid_is_our_own(tmp_path, boot, kind):
    path = tmp_path / 'state.db'
    db = SessionDB(path)
    db.create_session('s', source='test')
    old = holder('crashed')
    acquire = (
        (lambda sid, h: db._store.coordination.try_acquire_turn_lease(session_id=sid, holder=h))
        if kind == 'turn'
        else (lambda sid, h: db._store.coordination.try_acquire_compression_lock(session_id=sid, holder=h))
    )
    assert acquire('s', old)
    db.close()  # durable row survives the crashed runtime
    boot.setattr(status, 'get_process_epoch', lambda: 'boot-B:1')
    db = SessionDB(path)
    try:
        if kind == 'turn':
            assert db._store.coordination.try_acquire_turn_lease(
                session_id='s', holder=holder('next'))
            # Late cleanup from the crashed turn cannot delete the successor.
            db._store.coordination.release_turn_lease(session_id='s', holder=old)
            assert not db._store.coordination.try_acquire_turn_lease(session_id='s', holder=holder('third'))
        else:
            assert db._store.coordination.try_acquire_compression_lock(session_id='s', holder=holder('next'))
    finally:
        db.close()


def test_same_boot_live_process_blocks(tmp_path, boot):
    db = SessionDB(tmp_path / 'state.db')
    try:
        db.create_session('s', source='test')
        assert db._store.coordination.try_acquire_turn_lease(session_id='s', holder=holder('live'))
        assert not db._store.coordination.try_acquire_turn_lease(session_id='s', holder=holder('contender'))
        assert not _compression_lock_holder_process_is_dead(holder('live'))
    finally:
        db.close()


def test_legacy_row_defers_only_until_expiry(tmp_path, boot):
    db = SessionDB(tmp_path / 'state.db')
    try:
        db.create_session('s', source='test')
        legacy = f'pid={os.getpid()}:turn=legacy'
        assert db._store.coordination.try_acquire_turn_lease(session_id='s', holder=legacy)
        assert not db._store.coordination.try_acquire_turn_lease(session_id='s', holder=holder('new'))
        db._store._bound_store().holder()._execute_write(
            lambda conn: conn.execute('UPDATE session_turn_leases SET expires_at=?', (time.time() - 1,)))
        assert db._store.coordination.try_acquire_turn_lease(session_id='s', holder=holder('new'))
    finally:
        db.close()


def test_file_lock_metadata_carries_boot_and_rejects_recycled_pid(tmp_path, boot):
    with (tmp_path / 'repair.lock').open('w+b') as handle:
        common._write_lock_holder_record(handle)
        record = common._read_lock_holder_record(handle)
    assert record['boot_epoch'] == 'boot-A:1'
    assert not common._lock_holder_provably_dead(record)
    boot.setattr(status, 'get_process_epoch', lambda: 'boot-B:1')
    assert common._lock_holder_provably_dead(record)
    record.pop('boot_epoch')
    assert not common._lock_holder_provably_dead(record)  # legacy live owner remains protected


@pytest.mark.parametrize('kind', ['turn', 'compression'])
def test_two_real_processes_never_own_same_turn(tmp_path, boot, kind):
    path = tmp_path / 'state.db'
    db = SessionDB(path)
    db.create_session('s', source='test')
    acquire = (
        (lambda sid, h: db._store.coordination.try_acquire_turn_lease(session_id=sid, holder=h))
        if kind == 'turn'
        else (lambda sid, h: db._store.coordination.try_acquire_compression_lock(session_id=sid, holder=h))
    )
    assert acquire('s', holder('crashed'))
    db.close()
    code = '''
import json, os, sys
from pathlib import Path
from gateway import status
from hermes_state import SessionDB
from process_identity import holder_namespace_token
status.get_process_epoch = lambda: 'boot-B:1'
db = SessionDB(Path(sys.argv[1]))
owner = f'pid={os.getpid()}{holder_namespace_token()}:turn=child'
coord = db._store.coordination
acquire = (
    (lambda sid, h: coord.try_acquire_turn_lease(session_id=sid, holder=h))
    if sys.argv[2] == 'turn'
    else (lambda sid, h: coord.try_acquire_compression_lock(session_id=sid, holder=h))
)
release = (
    (lambda sid, h: coord.release_turn_lease(session_id=sid, holder=h))
    if sys.argv[2] == 'turn'
    else (lambda sid, h: coord.release_compression_lock(session_id=sid, holder=h))
)
won = acquire('s', owner)
print(json.dumps(won), flush=True)
sys.stdin.readline()  # keep winner alive until both contenders have reported
if won: release('s', owner)
db.close()
'''
    children = [subprocess.Popen([sys.executable, '-c', code, str(path), kind], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(2)]
    try:
        import select
        results = []
        for child in children:
            ready, _, _ = select.select([child.stdout], [], [], 30)
            assert ready, 'child did not report admission'
            results.append(json.loads(child.stdout.readline()))
        assert sum(results) == 1
    finally:
        for child in children:
            _out, err = child.communicate('\n', timeout=30)
            assert child.returncode == 0, err


def test_same_boot_namespace_rules_and_unreadable_witness_stay_conservative(boot):
    import process_identity as identity

    boot.setattr(identity, '_LOCAL_PID_NS', identity.LocalPidNamespace('42', True))
    stamped = holder('live')
    assert identity.holder_pid_checkable(stamped)
    assert not identity.holder_pid_checkable(stamped.replace('pidns=42', 'pidns=43'))
    assert not identity.holder_pid_checkable('pid=999999:turn=legacy')
    boot.setattr(status, 'get_process_epoch', lambda: None)
    assert ':boot_epoch=' not in holder('no-witness')
    assert not identity.holder_boot_epoch_conflicts('pid=999999:boot_epoch=broken:turn=x')


def test_live_file_lock_is_not_broken_in_same_boot(tmp_path, boot):
    pytest.importorskip('fcntl')
    import fcntl

    path = tmp_path / 'repair.lock'
    with path.open('a+b') as owner, path.open('a+b') as contender:
        fcntl.flock(owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        common._write_lock_holder_record(owner)
        acquired, returned = common._acquire_db_flock(path, contender, 0, 0.01, 'test')
        assert acquired is False
        assert returned is contender
        assert path.stat().st_ino == os.fstat(owner.fileno()).st_ino
