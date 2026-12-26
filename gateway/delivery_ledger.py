"""Durable delivery-obligation ledger for gateway final responses (rows in the launch home's store,
written through its coordination repository; owner pid + process-start liveness, bounded retention)
so a crash between finalize and platform ACK cannot lose a response silently. Checkpoints: record_obligation() 'pending' before
any send | mark_attempting() 'attempting' right before the await | mark_delivered() 'delivered'
only on SendResult.success | mark_failed() 'failed' on a definitive rejection. Crash semantics
(never silently resend an ambiguous send): pending = never started, redeliver plainly; attempting
= crashed mid-await, platform MAY have it, redeliver WITH a visible recovered marker; failed =
rejected once, restart is a retry boundary, also marked; delivered = prune. Attempts are capped
and stale rows expire, both -> 'abandoned' (kept briefly, then pruned). Everything is
best-effort: ledger failures must never block a send; callers wrap every call in try/except.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
import time
import uuid
from typing import Any, Callable, Dict, List, Optional

from gateway.dead_targets import classify_dead_error
from hermes_constants import get_process_hermes_home

logger = logging.getLogger(__name__)
_DB_LOCK = threading.Lock()
_HOOK_LOCK = threading.RLock()
_OBLIGATION_SCOPE_GUARDS: list[Callable[[str], None]] = []
_LEDGER_SCOPE_RESOLVERS: list[Callable[[], Optional[Any]]] = []


def register_obligation_scope_guard(fn: Callable[[str], None]) -> None:
    """Register a fail-closed scope guard invoked with ``session_key`` on obligation writes."""
    if not callable(fn):
        return
    with _HOOK_LOCK:
        if fn not in _OBLIGATION_SCOPE_GUARDS:
            _OBLIGATION_SCOPE_GUARDS.append(fn)


def unregister_obligation_scope_guard(fn: Callable[[str], None]) -> None:
    """Remove a previously registered obligation scope guard."""
    with _HOOK_LOCK:
        if fn in _OBLIGATION_SCOPE_GUARDS:
            _OBLIGATION_SCOPE_GUARDS.remove(fn)


def register_ledger_scope_resolver(fn: Callable[[], Optional[Any]]) -> None:
    """Register a scope resolver consulted by :func:`_scope`; first non-None value wins."""
    if not callable(fn):
        return
    with _HOOK_LOCK:
        if fn not in _LEDGER_SCOPE_RESOLVERS:
            _LEDGER_SCOPE_RESOLVERS.append(fn)


def unregister_ledger_scope_resolver(fn: Callable[[], Optional[Any]]) -> None:
    """Remove a previously registered ledger scope resolver."""
    with _HOOK_LOCK:
        if fn in _LEDGER_SCOPE_RESOLVERS:
            _LEDGER_SCOPE_RESOLVERS.remove(fn)


def _check_obligation_scope(session_key: str) -> None:
    with _HOOK_LOCK:
        guards = tuple(_OBLIGATION_SCOPE_GUARDS)
    for guard in guards:
        guard(session_key)
# Explicit process-prefix seam retained for callers/tests. Default identity is
# durable per private process home (one home per agent/audience), never per boot.
_MATRIX_SEND_PROCESS_PREFIX = None


# Redelivery policy knobs (deliberately not config — the ledger is gated by
# ``gateway.delivery_ledger`` and these only matter in the rare recovery path).
MAX_ATTEMPTS = 3
STALE_AFTER_SECONDS = 24 * 60 * 60
_RETENTION_SECONDS = 7 * 24 * 60 * 60
_MAX_ROWS = 500

# Visible prefixes for redeliveries that might duplicate an already-received message (crash mid-send /
# post-rejection retry) — honest at-least-once. Runtime recovery uses a distinct marker: no restart
# occurred, but a network rejection's acknowledgement can still have been lost independently.
RECOVERED_MARKER = "♻️ Recovered reply — the gateway restarted during delivery, so this may be a duplicate:\n\n"
RECONNECTED_MARKER = ("♻️ Recovered reply — the messaging platform reconnected after the original "
                      "delivery failed, so this may be a duplicate:\n\n")
# A reply refused by flood control may have gone out as several requests (the adapter chunks long replies,
# and MarkdownV2 escaping alone can push a reply that fits one message into two), and the platform may have
# accepted the first chunk(s) before refusing the rest; the send result does not say which landed. The raw
# length of the stored text says nothing about that, so every flood redelivery carries a marker, and neither
# of the markers above tells the truth here (no restart, no reconnect): the rate limit gets its own.
FLOOD_MARKER = ("♻️ Recovered reply — the messaging platform's rate limit refused the original, so part of "
                "it may already have arrived above:\n\n")

# Errors whose send contract proves the platform never saw the request: retried as soon as the adapter
# is back, no backoff. Every other rejection is retried too (#91653: a 5xx or a transient parse error
# used to strand the reply in ``failed`` until the next restart), but only after a backoff that grows
# with the attempts already spent, so a platform-side outage is not hammered by the redelivery timer.
# A whole-chat death (blocked bot, deleted group, deactivated user) is never retried: the target is gone.
_RUNTIME_RETRYABLE_ERRORS = frozenset({"send_path_degraded", "relay routing metadata unavailable"})
# One tier per in-process retry; the last budgeted attempt is left to the boot sweep (retry_not_before).
_RETRY_BACKOFF_SECONDS = (30.0, 120.0)
assert len(_RETRY_BACKOFF_SECONDS) == MAX_ATTEMPTS - 1

# A final send the platform refused with flood control is the other transient case: a 429 means the
# refused request was never accepted, and the platform said how long to wait. Adapters fail such sends
# closed as ``flood_control:<seconds>`` on purpose (#91969) so that this ledger owns the wait instead of
# the send coroutine sleeping through it. Before this the row simply sat in ``failed`` until the next
# restart's sweep, which then redelivered it hours late under the "gateway restarted during delivery"
# marker.
FLOOD_ERROR_PREFIX = "flood_control:"
FLOOD_RETRY_DEFAULT_SECONDS = 60.0
FLOOD_RETRY_CAP_SECONDS = 15 * 60.0
FLOOD_RETRY_SLACK_SECONDS = 2.0

# The canonical prefix above is what the adapters produce for a flood they decide not to sleep. It is
# not the only shape that reaches this ledger. PTB raises ``RetryAfter``, whose own text reads
# "Flood control exceeded. Retry in 185 seconds", and that text is what lands in ``last_error``
# whenever a send fails on a path that has not been normalized, or was written by an older build
# before it was. Such a row has to be recognised too: unrecognised, it is treated as an ordinary
# failure, so no redelivery timer is armed for it and a boot sweep claims it immediately instead of
# adopting it until its deadline, spending the one attempt inside the penalty that caused it.
# Matching requires the "flood control" wording as well as the delay, so an unrelated error that
# merely suggests retrying is never mistaken for a flood.
_RAW_FLOOD_RE = re.compile(r"flood control exceeded.*?retry in\s+(\d+(?:\.\d+)?)", re.IGNORECASE)


def _raw_flood_wait(text: str) -> Optional[float]:
    """Seconds asked for by a flood error still carrying the platform's own wording, else ``None``."""
    match = _RAW_FLOOD_RE.search(text or "")
    if not match:
        return None
    try:
        return float(match.group(1))
    except (TypeError, ValueError):
        return None


