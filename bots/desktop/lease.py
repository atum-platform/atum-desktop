"""Who may drive a profile's Bot Desktop screen: the agent (default) or exactly one human viewer.

The lease is the single truth shared by the RFB bridge (drops human input from non-holders), the
``computer_use`` tool (refuses to act while a human holds control — the person may be typing a
credential, so even screenshots are refused; fail closed rather than trusting the agent to pause
itself) and the Desktop UI (Watch / Take over / Hand back).

Scope: the lease is a TOOL-LEVEL fence, not a property of the X server. ``computer_use`` and the browser
tools consult it; a process the agent starts by hand against the published ``DISPLAY``/``XAUTHORITY``
(the ``terminal`` tool, a script) is inside the documented same-user boundary and is not stopped by it
(bot-screen.md, "Threat model"; #110040).

Authority lives ON DISK, ``<HERMES_HOME>/bot-desktop/lease.json`` under an fcntl lock, because the
processes that must agree do not share memory: ``hermes serve`` (viewer bridge), the messaging
gateway, a CLI turn and isolated workers all drive the same display. Every read goes to the file;
the in-process Condition only wakes local waiters early. ``epoch`` increments on every transition so
an action admitted under one lease can tell that control changed underneath it.
"""

from __future__ import annotations

import json
import logging
import math
import os
import threading
import time
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Callable, Dict, List, Optional

from hermes_constants import (
    get_hermes_home, hermes_home_key, reset_hermes_home_override, secure_parent_dir,
    set_hermes_home_override,
)

try:
    import fcntl
except ImportError:  # Windows/macOS without fcntl: computer_use imports this module on every call, and no
    fcntl = None     # multi-process Bot Desktop exists there, so the cross-process lock degrades to a no-op.

logger = logging.getLogger(__name__)

AGENT = "agent"
HUMAN = "human"
_HUMAN_IDLE_S = 15 * 60
_ACTIVITY_WRITE_INTERVAL_S = 5


class HumanHasControl(RuntimeError):
    """Raised by screen-driving tools while a human holds the lease."""


class AgentTurnActive(RuntimeError):
    """Raised when a single-seat takeover cannot proceed while an agent turn is still stopping."""


_SINGLE_SEAT_PREDICATES: list[Callable[[], bool]] = []
_TAKEOVER_PREPARE_HOOK: Optional[Callable[[Path, Callable[[list[tuple[int, float]]], None]], None]] = None
_TAKEOVER_RESUME_HOOK: Optional[Callable[[list[tuple[int, float]]], None]] = None


def register_single_seat_predicate(predicate: Callable[[], bool]) -> None:
    """Register a zero-argument predicate enabling single-seat managed Bot Desktop lifecycle."""
    if callable(predicate) and predicate not in _SINGLE_SEAT_PREDICATES:
        _SINGLE_SEAT_PREDICATES.append(predicate)


def unregister_single_seat_predicate(predicate: Callable[[], bool]) -> None:
    """Remove a previously registered single-seat mode predicate."""
    if predicate in _SINGLE_SEAT_PREDICATES:
        _SINGLE_SEAT_PREDICATES.remove(predicate)


def register_takeover_hooks(
    *,
    prepare: Optional[Callable[[Path, Callable[[list[tuple[int, float]]], None]], None]] = None,
    resume: Optional[Callable[[list[tuple[int, float]]], None]] = None,
) -> None:
    """Record each batch paused on acquire. Resume must tolerate retries after interrupted handoffs."""
    global _TAKEOVER_PREPARE_HOOK, _TAKEOVER_RESUME_HOOK
    _TAKEOVER_PREPARE_HOOK = prepare
    _TAKEOVER_RESUME_HOOK = resume


def is_single_seat_mode() -> bool:
    """True when single-seat Bot Desktop mode is enabled via ``HERMES_BOT_DESKTOP_SINGLE_SEAT=1`` or a predicate."""
    if os.environ.get("HERMES_BOT_DESKTOP_SINGLE_SEAT") == "1":
        return True
    return any(pred() for pred in tuple(_SINGLE_SEAT_PREDICATES))


@dataclass
class Lease:
    holder: str = AGENT
    viewer_id: Optional[str] = None
    since: float = field(default_factory=time.time)
    reason: str = ""
    epoch: int = 0
    last_input: float = 0
    paused_processes: list[tuple[int, float]] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return asdict(self)


