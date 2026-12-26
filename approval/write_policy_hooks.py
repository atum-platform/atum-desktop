"""Neutral extension hooks for durable write policies, staging provenance, and session splits.

Stock Hermes leaves no write policy registered, so every helper is a fast no-op
that preserves upstream behavior byte-for-byte. External plugins may register a
policy to enforce fail-closed write restrictions, lock-bounded commit deadlines,
and staged-proposal provenance across memory, skill, and approval writers.
"""

from __future__ import annotations

from contextlib import nullcontext
import logging
import threading
from typing import Any, Callable, ContextManager, Optional

logger = logging.getLogger(__name__)

DEFAULT_WRITE_REFUSAL_MESSAGE = "Writes are temporarily paused in this scope."
DEFAULT_STAGING_REFUSAL_MESSAGE = "Staging pending writes is not permitted in this scope."
DEFAULT_REPLAY_REFUSAL_MESSAGE = "Staged write cannot be replayed without valid origin provenance."


class WriteStagingRefused(PermissionError):
    """Raised when a registered write policy forbids staging a pending write proposal."""


class WriteEffectHandle:
    """Protocol for an open write effect returned by a registered write policy."""

    def check_deadline(self) -> bool:
        return True

    def close(self, outcome: str) -> None:
        return None


_LOCK = threading.RLock()
_WRITE_POLICY: Any = None
_SESSION_SPLIT_OBSERVERS: list[Callable[[str, str, Any], None]] = []


def register_write_policy(policy: Any) -> None:
    """Register the active write policy (or ``None`` to clear).

    Supported optional attributes/methods on *policy*:
    - ``is_restricted() -> bool | tuple[bool, str]``
    - ``open_write_effect(kind: str) -> tuple[Any | None, str | None]``
    - ``resolve_staging_provenance(subsystem: str) -> dict[str, Any] | None``
      (raise ``WriteStagingRefused`` to refuse staging)
    - ``extract_staged_provenance(record: dict[str, Any] | None) -> tuple[Any, str | None]``
    - ``replay_provenance_context(provenance: Any) -> ContextManager[Any]``
    - ``deadline_refusal_message() -> str``
    - ``staging_refusal_message() -> str``
    """
    global _WRITE_POLICY
    with _LOCK:
        _WRITE_POLICY = policy


def unregister_write_policy(policy: Any = None) -> None:
    """Unregister *policy* (or clear unconditionally if *policy* is ``None``)."""
    global _WRITE_POLICY
    with _LOCK:
        if policy is None or _WRITE_POLICY is policy:
            _WRITE_POLICY = None


def get_write_policy() -> Any:
    """Return the currently registered write policy, or ``None``."""
    with _LOCK:
        return _WRITE_POLICY


def write_restriction_refusal() -> Optional[str]:
    """Return a refusal message when the active write policy restricts writes, else ``None``.

    Fail-closed when a policy is registered: an exception inside ``is_restricted()``
    refuses the write rather than silently bypassing the restriction.
    """
    policy = get_write_policy()
    if policy is None:
        return None
    check = getattr(policy, "is_restricted", None)
    if not callable(check):
        return None
    try:
        verdict = check()
    except Exception:
        logger.warning("write_policy.is_restricted raised; failing closed", exc_info=True)
        return deadline_refusal_message()
    if isinstance(verdict, tuple):
        restricted, message = verdict[0], verdict[1]
        return str(message or deadline_refusal_message()) if restricted else None
    if verdict:
        return deadline_refusal_message()
    return None


def deadline_refusal_message() -> str:
    """Return the policy's refusal message for a paused/expired write deadline."""
    policy = get_write_policy()
    if policy is not None:
        getter = getattr(policy, "deadline_refusal_message", None)
        if callable(getter):
            try:
                msg = getter()
                if isinstance(msg, str) and msg:
                    return msg
            except Exception:
                logger.debug("write_policy.deadline_refusal_message failed", exc_info=True)
    return DEFAULT_WRITE_REFUSAL_MESSAGE


def staging_refusal_message() -> str:
    """Return the policy's refusal message for a refused staging attempt."""
    policy = get_write_policy()
    if policy is not None:
        getter = getattr(policy, "staging_refusal_message", None)
        if callable(getter):
            try:
                msg = getter()
                if isinstance(msg, str) and msg:
                    return msg
            except Exception:
                logger.debug("write_policy.staging_refusal_message failed", exc_info=True)
    return DEFAULT_STAGING_REFUSAL_MESSAGE