def is_reconnect_only(error: Any) -> bool:
    """True for a row that only an adapter reconnect may retry (no timer, no backoff)."""
    return str(error or "").strip().lower() in _RUNTIME_RETRYABLE_ERRORS


def is_flood_error(error: Any) -> bool:
    """True for a flood refusal: the adapters' fail-closed ``flood_control:<seconds>`` result, or a
    row still carrying the platform's own flood wording (see ``_RAW_FLOOD_RE``)."""
    text = str(error or "").strip().lower()
    return text.startswith(FLOOD_ERROR_PREFIX) or _raw_flood_wait(text) is not None


def flood_wait_seconds(error: Any, default: float = FLOOD_RETRY_DEFAULT_SECONDS) -> float:
    """The wait the platform asked for, read from ``flood_control:<seconds>``; ``default`` when unreadable."""
    text = str(error or "").strip().lower()
    wait = default
    if text.startswith(FLOOD_ERROR_PREFIX):
        try:
            wait = float(text[len(FLOOD_ERROR_PREFIX):].strip())
        except ValueError:
            wait = default
    else:
        # A row still carrying the platform's own flood wording states its delay just as precisely,
        # and the deadline must use it rather than the generic default.
        raw = _raw_flood_wait(text)
        if raw is not None:
            wait = raw
    return wait if wait > 0 else default


def flood_retry_delay(seconds: Any) -> float:
    """How long a redelivery timer sleeps for a wait of ``seconds``: capped so a huge or bogus value cannot
    park the timer for hours (the row's own deadline, not the timer, decides eligibility when it fires),
    plus a little slack so the timer lands after the deadline rather than on it."""
    try:
        wait = float(seconds)
    except (TypeError, ValueError):
        wait = FLOOD_RETRY_DEFAULT_SECONDS
    return min(max(wait, 0.0), FLOOD_RETRY_CAP_SECONDS) + FLOOD_RETRY_SLACK_SECONDS


def _failed_stamp(updated_at: Any) -> float:
    try:
        return float(updated_at or 0.0)
    except (TypeError, ValueError):
        return 0.0


def flood_not_before(updated_at: Any, last_error: Any) -> float:
    """Earliest moment a flood-refused row may be resent: the refusal's timestamp (``mark_failed`` sets
    ``updated_at``) plus the platform's wait. Enforced by the sweeps so neither an early timer nor a
    reconnect sweep spends a redelivery attempt inside the penalty window."""
    return _failed_stamp(updated_at) + flood_wait_seconds(last_error)


def retry_not_before(updated_at: Any, last_error: Any, attempts: Any) -> Optional[float]:
    """Earliest moment a failed row may be resent, or ``None`` for a row the runtime must leave alone:
    a flood refusal keeps the platform's own wait, an allowlisted reconnect error is due at once, a
    whole-chat death is final, and any other rejection backs off by the attempts already spent — but
    never spends the LAST budgeted attempt. An unclassified outage can outlast any timer, and a row
    the timer abandoned would be lost for good; leaving one attempt keeps it recoverable by the boot
    sweep after a restart, which is a real recovery signal."""
    if is_flood_error(last_error):
        return flood_not_before(updated_at, last_error)
    text = str(last_error or "").strip().lower()
    if is_reconnect_only(text):
        return _failed_stamp(updated_at)
    if classify_dead_error(text):
        return None
    spent = int(attempts or 0)
    if spent >= MAX_ATTEMPTS - 1:
        return None
    return _failed_stamp(updated_at) + _RETRY_BACKOFF_SECONDS[spent]


