"""Provider-owned durable continuation for an admitted native turn.

Adapters authenticate saved results. The authority retains admission, route and
FIFO ownership. The ordinary agent loop retains response consumption and tools.
"""
from contextlib import ExitStack, contextmanager
from contextvars import ContextVar
import asyncio
import json
import logging

from agent.request_checkpoint import CheckpointUnavailable

current_admission = ContextVar('native_turn_recovery_admission', default=None)


def adapters():
    from hermes_cli.plugins import get_plugin_manager
    return getattr(get_plugin_manager(), '_native_turn_recovery', {})


def _sqlite_holder(db_or_store):
    """Extract the underlying SQLite StoreHolder from a Persistence/SessionDB handle, or pass through a legacy DB/fake."""
    if hasattr(db_or_store, '_bound_store'):
        return db_or_store._bound_store().holder()
    admissions_store = getattr(getattr(db_or_store, 'admissions', None), '_store', None)
    holder_fn = getattr(admissions_store, 'holder', None)
    if callable(holder_fn):
        return holder_fn()
    if hasattr(db_or_store, 'holder') and callable(db_or_store.holder):
        return db_or_store.holder()
    return db_or_store


def _store_holder(store):
    return _sqlite_holder(store)


def _get_meta(db_or_store, key: str):
    if db_or_store is None:
        return None
    if hasattr(db_or_store, 'state_meta'):
        return db_or_store.state_meta.get(key)
    holder = _sqlite_holder(db_or_store)
    get_meta = getattr(holder, 'get_meta', None)
    return get_meta(key) if callable(get_meta) else None


def _meta_get(store, key):
    return _get_meta(store, key)


def _requeue_checkpointed_input(db_or_store, *, epoch, row, checkpoint_key, checkpoint_raw):
    """Reclaim only the exact pending checkpoint authenticated by a provider adapter."""
    return _requeue_checkpointed_in_store(
        db_or_store, epoch=epoch, row=row, checkpoint_key=checkpoint_key, checkpoint_raw=checkpoint_raw)


def _requeue_checkpointed_in_store(store, *, epoch, row, checkpoint_key, checkpoint_raw):
    requeue_method = getattr(getattr(store, 'admissions', None), 'requeue_checkpointed', None)
    if callable(requeue_method):
        return bool(requeue_method(epoch=epoch, row=row, checkpoint_key=checkpoint_key, checkpoint_raw=checkpoint_raw))
    try:
        from persistence.authority.admissions import requeue_checkpointed_input
        return bool(requeue_checkpointed_input(
            store, epoch=epoch, row=row, checkpoint_key=checkpoint_key, checkpoint_raw=checkpoint_raw))
    except ImportError:
        pass
    from persistence.sqlite.authority._runtime import _admission, _epoch, _session, refused
    holder = _store_holder(store)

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

    with refused():
        return bool(holder._execute_write(write))


class NativeTurnSettled(BaseException):
    """A provider-owned terminal result; bypass inference retries and error replies."""

    def __init__(self, response='', outcome='completed', error_detail=None):
        if outcome not in {'completed', 'failed', 'interrupted'} or not isinstance(response, str):
            raise ValueError('invalid native terminal outcome')
        if error_detail is not None and not isinstance(error_detail, str):
            raise ValueError('invalid native terminal error detail')
        self.response, self.outcome = response, outcome
        self.error_detail = error_detail


class NativeContinuationPending(BaseException):
    """Uncertain execution must bypass ordinary error-to-final-reply handlers."""


def scheduled_relay_eligible(job, *, native_sweep=False, check_in=False):
    """Only ordinary cron jobs without a pinned model may use an automatic relay route."""
    return (not native_sweep and not check_in
            and not any(job.get(k) for k in ('model', 'provider', 'model_provider', 'base_url')))