def public_view(lease: Lease) -> dict[str, object]:
    """The lease as anything outside the gateway may see it (RPC results, the ``display.lease`` broadcast,
    the CLI): the holder's viewer id is a capability — whoever presents it co-drives or releases the lease —
    so it is replaced by a short hash the holder can match against its own id to know it is in control."""
    import hashlib
    d = lease.as_dict()
    d.pop("last_input", None)
    d.pop("paused_processes", None)
    d["viewer_id"] = None
    d["viewer_hash"] = hashlib.sha256(lease.viewer_id.encode()).hexdigest()[:12] if lease.viewer_id else None
    return d


_lock = threading.Condition()
_listeners: list[Callable[[str, Lease], None]] = []


def _path(profile_key: Optional[str]) -> Path:
    """``profile_key`` is the HERMES_HOME path of the profile whose lease is meant (the RFB bridge
    serves several profiles from one process); ``None`` means the current profile."""
    home = Path(profile_key) if profile_key else get_hermes_home()
    return home / "bot-desktop" / "lease.json"


def _read(path: Path) -> Lease:
    """No file = fresh profile, agent holds. A file that exists but cannot be parsed is a torn write
    or tampering: fail CLOSED (human holds) — an unreadable lease must never let the agent act on a
    screen a human may be using; the next successful write repairs it."""
    try:
        raw = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return Lease()
    except (OSError, UnicodeError):
        return Lease(holder=HUMAN, viewer_id="unreadable-lease", reason="lease file unreadable")
    try:
        data = json.loads(raw)
    except ValueError:
        data = None

    def _valid_timestamp(value) -> bool:
        return (type(value) is int and value >= 0) or (type(value) is float and math.isfinite(value) and value >= 0)

    if (not isinstance(data, dict) or data.get("holder") not in (AGENT, HUMAN)
            or type(data.get("epoch", 0)) is not int or data.get("epoch", 0) < 0
            or not _valid_timestamp(data.get("since", 0)) or not _valid_timestamp(data.get("last_input", 0))
            or not isinstance(data.get("paused_processes", []), list)
            or any(not isinstance(pair, (list, tuple)) or len(pair) != 2 or type(pair[0]) is not int
                   or pair[0] <= 0 or not _valid_timestamp(pair[1]) for pair in data.get("paused_processes", []))
            or (data.get("viewer_id") is not None and not isinstance(data["viewer_id"], str))):
        return Lease(holder=HUMAN, viewer_id="unreadable-lease", reason="lease file corrupt")
    try:
        data["paused_processes"] = [tuple(pair) for pair in data.get("paused_processes", [])]
        return Lease(**{k: v for k, v in data.items() if k in Lease.__dataclass_fields__})
    except TypeError:
        return Lease(holder=HUMAN, viewer_id="unreadable-lease", reason="lease file corrupt")