def _scope():
    # Launch home, not get_hermes_home(): a multiplexed gateway records a served profile's replies
    # under that profile's home override, but the boot sweep reads from the launch context, so both
    # must open the one shared store (adapter_profile tells the bots apart). No get_hermes_home()
    # fallback for an unset HERMES_HOME: a default gateway run in the foreground has none.
    with _HOOK_LOCK:
        resolvers = tuple(_LEDGER_SCOPE_RESOLVERS)
    for resolver in resolvers:
        resolved = resolver()
        if resolved is not None:
            return resolved
    from persistence_assembly import profile_scope
    return profile_scope(home=get_process_hermes_home())


def _store():
    """A handle on the ledger's store through the launch home's registered writer; the caller closes it."""
    from contextlib import contextmanager
    from persistence_assembly import open_persistence, profile_scope
    db_file = _db_path()
    scope = profile_scope(home=db_file.parent)
    if db_file.name == "state.db":
        return open_persistence(scope)
    from persistence.sqlite import SQLiteBackend

    @contextmanager
    def _custom_store():
        backend = SQLiteBackend({scope.hermes_home_key: db_file})
        try:
            yield backend.open(scope)
        finally:
            backend.close()

    return _custom_store()


def _db_path():
    return _scope().profile_dir / "state.db"


def _initialize_schema(conn) -> None:
    from sqlite_support import add_column_if_missing
    conn.execute(
        """CREATE TABLE IF NOT EXISTS delivery_obligations (
            obligation_id TEXT PRIMARY KEY,
            session_key TEXT NOT NULL,
            platform TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            thread_id TEXT,
            content TEXT NOT NULL,
            state TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL,
            owner_pid INTEGER,
            owner_started_at INTEGER,
            last_error TEXT,
            adapter_profile TEXT,
            routing_metadata TEXT
        )"""
    )
    cols = {row[1] for row in conn.execute("PRAGMA table_info(delivery_obligations)")}
    if "owner_boot_epoch" not in cols:
        add_column_if_missing(conn, "delivery_obligations", "owner_boot_epoch", "owner_boot_epoch TEXT")
    if "adapter_profile" not in cols:
        add_column_if_missing(conn, "delivery_obligations", "adapter_profile", "adapter_profile TEXT")
    if "matrix_send_plan" not in cols:
        add_column_if_missing(conn, "delivery_obligations", "matrix_send_plan", "matrix_send_plan TEXT")
    if "source_event_id" not in cols:
        add_column_if_missing(conn, "delivery_obligations", "source_event_id", "source_event_id TEXT")
    if "routing_metadata" not in cols:
        add_column_if_missing(conn, "delivery_obligations", "routing_metadata", "routing_metadata TEXT")


def _initialize_matrix_schema(conn) -> None:
    _initialize_schema(conn)


def _connect():
    from hermes_cli.sqlite_util import open_db
    return open_db(_db_path(), db_label="state.db (delivery_ledger)", busy_timeout_ms=10_000,
                   row_factory=None, initialize=_initialize_matrix_schema)


def _transaction():
    from hermes_cli.sqlite_util import transaction
    return transaction(_connect())


def matrix_sender_id(configured: Optional[str] = None) -> str:
    """Persist one sender per agent/audience home, with a provisioning override.

    Different processes sharing an account must have distinct private homes and
    configured IDs. A restarted process keeps its home/ID; no PID or boot nonce.
    """
    if configured is not None and not re.fullmatch(r"[A-Za-z0-9-]{1,128}", configured):
        raise ValueError("Matrix sender_id must be 1-128 letters, digits or hyphens")
    with _DB_LOCK, _transaction() as conn:
        conn.execute('CREATE TABLE IF NOT EXISTS matrix_sender_identity (id INTEGER PRIMARY KEY CHECK(id=1), sender TEXT NOT NULL)')
        conn.execute('INSERT OR IGNORE INTO matrix_sender_identity VALUES (1,?)', (configured or uuid.uuid4().hex,))
        sender = conn.execute('SELECT sender FROM matrix_sender_identity WHERE id=1').fetchone()[0]
        if configured is not None and sender != configured:
            raise ValueError("Matrix sender_id differs from persisted process identity")
        return sender


def matrix_transaction_id(suffix: Optional[str] = None, *, sender_id: Optional[str] = None) -> str:
    """Namespace every Matrix publication, including unledgered controls/media."""
    return f"hermes_{sender_id or _MATRIX_SEND_PROCESS_PREFIX or matrix_sender_id()}_{suffix or uuid.uuid4().hex}"