@contextmanager
def bind_turn(agent, *, prompt=None):
    row = current_admission.get()
    if row is None:
        yield
        return
    registered = adapters()
    selectors = [adapter for adapter in registered.values() if getattr(adapter, 'selects_turn', False)]
    try:
        with ExitStack() as stack:
            # Selection runs before choosing the provider-owned continuation.
            # An inactive selector is a no-op, preserving the ordinary adapter.
            for selector in selectors:
                stack.enter_context(selector.bind_turn(agent, row, **({'prompt': prompt} if prompt is not None else {})))
            selected = any(getattr(s, 'turn_selected', lambda _a: False)(agent) for s in selectors)
            adapter = registered.get(getattr(agent, 'provider', None))
            from persistence.authority.vocabulary import CRON_PRINCIPAL_ID
            if row.get('principal_id') == CRON_PRINCIPAL_ID:
                adapter = None
            if adapter is not None and adapter not in selectors and not selected:
                stack.enter_context(adapter.bind_turn(agent, row))
            elif adapter is None and not selected:
                from agent.request_checkpoint import checkpoint_key
                store = getattr(agent, '_persistence', None) or getattr(agent, '_session_db', None)
                if store is not None and _meta_get(store, checkpoint_key('native.admission:' + row['admission_id'])) is not None:
                    raise NativeContinuationPending()
            yield
    except CheckpointUnavailable as exc:
        terminal = getattr(exc, 'terminal', None)
        if terminal is not None:
            raise NativeTurnSettled(**terminal) from exc
        raise NativeContinuationPending() from exc


def recover_unknown(db, row, epoch):
    """Read-only authentication precedes the authority's transactional requeue."""
    from persistence.authority.vocabulary import CRON_PRINCIPAL_ID
    for adapter in tuple(adapters().values()):
        if row.get('principal_id') == CRON_PRINCIPAL_ID and not getattr(adapter, 'selects_turn', False):
            continue
        try:
            proof = adapter.recover(db, row)
            if proof is not None:
                if 'terminal' in proof:
                    return settle_saved(db, row, epoch, **proof)
                return _requeue_checkpointed_in_store(db, epoch=epoch, row=row, **proof)
        except Exception:
            logging.getLogger(__name__).warning('Native continuation remains fenced')
    return False


def settle_saved(db, row, epoch, *, checkpoint_key, checkpoint_raw, terminal):
    """Registered adapters authenticate a saved terminal; never replay consumed work.

    Exact checkpoint bytes, admission epoch and session generation are checked in
    the same transaction as the terminal result and transcript boundary. Pending
    proofs without a terminal keep their existing requeue semantics.
    """
    from persistence.sqlite.authority._runtime import (
        _epoch, _admission, _session, _retire_admission_workers, refused,
    )
    from persistence.sqlite.authority._admission_owner import close_discarded_turn
    from persistence.sqlite.conversation._store.messages import _append_messages_in_transaction
    from persistence.sqlite.conversation._store.terminal import RESULT_PREFIX, encode_result
    from agent.request_checkpoint import checkpoint_key as native_key
    from gateway.session_results import prepare_result

    response, outcome = terminal['response'], terminal['outcome']
    _ = NativeTurnSettled(response, outcome)  # validate the generic result contract
    _, stored = prepare_result(row, response, outcome)
    encoded_stored = json.dumps(encode_result(stored), ensure_ascii=False, sort_keys=True,
                                separators=(',', ':'), allow_nan=False)
    execution = 'native.admission:' + row['admission_id']
    holder = _store_holder(db)

    def write(conn):
        _epoch(conn, epoch)
        current = _admission(conn, row['admission_id'])
        session = _session(conn, current['target_session_id'])
        saved = conn.execute('SELECT value FROM state_meta WHERE key=?', (checkpoint_key,)).fetchone()
        checkpoint = json.loads(checkpoint_raw)
        if (current['status'] != 'unknown' or current['generation'] != row['generation']
                or current['owner_epoch'] != row['owner_epoch']
                or current['target_session_id'] != row['target_session_id']
                or session['runtime_generation'] != row['generation']
                or saved is None or saved[0] != checkpoint_raw
                or checkpoint_key != native_key(execution)
                or checkpoint.get('execution_id') != execution
                or checkpoint.get('phase') not in {'pending', 'consuming', 'completed'}):
            return False
        if response and outcome == 'completed':
            if hasattr(db, '_append_messages_in_transaction'):
                db._append_messages_in_transaction(conn, row['target_session_id'],
                    [{'role': 'assistant', 'content': response}])
            else:
                _append_messages_in_transaction(holder, conn, row['target_session_id'],
                    [{'role': 'assistant', 'content': response}])
        else:
            close_discarded_turn(holder, conn, row, 'Turn ended.',
                                 replace_after=row.get('transcript_mark'))
        conn.execute('INSERT INTO state_meta(key,value) VALUES(?,?) '
                     'ON CONFLICT(key) DO UPDATE SET value=excluded.value',
                     (RESULT_PREFIX + row['admission_id'], encoded_stored))
        _retire_admission_workers(conn, current, current['owner_epoch'])
        conn.execute("UPDATE session_admissions SET status='terminal',outcome=? WHERE admission_id=?",
                     (outcome, row['admission_id']))
        conn.execute('UPDATE sessions SET runtime_revision=runtime_revision+1 WHERE id=?',
                     (row['target_session_id'],))
        return True

    with refused():
        return holder._execute_write(write)