def _private_dir(path: Path) -> None:
    """``bot-desktop/`` owner-only even when the lease is the first thing written there (a takeover can be
    recorded before start() ever ran, and the umask would otherwise leave it 0755)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    secure_parent_dir(path)


def _open_private(path: str | bytes | os.PathLike, flags: int) -> int:
    """``open(..., opener=_open_private)``: the file is created 0600 regardless of the umask."""
    return os.open(path, flags, 0o600)


def _write(path: Path, lease: Lease) -> None:
    _private_dir(path)
    tmp = path.with_suffix(".json.tmp")
    with open(tmp, "w", encoding="utf-8", opener=_open_private) as fh:
        fh.write(json.dumps(lease.as_dict()))
    os.replace(tmp, path)


class _locked:
    """Cross-process critical section over the lease file (fcntl on a sibling lock file)."""

    def __init__(self, path: Path):
        self._lockfile = path.with_suffix(".lock")
        self._fh = None

    def __enter__(self):
        if fcntl is None:
            return self
        _private_dir(self._lockfile)
        self._fh = open(self._lockfile, "a+", encoding="utf-8", opener=_open_private)
        fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        if self._fh is None:
            return
        fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
        self._fh.close()


def get(profile_key: Optional[str] = None) -> Lease:
    return _read(_path(profile_key))


def on_change(listener: Callable[[str, Lease], None]) -> Callable[[], None]:
    """Subscribe to lease transitions made IN THIS PROCESS (the gateway broadcasts them to Desktop
    clients). Transitions made by another process are observed by reading, not by callback."""
    with _lock:
        _listeners.append(listener)

    def _off() -> None:
        with _lock:
            if listener in _listeners:
                _listeners.remove(listener)
    return _off


def _notify(key: str, lease: Lease) -> None:
    # Snapshot under the lock: a viewer disconnecting on another thread runs unsubscribe()
    # concurrently with this loop; removing an entry from the live list mid-iteration skips
    # the next listener, and a still-connected viewer misses the lease transition.
    with _lock:
        listeners = list(_listeners)
    for cb in listeners:
        try:
            cb(key, lease)
        except Exception:  # a broken subscriber must not wedge the handoff
            pass


def _resume_paused(path: Path, lease: Lease) -> None:
    # Called under the lease lock after hand-back. Keep the identities on disk
    # until resume succeeds, including when another process has no hook installed.
    resume = _TAKEOVER_RESUME_HOOK
    if lease.holder == AGENT and lease.paused_processes and resume is not None:
        resume(list(lease.paused_processes))
        lease.paused_processes = []
        _write(path, lease)


def _transition(profile_key: Optional[str], mutate: Callable[[Lease], bool]) -> Lease:
    key, path = hermes_home_key(profile_key) if profile_key else hermes_home_key(), _path(profile_key)
    with _locked(path):
        lease = _read(path)
        if not mutate(lease):
            return lease
        if lease.holder == AGENT:
            lease.last_input = 0
        lease.epoch += 1
        _write(path, lease)
        _resume_paused(path, lease)
    with _lock:
        _lock.notify_all()
    _notify(key, lease)
    return lease


def _prepare_single_seat_takeover(path: Path, previous: Lease) -> list[tuple[int, float]]:
    if _TAKEOVER_PREPARE_HOOK is None:
        return list(previous.paused_processes)
    pending = replace(previous, holder=HUMAN, viewer_id=None, epoch=previous.epoch + 1,
                      since=time.time(), last_input=0)
    _write(path, pending)

    def remember_paused(identities):
        pending.paused_processes = list(dict.fromkeys([*pending.paused_processes, *map(tuple, identities)]))
        _write(path, pending)

    scope = set_hermes_home_override(path.parent.parent)
    try:
        _TAKEOVER_PREPARE_HOOK(path.parent.parent, remember_paused)
        return pending.paused_processes
    except Exception:
        restored = replace(previous, epoch=pending.epoch, paused_processes=pending.paused_processes)
        _write(path, restored)
        _resume_paused(path, restored)
        raise
    finally:
        reset_hermes_home_override(scope)


def acquire(viewer_id: str, *, profile_key: Optional[str] = None, reason: str = "") -> Lease:
    """Human ``viewer_id`` takes control. Last writer wins: a second viewer evicts the first, and the
    RFB bridge closes the evicted socket so its UI drops to view-only."""
    path = _path(profile_key)

    def _m(lease: Lease) -> bool:
        if lease.holder == HUMAN and lease.viewer_id == viewer_id:
            return False  # already theirs: no epoch bump, `since` and the reason on screen stay put
        if is_single_seat_mode():
            lease.paused_processes = _prepare_single_seat_takeover(path, lease)
        # The agent's ask ("please log in to X") stays as the takeover reason: the human needs it
        # on screen WHILE they act, not only before they clicked Take over.
        lease.holder, lease.viewer_id, lease.since = HUMAN, viewer_id, time.time()
        lease.reason = reason or ""
        lease.last_input = 0
        return True
    return _transition(profile_key, _m)


def release(viewer_id: Optional[str] = None, *, profile_key: Optional[str] = None,
            unless_human: bool = False, epoch: Optional[int] = None) -> Lease:
    """Return control to the agent. With ``viewer_id`` only that holder may release (a stale viewer
    closing its window must not yank control from the one who took over after it). ``unless_human``
    makes a bare release a no-op while any human holds: the decision is taken under the file lock,
    so a takeover racing a check-then-release cannot be silently revoked. ``epoch`` releases only the
    lease generation the caller judged: any transition since (a takeover, a hand-back and re-take by the
    same viewer) keeps the lease. Callers read the returned lease's holder to learn whether anything
    happened."""
    def _m(lease: Lease) -> bool:
        if epoch is not None and lease.epoch != epoch:
            logger.info("bot-desktop lease: release of epoch %d ignored, the lease changed since", epoch)
            return False
        if unless_human and lease.holder == HUMAN:
            logger.info("bot-desktop lease: bare release ignored, a human holds")
            return False
        if viewer_id is not None and lease.holder == HUMAN and lease.viewer_id != viewer_id:
            # Ignored, not an error: the returned lease still shows the real holder. Logged so a
            # caller that never inspects the return value leaves a trace.
            logger.info("bot-desktop lease: release by %r ignored, another viewer holds", viewer_id)
            return False
        if lease.holder == AGENT:
            # Already the agent's. Bumping the epoch here would make a legitimately admitted in-flight
            # agent action (a double-clicked Hand back, a stray CLI stop) look overtaken and get voided.
            _resume_paused(_path(profile_key), lease)
            return False
        lease.holder, lease.viewer_id, lease.since, lease.reason = AGENT, None, time.time(), ""
        return True
    return _transition(profile_key, _m)


def record_viewer_activity(viewer_id: str, *, profile_key: str, epoch: int) -> None:
    """Refresh only the current holder's activity timestamp without changing the control revision."""
    path = _path(profile_key)
    with _locked(path):
        lease = _read(path)
        now = time.time()
        if (lease.holder == HUMAN and lease.viewer_id == viewer_id and lease.epoch == epoch
                and now - (lease.last_input or lease.since) >= _ACTIVITY_WRITE_INTERVAL_S):
            lease.last_input = now
            _write(path, lease)