def matrix_send_plan(obligation_id: str, chat_id: str, chunks: list, *, sender_id: Optional[str] = None) -> list:
    """Freeze exact Matrix wire content and per-chunk transaction IDs before any send.

    Reuse the existing final-delivery authority, not a second transport outbox.
    The obligation ID is already durable; server deduplication is scoped to the
    same Matrix account/access-token session across restarts.
    """
    sender_id = sender_id or _MATRIX_SEND_PROCESS_PREFIX or matrix_sender_id()
    with _DB_LOCK, _transaction() as conn:
        row = conn.execute('SELECT chat_id,matrix_send_plan,source_event_id FROM delivery_obligations WHERE obligation_id=?',
                           (obligation_id,)).fetchone()
        if row is None or row[0] != str(chat_id):
            raise RuntimeError('Matrix send requires its durable delivery obligation')
        if row[1]:
            return json.loads(row[1])
        source_event_id = row[2]
        plan = [{'txn_id': matrix_transaction_id(hashlib.sha256(f'{obligation_id}:{i}'.encode()).hexdigest(), sender_id=sender_id),
                 'content': dict(chunk, **({'org.hermes.source_event_id': source_event_id,
                     'org.hermes.final_chunk': {'index': i + 1, 'total': len(chunks)}}
                     if source_event_id else {}))} for i, chunk in enumerate(chunks)]
        conn.execute('UPDATE delivery_obligations SET matrix_send_plan=? WHERE obligation_id=?',
                     (json.dumps(plan), obligation_id))
        return plan


def _start_time(pid: int) -> Optional[int]:
    try:
        from gateway.status import get_process_start_time  # lazy: tests monkeypatch gateway.status
        return get_process_start_time(pid)
    except Exception:
        return None


def _owner_stamp() -> tuple[int, Optional[int]]:
    pid = os.getpid()
    return pid, _start_time(pid)


def _get_process_epoch() -> Optional[str]:
    from gateway import status as _st
    fn = getattr(_st, "get_process_epoch", None)
    return fn() if callable(fn) else None


def _process_epoch_matches(record: dict[str, Any]) -> bool:
    from gateway import status as _st
    fn = getattr(_st, "process_epoch_matches", None)
    if callable(fn):
        return bool(fn(record))
    current = _get_process_epoch()
    recorded = record.get("boot_epoch") if isinstance(record, dict) else None
    return current == recorded


_EPOCH_UNSET = object()


def _owner_alive(pid: Any, started_at: Any, boot_epoch: Any = _EPOCH_UNSET) -> bool:
    """True when the owner belongs to this instantiation and its process is live."""
    if boot_epoch is not _EPOCH_UNSET and not _process_epoch_matches({"boot_epoch": boot_epoch}):
        return False
    if not pid:
        return False
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    current_start = _start_time(pid)
    if current_start is None:
        # Start time unreadable: alive iff the pid exists. Route through the cross-platform probe — on Windows
        # ``os.kill(pid, 0)`` is NOT a no-op (bpo-14484: it maps to ``GenerateConsoleCtrlEvent(0, pid)`` and could
        # Ctrl+C the gateway's own console group). ``_pid_exists`` keeps EPERM-means-alive (pid owned by another user).
        try:
            from gateway.status import _pid_exists
        except Exception:
            from hermes_cli._subprocess_compat import pid_exists_stdlib as _pid_exists
        try:
            return bool(_pid_exists(pid))
        except Exception:
            return False
    try:
        from gateway.status import start_time_fingerprints_match
        return started_at is None or start_time_fingerprints_match(started_at, current_start)
    except (TypeError, ValueError):
        return True


def compute_obligation_id(session_key: str, message_ref: str, content: str) -> str:
    """Stable id: same turn + same content re-records idempotently, while distinct threads/topics on one
    chat never collide (session_key carries platform/chat/thread; ``message_ref`` = inbound message id)."""
    return hashlib.sha256(f"{session_key}|{message_ref}|{content}".encode("utf-8", "replace")).hexdigest()[:24]


