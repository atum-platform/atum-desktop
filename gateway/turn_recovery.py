"""Provider-owned durable continuation for an admitted native turn.

Adapters authenticate saved results. The authority retains admission, route and
FIFO ownership. The ordinary agent loop retains response consumption and tools.
"""
from contextlib import contextmanager
from contextvars import ContextVar
import logging

from agent.request_checkpoint import CheckpointUnavailable

current_admission = ContextVar('native_turn_recovery_admission', default=None)


def adapters():
    from hermes_cli.plugins import get_plugin_manager
    return getattr(get_plugin_manager(), '_native_turn_recovery', {})


class NativeContinuationPending(BaseException):
    """Uncertain execution must bypass ordinary error-to-final-reply handlers."""


@contextmanager
def bind_turn(agent):
    row = current_admission.get()
    adapter = adapters().get(getattr(agent, 'provider', None))
    if row is None:
        yield
        return
    if adapter is None:
        from agent.request_checkpoint import checkpoint_key
        db = getattr(agent, '_session_db', None)
        if db is not None and _get_meta(db, checkpoint_key('native.admission:' + row['admission_id'])) is not None:
            raise NativeContinuationPending()
        yield
        return
    try:
        with adapter.bind_turn(agent, row):
            yield
    except CheckpointUnavailable as exc:
        raise NativeContinuationPending() from exc


def _sqlite_holder(db_or_store):
    if hasattr(db_or_store, '_bound_store'):
        return db_or_store._bound_store().holder()
    if hasattr(db_or_store, 'holder'):
        return db_or_store.holder()
    return db_or_store


def _get_meta(db_or_store, key: str):
    if hasattr(db_or_store, 'state_meta'):
        return db_or_store.state_meta.get(key)
    holder = _sqlite_holder(db_or_store)
    return holder.get_meta(key)


def _requeue_checkpointed_input(db_or_store, *, epoch, row, checkpoint_key, checkpoint_raw):
    """Reclaim only the exact pending checkpoint authenticated by a provider adapter."""
    import json
    from persistence.sqlite.authority._runtime import _admission, _epoch, _session

    holder = _sqlite_holder(db_or_store)

    def write(conn):
        _epoch(conn, epoch)
        current = _admission(conn, row['admission_id'])
        session = _session(conn, current['target_session_id'])
        saved = conn.execute('SELECT value FROM state_meta WHERE key=?', (checkpoint_key,)).fetchone()
        if (current['status'] != 'unknown' or current['generation'] != row['generation']
                or current['owner_epoch'] != row['owner_epoch']
                or session['runtime_generation'] != row['generation']
                or saved is None or saved[0] != checkpoint_raw):
            return False
        from agent.request_checkpoint import checkpoint_key as native_key
        execution = 'native.admission:' + row['admission_id']
        checkpoint = json.loads(checkpoint_raw)
        if checkpoint_key != native_key(execution) or checkpoint.get('execution_id') != execution:
            return False
        if checkpoint.get('phase') != 'pending':
            return False
        conn.execute("UPDATE session_admissions SET status='queued' WHERE admission_id=?", (row['admission_id'],))
        return True

    return holder._execute_write(write)


def recover_unknown(db, row, epoch):
    """Read-only authentication precedes the authority's transactional requeue."""
    holder = _sqlite_holder(db)
    for adapter in tuple(adapters().values()):
        try:
            proof = adapter.recover(holder, row)
            if proof is not None:
                return _requeue_checkpointed_input(holder, epoch=epoch, row=row, **proof)
        except Exception:
            logging.getLogger(__name__).warning('Native continuation remains fenced')
    return False