def _screen_is_running(profile_key: Optional[str] = None) -> bool:
    from bots.desktop import runtime as _bd_runtime
    scope = set_hermes_home_override(profile_key) if profile_key else None
    try:
        if _bd_runtime._launcher_pid() is not None or _bd_runtime.is_running() or _bd_runtime.sandbox_screen_running():
            return True
        recorded = _bd_runtime._read(_bd_runtime.state_dir() / "display")
        return bool(recorded and recorded.isdigit() and _bd_runtime._x_socket_bound(int(recorded)))
    finally:
        if scope is not None:
            reset_hermes_home_override(scope)


def release_if_screen_stopped(profile_key: Optional[str] = None, *, start_locked: bool = False) -> Lease:
    """Auto-release a persisted single-seat human lease when Xvnc is stopped (e.g. container restart)."""
    if not is_single_seat_mode():
        return get(profile_key)
    current = get(profile_key)
    if current.holder != HUMAN or not current.viewer_id or current.viewer_id == "unreadable-lease":
        return current

    def _release_stopped(lease: Lease) -> bool:
        if lease.holder != HUMAN or lease.viewer_id != current.viewer_id or lease.epoch != current.epoch:
            return False
        if _screen_is_running(profile_key):
            return False
        logger.info("bot-desktop lease: releasing stale human lease on stopped screen (epoch %s -> %s)",
                    lease.epoch, lease.epoch + 1)
        lease.holder, lease.viewer_id, lease.since, lease.reason = AGENT, None, time.time(), ""
        return True

    if start_locked:
        return _transition(profile_key, _release_stopped)
    from bots.desktop import runtime
    with runtime._flocked(_path(profile_key).parent / "start.lock", blocking=False) as lock:
        return get(profile_key) if lock is None else _transition(profile_key, _release_stopped)


def release_if_idle(profile_key: str) -> None:
    """Reclaim an idle single-seat human lease without authoring a continuation message."""
    if not is_single_seat_mode() or get(profile_key).holder != HUMAN:
        return

    def _expire(lease: Lease) -> bool:
        if (lease.holder != HUMAN or lease.viewer_id == "unreadable-lease"
                or time.time() - (lease.last_input or lease.since) < _HUMAN_IDLE_S):
            return False
        lease.holder, lease.viewer_id, lease.since, lease.reason = AGENT, None, time.time(), ""
        return True

    _transition(profile_key, _expire)


def human_holds(profile_key: Optional[str] = None) -> bool:
    return get(profile_key).holder == HUMAN


def viewer_may_send_input(viewer_id: str, *, profile_key: Optional[str] = None) -> bool:
    lease = get(profile_key)
    return lease.holder == HUMAN and lease.viewer_id == viewer_id


def assert_agent_may_act(profile_key: Optional[str] = None) -> Lease:
    """The lease as of now, or ``HumanHasControl``. Callers keep the returned ``epoch`` and compare it
    with ``get().epoch`` after an admitted action: a change means a human took over mid-flight."""
    lease = get(profile_key)
    if lease.holder == HUMAN:
        raise HumanHasControl(
            "A human has taken over this desktop (they may be entering a credential). Screen actions and "
            "captures are refused until they hand control back. Tell the user what you need in your reply.")
    return lease