def record_obligation(*, obligation_id: str, session_key: str, platform: str, chat_id: str,
                      thread_id: Optional[str], content: str, adapter_profile: Optional[str] = None,
                      routing_metadata: Optional[dict] = None,
                      source_event_id: Optional[str] = None) -> Optional[tuple]:
    """Record a final response as owed. Return a pre-send snapshot only for a Matrix
    re-record across epochs. Its caller can acknowledge that exact row, never a later claim."""
    from gateway.fault_injection import hit
    _check_obligation_scope(session_key)
    hit("H12")
    now, (pid, started) = time.time(), _owner_stamp()
    epoch = _get_process_epoch()
    rerecord = None
    routing_json = json.dumps(_routing_snapshot(routing_metadata))
    profile_val = str(adapter_profile).strip() if adapter_profile else "default"
    with _DB_LOCK, _transaction() as conn:
        inserted = conn.execute(
            ("INSERT OR IGNORE" if platform == "matrix" else "INSERT OR REPLACE") + """ INTO delivery_obligations
               (obligation_id, session_key, platform, chat_id, thread_id,
                content, state, attempts, created_at, updated_at,
                owner_pid, owner_started_at, owner_boot_epoch, adapter_profile, source_event_id, routing_metadata)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (obligation_id, session_key, platform, str(chat_id), str(thread_id) if thread_id else None,
             content, now, now, pid, started, epoch, profile_val, source_event_id, routing_json))
        if platform == "matrix" and not inserted.rowcount:
            # A disconnected boot may have skipped this obligation. INSERT OR IGNORE
            # retains the original stamp and frozen plan. Observe it under the insert's
            # write lock, before the send, never by looking up the owner after the ACK.
            rerecord = conn.execute(
                """SELECT obligation_id, state, attempts, created_at, updated_at,
                          owner_pid, owner_started_at, owner_boot_epoch
                   FROM delivery_obligations
                   WHERE obligation_id=? AND platform='matrix' AND chat_id=?
                     AND state IN ('pending','attempting','failed') AND owner_pid IS NOT NULL
                     AND COALESCE(adapter_profile, 'default')=? AND owner_boot_epoch IS NOT ?""",
                (obligation_id, str(chat_id), profile_val, epoch)).fetchone()
        _prune_unlocked(conn, now, keep=obligation_id)
    hit("H8")
    return rerecord


def record_crash_left_reply(*, obligation_id: str, session_key: str, platform: str, chat_id: str,
                            thread_id: Optional[str], content: str, since: float,
                            adapter_profile: Optional[str] = None, source_event_id: Optional[str] = None) -> None:
    """Adopt a reply a killed process persisted but never ledgered. Unowned, so this boot's sweep
    claims it, and 'attempting', because a streamed reply may already be on screen: it is
    redelivered once, with the recovered marker. A no-op when the same reply was already ledgered
    since *since* (the turn start), and idempotent across boots that die before their sweep."""
    _check_obligation_scope(session_key)
    now = time.time()
    with _DB_LOCK, _transaction() as conn:
        conn.execute(
            """INSERT OR IGNORE INTO delivery_obligations
               (obligation_id, session_key, platform, chat_id, thread_id,
                content, state, attempts, created_at, updated_at,
                owner_pid, owner_started_at, adapter_profile, source_event_id)
               SELECT ?, ?, ?, ?, ?, ?, 'attempting', 0, ?, ?, NULL, NULL, ?, ?
               WHERE NOT EXISTS (SELECT 1 FROM delivery_obligations
                                 WHERE session_key = ? AND content = ? AND created_at >= ?)""",
            (obligation_id, session_key, platform, str(chat_id), str(thread_id) if thread_id else None,
             content, now, now, str(adapter_profile).strip() if adapter_profile else "default", source_event_id,
             session_key, content, since))


def mark_attempting(obligation_id: str) -> bool:
    return _update_state(obligation_id, "attempting")


def get_delivery_state(obligation_id: str) -> Optional[str]:
    """Inspect an existing obligation without claiming or resending it."""
    with _DB_LOCK, _transaction() as conn:
        row = conn.execute('SELECT state FROM delivery_obligations WHERE obligation_id=?', (obligation_id,)).fetchone()
        return row[0] if row else None


def mark_delivered(obligation_id: str, *, rerecord: Optional[tuple] = None) -> bool:
    if rerecord is not None:
        # Only an ACK for the re-recorded Matrix send can cross epochs. A sweep,
        # abandonment or any other checkpoint since record_obligation invalidates it.
        # Never fall back to finalizing whatever now occupies this id.
        if rerecord[0] != obligation_id:
            return False
        with _DB_LOCK, _transaction() as conn:
            cursor = conn.execute(
                """UPDATE delivery_obligations SET state='delivered', updated_at=?, last_error=NULL
                   WHERE platform='matrix' AND state IN ('pending','attempting','failed')
                     AND obligation_id=? AND state=? AND attempts=? AND created_at=? AND updated_at=?
                     AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""",
                (time.time(), *rerecord))
            return bool(cursor.rowcount)
    return _update_state(obligation_id, "delivered")


def mark_failed(obligation_id: str, error: str = "") -> bool:
    return _update_state(obligation_id, "failed", error=error)


def release_runtime_claim(obligation_id: str, error: str = "") -> bool:
    """Return an unsent runtime claim to ``failed`` without spending an attempt.

    Runtime recovery claims before clearing ``resume_pending`` so two reconnect paths cannot send the
    same row; if the flag cannot be cleared no send was attempted and the claim must not consume the
    redelivery budget. Fail-closed to the exact current process instance and ``attempting`` state."""
    pid, started = _owner_stamp()
    if started is None:
        return False
    with _DB_LOCK, _transaction() as conn:
        cursor = conn.execute(
            """UPDATE delivery_obligations
               SET state='failed', attempts=CASE
                       WHEN attempts > 0 THEN attempts - 1 ELSE 0 END,
                   updated_at=?, last_error=?
               WHERE obligation_id=? AND state='attempting'
                 AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""",
            (time.time(), error[:500] if error else None, obligation_id, pid, started, _get_process_epoch()))
    return bool(cursor.rowcount)


def _update_state(obligation_id: str, state: str, error: str = "") -> bool:
    """Write a send checkpoint, unless the row is no longer this sender's to write.

    Refused, leaving the row untouched (returns False):
    - a terminal row (``delivered``/``abandoned``);
    - a row stamped to another claimant (another instantiation, or another live process).

    Allowed: this process's rows, unowned rows, and rows whose recorded owner is gone.
    The write is a compare-and-swap guarded on the state and owner stamp just read.
    """
    pid = _owner_stamp()[0]
    with _DB_LOCK, _transaction() as conn:
        row = conn.execute(
            """SELECT state, owner_pid, owner_started_at, owner_boot_epoch
               FROM delivery_obligations WHERE obligation_id=?""", (obligation_id,)).fetchone()
        if row is None:
            return False
        held_state, owner_pid, owner_started_at, owner_boot_epoch = row
        if held_state in ("delivered", "abandoned"):
            refused = held_state
        elif owner_pid is None:
            refused = None
        elif not _process_epoch_matches({"boot_epoch": owner_boot_epoch}):
            refused = "another instantiation's"
        elif owner_pid != pid and _owner_alive(owner_pid, owner_started_at, owner_boot_epoch):
            refused = "another live owner's"
        else:
            refused = None
        if refused is None:
            cursor = conn.execute(
                """UPDATE delivery_obligations
                   SET state=?, updated_at=?, last_error=?
                   WHERE obligation_id=? AND state=?
                     AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""",
                (state, time.time(), error[:500] if error else None, obligation_id, held_state,
                 owner_pid, owner_started_at, owner_boot_epoch))
            if cursor.rowcount:
                return True
            refused = "re-claimed"
    if refused != state:  # re-marking a delivered row delivered is not news
        logger.info("delivery ledger: '%s' not recorded for obligation %s, the row is %s",
                    state, obligation_id, refused)
    return False


def _routing_snapshot(metadata: Optional[dict]) -> dict[str, str]:
    """Persist only the routing discriminators, never arbitrary outbound metadata."""
    return {key: value for key in ("scope_id", "user_id", "profile")
            if isinstance(value := (metadata or {}).get(key), str) and value.strip()}


def _decode_routing_snapshot(raw: Optional[str]) -> dict[str, str]:
    try:
        value = json.loads(raw) if raw else None
    except (TypeError, ValueError):
        return {}
    return _routing_snapshot(value) if isinstance(value, dict) else {}


def _claimed_dict(row: ClaimedObligation) -> dict[str, Any]:
    """Claimed-row dict handed back for redelivery. A marked row names its own cause: a flood row gets
    FLOOD_MARKER, a runtime reconnect replay RECONNECTED_MARKER, and a boot-recovered crash keeps the
    runner's restart marker default (no ``marker`` key). ``last_error`` is the row's pre-claim error,
    carried so a runtime claim that is released unsent goes back to ``failed`` with the same error and
    keeps its retry eligibility. An adopted flood row carries ``adopted`` and its ``not_before``."""
    head = {"obligation_id": row.obligation_id, "session_key": row.session_key, "platform": row.platform,
            "chat_id": row.chat_id, "thread_id": row.thread_id, "content": row.content}
    if row.adopted:
        return {**head, "profile": row.profile, "attempts": row.attempts, "adopted": True,
                "not_before": row.not_before}
    return {**head, "needs_marker": row.needs_marker, **({"marker": row.marker} if row.marker else {}),
            "profile": row.profile, **({"runtime_recovery": True} if row.runtime_recovery else {}),
            **({"last_error": row.last_error} if row.last_error else {}), "attempts": row.attempts,
            "routing_metadata": _decode_routing_snapshot(row.routing_metadata)}


def _claimed_row(oid, session_key, platform, chat_id, thread_id, content, attempts, profile, *,
                 needs_marker: bool, runtime: bool = False, flood: bool = False,
                 last_error: Optional[str] = None, source_event_id: Optional[str] = None,
                 routing_metadata: Optional[str] = None) -> dict[str, Any]:
    """Claimed-row dict handed back for redelivery."""
    marker = FLOOD_MARKER if flood else (RECONNECTED_MARKER if runtime else None)
    return {"obligation_id": oid, "session_key": session_key, "platform": platform, "chat_id": chat_id,
            "thread_id": thread_id, "content": content, "needs_marker": needs_marker,
            **({"marker": marker} if needs_marker and marker else {}), "profile": profile,
            **({"runtime_recovery": True} if runtime else {}),
            **({"last_error": last_error} if last_error else {}),
            **({"source_event_id": source_event_id} if source_event_id else {}),
            "attempts": attempts + 1,
            "routing_metadata": _decode_routing_snapshot(routing_metadata)}


def sweep_recoverable(now: Optional[float] = None, *, deliverable_platforms: Optional[set] = None,
                      deliverable_targets: Optional[set] = None) -> list[dict[str, Any]]:
    """Claim undelivered rows whose owner incarnation is gone; return them for redelivery."""
    now, (pid, started) = now if now is not None else time.time(), _owner_stamp()
    epoch = _get_process_epoch()
    claimed: list[dict[str, Any]] = []
    with _DB_LOCK, _transaction() as conn:
        rows = conn.execute(
            """SELECT obligation_id, session_key, platform, chat_id, thread_id,
                      content, state, attempts, created_at,
                      owner_pid, owner_started_at, owner_boot_epoch, adapter_profile, last_error, updated_at,
                      source_event_id, routing_metadata
               FROM delivery_obligations
               WHERE state IN ('pending', 'attempting', 'failed')"""
        ).fetchall()
        for (oid, session_key, platform, chat_id, thread_id, content, state, attempts, created_at,
             owner_pid, owner_started_at, owner_boot_epoch, adapter_profile, last_error, updated_at,
             source_event_id, routing_metadata) in rows:
            if attempts >= MAX_ATTEMPTS or (now - created_at) > STALE_AFTER_SECONDS:
                conn.execute(
                    """UPDATE delivery_obligations
                       SET state='abandoned', updated_at=?
                       WHERE obligation_id=? AND state=? AND attempts=?
                         AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""",
                    (now, oid, state, attempts, owner_pid, owner_started_at, owner_boot_epoch))
                continue
            if _owner_alive(owner_pid, owner_started_at, owner_boot_epoch):
                continue
            if ((deliverable_platforms is not None and platform not in deliverable_platforms)
                    or (deliverable_targets is not None and (platform, adapter_profile) not in deliverable_targets)):
                continue
            flood_row = state == "failed" and is_flood_error(last_error)
            if flood_row and now < flood_not_before(updated_at, last_error):
                cursor = conn.execute(
                    """UPDATE delivery_obligations
                       SET owner_pid=?, owner_started_at=?, owner_boot_epoch=?,
                           adapter_profile=COALESCE(adapter_profile, 'default')
                       WHERE obligation_id=? AND owner_pid IS ? AND owner_started_at IS ?
                         AND owner_boot_epoch IS ? AND state=? AND attempts=?""",
                    (pid, started, epoch, oid, owner_pid, owner_started_at, owner_boot_epoch, state, attempts))
                if cursor.rowcount:
                    claimed.append({
                        "obligation_id": oid, "session_key": session_key, "platform": platform,
                        "chat_id": chat_id, "thread_id": thread_id, "content": content,
                        "profile": adapter_profile or "default", "attempts": attempts,
                        "adopted": True, "not_before": flood_not_before(updated_at, last_error)})
                continue
            cursor = conn.execute(
                """UPDATE delivery_obligations
                   SET owner_pid=?, owner_started_at=?, owner_boot_epoch=?, attempts=attempts+1, updated_at=?,
                       adapter_profile=COALESCE(adapter_profile, 'default'), state='attempting',
                       last_error=CASE WHEN ? THEN NULL ELSE last_error END
                   WHERE obligation_id=? AND owner_pid IS ? AND owner_started_at IS ?
                         AND owner_boot_epoch IS ? AND state=? AND attempts=?""",
                (pid, started, epoch, now, 1 if flood_row else 0, oid, owner_pid,
                 owner_started_at, owner_boot_epoch, state, attempts))
            if cursor.rowcount:
                claimed.append(_claimed_row(oid, session_key, platform, chat_id, thread_id, content, attempts,
                                            adapter_profile or "default",
                                            needs_marker=state != "pending" or attempts > 0, flood=flood_row,
                                            source_event_id=source_event_id, routing_metadata=routing_metadata))
    return claimed


def sweep_failed_for_runtime(platform: str, now: Optional[float] = None, *,
                             profile: Optional[str] = None,
                             relay_reconnected: bool = False) -> list[dict[str, Any]]:
    """Claim this process's failed rows that are due for another send, for one adapter."""
    now, (pid, started) = now if now is not None else time.time(), _owner_stamp()
    if started is None:
        return []
    expected_profile = "default" if not profile or profile == "default" else str(profile)
    claimed: list[dict[str, Any]] = []
    with _DB_LOCK, _transaction() as conn:
        rows = conn.execute(
            """SELECT obligation_id, session_key, platform, chat_id, thread_id,
                      content, attempts, created_at, owner_pid,
                      owner_started_at, owner_boot_epoch, last_error, adapter_profile, updated_at,
                      source_event_id, routing_metadata
               FROM delivery_obligations
               WHERE state='failed' AND platform=?""", (platform,)).fetchall()
        for (oid, session_key, row_platform, chat_id, thread_id, content, attempts, created_at,
             owner_pid, owner_started_at, owner_boot_epoch, last_error, adapter_profile, updated_at,
             source_event_id, routing_metadata) in rows:
            if (adapter_profile != expected_profile or owner_pid != pid or owner_started_at != started
                    or not _process_epoch_matches({"boot_epoch": owner_boot_epoch})):
                continue
            owner_guard = (now, oid, owner_pid, owner_started_at, owner_boot_epoch)
            if attempts >= MAX_ATTEMPTS or (now - created_at) > STALE_AFTER_SECONDS:
                conn.execute(
                    """UPDATE delivery_obligations
                       SET state='abandoned', updated_at=?
                       WHERE obligation_id=? AND state='failed'
                         AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""", owner_guard)
                continue
            if relay_reconnected and last_error == "relay transport not connected":
                due = now
            else:
                due = retry_not_before(updated_at, last_error, attempts)
            if due is None or now < due:
                continue
            cursor = conn.execute(
                """UPDATE delivery_obligations
                   SET state='attempting', attempts=attempts+1, updated_at=?, last_error=NULL
                   WHERE obligation_id=? AND state='failed'
                     AND owner_pid IS ? AND owner_started_at IS ? AND owner_boot_epoch IS ?""", owner_guard)
            if cursor.rowcount:
                claimed.append(_claimed_row(oid, session_key, row_platform, chat_id, thread_id, content,
                                            attempts, adapter_profile, needs_marker=True, runtime=True,
                                            flood=is_flood_error(last_error), last_error=last_error,
                                            source_event_id=source_event_id, routing_metadata=routing_metadata))
    return claimed


def pending_resume_sessions() -> set[str]:
    """Sessions whose turn already has a saved reply that is not delivered yet.

    Auto-resume must leave these alone: resuming would generate a second answer while recovery
    still owes the first. Covers in-flight claims and flood waits as well as failed rows.
    Read-only and non-blocking, for the synchronous resume pass: it never creates the database
    and never waits on a writer. A failure is uncertainty, so callers defer the resume.
    It reads on its own connection and does not take ``_DB_LOCK``: that lock only serializes this
    process's writes, and an unrelated reply being recorded on another thread must not cancel the
    whole resume pass.
    """
    from persistence_assembly import open_persistence_reader, store_exists

    scope = _scope()
    if not store_exists(scope):
        return set()
    with open_persistence_reader(scope.profile_dir, patience_s=0.0) as reader:
        return set(reader.coordination.list_pending_obligation_sessions())


def pending_retries(now: Optional[float] = None) -> list[dict[str, Any]]:
    """This process's failed rows that still await redelivery, one entry per adapter identity with the
    earliest deadline (``not_before``). The runner arms one redelivery timer per entry, so a row adopted
    at boot, skipped because its wait had not passed, or rejected again is never stranded. Rows past the
    attempts cap or stale cutoff are left for the sweeps to abandon."""
    now, (pid, started) = now if now is not None else time.time(), _owner_stamp()
    if started is None:
        return []
    with _DB_LOCK, _transaction() as conn:
        raw_rows = conn.execute(
            "SELECT platform, adapter_profile, updated_at, last_error, attempts, created_at, owner_boot_epoch "
            "FROM delivery_obligations "
            "WHERE state='failed' AND owner_pid IS ? AND owner_started_at IS ?",
            (pid, started),
        ).fetchall()
    earliest: dict[tuple, float] = {}
    for platform, adapter_profile, updated_at, last_error, attempts, created_at, owner_boot_epoch in raw_rows:
        if not _process_epoch_matches({"boot_epoch": owner_boot_epoch}):
            continue
        # Reconnect-only rows (a claim released because the adapter was gone) are re-claimed by the
        # reconnect sweep; a timer would claim and release them every tick until the adapter is back.
        if is_reconnect_only(last_error):
            continue
        due = retry_not_before(updated_at, last_error, attempts)
        if due is None or attempts >= MAX_ATTEMPTS or (now - created_at) > STALE_AFTER_SECONDS:
            continue
        key = (platform, adapter_profile or "default")
        if key not in earliest or due < earliest[key]:
            earliest[key] = due
    return [{"platform": platform, "profile": profile, "not_before": due}
            for (platform, profile), due in sorted(earliest.items())]


def _prune_unlocked(conn, now: float, *, keep: Optional[str] = None) -> None:
    """Retention DELETEs on the caller's open connection — must run inside the caller's transaction.

    Only terminal rows ('delivered', 'abandoned') are ever deleted: by age past ``_RETENTION_SECONDS``,
    then oldest-first (delivered before abandoned) while the table holds more than ``_MAX_ROWS``. An
    owed row (pending, attempting, failed) is never deleted for size: when owed rows alone exceed
    ``_MAX_ROWS`` the cap is soft and the pressure is logged (counts and age only).
    """
    conn.execute(
        """DELETE FROM delivery_obligations
           WHERE state IN ('delivered', 'abandoned') AND updated_at < ?""", (now - _RETENTION_SECONDS,))
    total = conn.execute("SELECT COUNT(*) FROM delivery_obligations").fetchone()[0]
    if total <= _MAX_ROWS:
        return
    cursor = conn.execute(
        """DELETE FROM delivery_obligations
           WHERE state IN ('delivered', 'abandoned') AND obligation_id IN (
             SELECT obligation_id FROM delivery_obligations
             WHERE state IN ('delivered', 'abandoned') AND obligation_id IS NOT ?
             ORDER BY CASE state WHEN 'delivered' THEN 0 ELSE 1 END, updated_at ASC, obligation_id ASC
             LIMIT ?)""", (keep, total - _MAX_ROWS))
    if total - max(cursor.rowcount, 0) > _MAX_ROWS:
        _signal_owed_pressure(conn, now)


_PRESSURE_LOG_INTERVAL_SECONDS = 300.0
_last_pressure_log: Optional[float] = None


def _signal_owed_pressure(conn, now: float) -> None:
    """Warn that owed rows keep the ledger over ``_MAX_ROWS``. Counts and age only."""
    global _last_pressure_log
    if _last_pressure_log is not None and 0.0 <= now - _last_pressure_log < _PRESSURE_LOG_INTERVAL_SECONDS:
        return
    total, owed, oldest = conn.execute(
        """SELECT COUNT(*),
                  SUM(CASE WHEN state IN ('delivered', 'abandoned') THEN 0 ELSE 1 END),
                  MIN(CASE WHEN state IN ('delivered', 'abandoned') THEN NULL ELSE created_at END)
           FROM delivery_obligations""").fetchone()
    _last_pressure_log = now
    logger.warning(
        "Delivery ledger over its %d-row soft cap: %d rows, %d still owed (oldest %.0fs); "
        "owed replies are never size-pruned",
        _MAX_ROWS, total, owed or 0, max(now - oldest, 0.0) if oldest is not None else 0.0)


def ledger_enabled(config: Optional[dict[str, Any]] = None) -> bool:
    """Read the ``gateway.delivery_ledger`` config gate (default on)."""
    try:
        if config is None:
            from hermes_cli.config import load_config
            config = load_config()
        value = (config.get("gateway") or {}).get("delivery_ledger", True)
        return value.strip().lower() not in {"false", "0", "no", "off"} if isinstance(value, str) else bool(value)
    except Exception:
        return True