def reconcile_publication(db, row):
    """Revisit terminal provider work after restart, including ACK-before-close."""
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'reconcile_publication', None)
        if callback is not None:
            try:
                callback(db, row)
            except Exception:
                logging.getLogger(__name__).warning('Native publication reconciliation deferred')


def publication_ready(db, session_id):
    """A terminal provider turn may hold its FIFO until durable publication."""
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'publication_ready', None)
        owns = getattr(adapter, 'owns_session', None)
        if callback is not None and owns is not None and owns(db, session_id):
            try:
                if not callback(db, session_id):
                    return False
            except Exception:
                return False
    return True


async def reset_route(event, db=None):
    """Persist authorized provider reset intent before immediate route rotation."""
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'reset_route', None)
        if callback is not None:
            await asyncio.to_thread(callback, event, db=db)


def publication_pending(db, row):
    for adapter in tuple(adapters().values()):
        owns = getattr(adapter, 'owns_admission', None)
        callback = getattr(adapter, 'publication_pending', None)
        if callback is None or owns is None or not owns(db, row):
            continue
        try:
            if callback(db, row):
                return True
        except Exception:
            return True  # Only this adapter's admitted row can be held.
    return False


async def stop_session(db, session_id):
    """Persist provider-owned Stop even when the original worker died."""
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'stop_session', None)
        if callback is not None:
            await asyncio.to_thread(callback, db, session_id)


def pending_publications(db, session_id):
    rows = {}
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'pending_publications', None)
        if callback:
            for row in callback(db, session_id):
                rows[row['admission_id']] = row
    return list(rows.values())


def recover_routes(db):
    pending = False
    for adapter in tuple(adapters().values()):
        callback = getattr(adapter, 'recover_routes', None)
        if callback:
            pending = callback(db) or pending
    return pending


async def publish_continuations(db, runner):
    """Publish provider-owned prompts outside the model conversation."""
    for adapter in tuple(adapters().values()):
        publish = getattr(adapter, 'publish_continuations', None)
        if publish:
            try:
                await publish(db, runner)
            except Exception:
                logging.getLogger(__name__).warning('Native continuation prompt publication deferred')


async def capture_continuation(platform_adapter, event):
    """Consume an exact reply before the transport sends it into the turn FIFO."""
    for adapter in tuple(adapters().values()):
        capture = getattr(adapter, 'capture_continuation', None)
        if capture and await capture(platform_adapter, event):
            return True
    return False