def open_write_effect(kind: str) -> tuple[Any, Optional[str]]:
    """Open a lock-bounded write effect for *kind* (``"memory"`` or ``"skill"``).

    Returns ``(effect, refusal)``. When no policy is registered, returns ``(None, None)``.
    Fail-closed when a policy is registered and ``open_write_effect`` raises.
    """
    policy = get_write_policy()
    if policy is None:
        return None, None
    if (restriction := write_restriction_refusal()) is not None:
        return None, restriction
    opener = getattr(policy, "open_write_effect", None)
    if not callable(opener):
        return None, None
    try:
        effect, refusal = opener(kind)
        if refusal is not None:
            if effect is not None:
                effect.close("refused")
            return None, refusal or deadline_refusal_message()
        return effect, refusal
    except Exception:
        logger.warning("write_policy.open_write_effect(%s) raised; failing closed", kind, exc_info=True)
        return None, deadline_refusal_message()


def write_deadline_allows(effect: Any) -> bool:
    """A failed deadline check is a refusal, including while an approval is staged."""
    if effect is None:
        return True
    try:
        return bool(effect.check_deadline())
    except Exception:
        logger.warning("Write effect deadline check failed")
        return False


def resolve_staging_provenance(subsystem: str) -> Optional[dict[str, Any]]:
    """Resolve provenance metadata to stamp on a newly staged write proposal.

    Fail-closed: raises :class:`WriteStagingRefused` if the registered policy forbids staging
    or raises unexpectedly. Returns ``None`` when no policy is registered.
    """
    policy = get_write_policy()
    if policy is None:
        return None
    resolver = getattr(policy, "resolve_staging_provenance", None)
    if not callable(resolver):
        return None
    try:
        return resolver(subsystem)
    except WriteStagingRefused:
        raise
    except Exception as exc:
        logger.warning("write_policy.resolve_staging_provenance raised; failing closed", exc_info=True)
        raise WriteStagingRefused(staging_refusal_message()) from exc


def extract_staged_provenance(record: Optional[dict[str, Any]]) -> tuple[Any, Optional[str]]:
    """Extract and validate stamped provenance from a staged write record before replay.

    Returns ``(provenance_obj, error_message)``. Stock default returns ``(None, None)``.
    Fail-closed when a policy is registered and raises unexpectedly.
    """
    policy = get_write_policy()
    if policy is None:
        return None, None
    extractor = getattr(policy, "extract_staged_provenance", None)
    if not callable(extractor):
        return None, None
    try:
        return extractor(record)
    except Exception:
        logger.warning("write_policy.extract_staged_provenance raised; failing closed", exc_info=True)
        return None, DEFAULT_REPLAY_REFUSAL_MESSAGE


def replay_provenance_context(provenance: Any) -> ContextManager[Any]:
    """Return a context manager binding *provenance* during staged-write replay."""
    policy = get_write_policy()
    if policy is None:
        return nullcontext()
    ctx_fn = getattr(policy, "replay_provenance_context", None)
    if not callable(ctx_fn):
        return nullcontext()
    return ctx_fn(provenance)


def register_session_split_observer(observer: Callable[[str, str, Any], None]) -> None:
    """Register an observer ``(parent_session_id, child_session_id, source) -> None``
    notified before a split/branched/compressed child session becomes active."""
    with _LOCK:
        if callable(observer) and observer not in _SESSION_SPLIT_OBSERVERS:
            _SESSION_SPLIT_OBSERVERS.append(observer)


def unregister_session_split_observer(observer: Callable[[str, str, Any], None]) -> None:
    """Remove a previously registered session-split observer."""
    with _LOCK:
        if observer in _SESSION_SPLIT_OBSERVERS:
            _SESSION_SPLIT_OBSERVERS.remove(observer)


def notify_session_split(parent_session_id: str, child_session_id: str, source: Any = None) -> None:
    """Notify registered observers that *child_session_id* split from *parent_session_id*.

    Error-isolated per observer so one failing observer cannot abort session adoption.
    """
    with _LOCK:
        observers = tuple(_SESSION_SPLIT_OBSERVERS)
    for observer in observers:
        try:
            observer(parent_session_id, child_session_id, source)
        except Exception:
            logger.debug("session_split observer failed", exc_info=True)
