"""``post_gateway_admission``: let a plugin consume an admitted inbound message (#129958).

``GatewayInboundMixin._handle_message`` fires it once per non-internal message that survived
authorization, bot admission, pause/drain, pending-reply intercepts, the running-session lane and
idle slash-command dispatch, inside the claimed session slot. It runs under the message's ROUTED
profile scope: the receiving bot's handler binds the transport home (auth reads its ``.env``), which
differs from the runtime home when that bot serves a chat for another profile.

Fail-open: a callback that raises, times out or returns anything other than
``{"action": "handled"}`` is logged/ignored and the message proceeds to the agent, so one buggy
plugin can never blackhole a profile's traffic. The payload is a plain snapshot, never live
runner/session-store handles.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import threading
from typing import Any, Optional, Tuple

logger = logging.getLogger(__name__)

POST_ADMISSION_HOOK = "post_gateway_admission"
POST_GATEWAY_TURN_HOOK = "post_gateway_turn"

_STRICT_POLICY_LOCK = threading.RLock()
_STRICT_ADMISSION_POLICY: Any = None


def register_strict_admission_policy(policy: Any) -> None:
    """Register an optional fail-closed post-admission policy (or ``None`` to clear).

    Supported optional methods on *policy*:
    - ``is_active() -> bool``
    - ``preflight(runner, event, source) -> tuple[bool, str | None] | None``:
      returning a tuple short-circuits ``run_post_admission_hook`` before hook dispatch.
    - ``prepare_hook_kwargs(event) -> dict[str, Any]``: extra kwargs passed to ``post_gateway_admission``.
    - ``evaluate_results(event, results) -> tuple[bool, str | None]``: fail-closed decision evaluation.
    - ``turn_end_kwargs(event) -> dict[str, Any] | None``: return ``None`` to skip ``post_gateway_turn``,
      or a dict of extra kwargs to pass when firing ``post_gateway_turn``.
    """
    global _STRICT_ADMISSION_POLICY
    with _STRICT_POLICY_LOCK:
        _STRICT_ADMISSION_POLICY = policy


def unregister_strict_admission_policy(policy: Any = None) -> None:
    global _STRICT_ADMISSION_POLICY
    with _STRICT_POLICY_LOCK:
        if policy is None or _STRICT_ADMISSION_POLICY is policy:
            _STRICT_ADMISSION_POLICY = None


def _active_strict_policy() -> Any:
    with _STRICT_POLICY_LOCK:
        policy = _STRICT_ADMISSION_POLICY
    if policy is None:
        return None
    is_active = getattr(policy, "is_active", None)
    if callable(is_active) and not is_active():
        return None
    return policy


def _routed_scope(runner: Any, source: Any):
    if not getattr(getattr(runner, "config", None), "multiplex_profiles", False):
        return contextlib.nullcontext()
    from gateway.run import _async_profile_runtime_scope
    return _async_profile_runtime_scope(runner._resolve_profile_home_for_source(source))


async def run_post_admission_hook(
    runner: Any, event: Any, source: Any, session_key: str
) -> tuple[bool, Optional[str]]:
    """Return ``(handled, reply)``; ``handled=False`` means run the ordinary agent turn."""
    policy = _active_strict_policy()
    strict = policy is not None
    extra: dict[str, Any] = {}
    if strict:
        preflight = getattr(policy, "preflight", None)
        if callable(preflight):
            verdict = preflight(runner, event, source)
            if verdict is not None:
                return verdict
    try:
        async with _routed_scope(runner, source):
            from hermes_cli.lifecycle import ainvoke_hook, has_hook
            if not has_hook(POST_ADMISSION_HOOK):
                return strict, None
            if strict:
                prep = getattr(policy, "prepare_hook_kwargs", None)
                if callable(prep):
                    extra = dict(prep(event) or {})
            results = await ainvoke_hook(
                POST_ADMISSION_HOOK, session_key=session_key,
                platform=source.platform.value if source.platform else "",
                source=source.to_dict(), message_id=event.message_id, text=event.text or "",
                **extra,
            )
    except asyncio.CancelledError:
        raise
    except Exception:
        if strict:
            return True, None
        logger.warning("%s failed; continuing with the agent turn", POST_ADMISSION_HOOK, exc_info=True)
        return False, None
    if strict:
        evaluate = getattr(policy, "evaluate_results", None)
        if callable(evaluate):
            return evaluate(event, results)
        return True, None
    for result in results:
        if isinstance(result, dict) and result.get("action") in ("handled", "skip"):
            reply = result.get("reply")
            if isinstance(result.get("metadata"), dict):
                event._platform_send_metadata = result["metadata"]
            logger.info("%s: a plugin handled the message for session %s", POST_ADMISSION_HOOK, session_key)
            return True, reply if isinstance(reply, str) and reply.strip() else None
    return False, None


async def run_turn_end_hook(runner: Any, event: Any, source: Any, session_key: str) -> None:
    """Notify observers of the real turn end in the same routed profile as admission."""
    try:
        async with _routed_scope(runner, source):
            from hermes_cli.lifecycle import ainvoke_hook, has_hook
            if has_hook(POST_GATEWAY_TURN_HOOK):
                extra: dict[str, Any] = {}
                policy = _active_strict_policy()
                if policy is not None:
                    end_fn = getattr(policy, "turn_end_kwargs", None)
                    if callable(end_fn):
                        extra_or_none = end_fn(event)
                        if extra_or_none is None:
                            return
                        extra = dict(extra_or_none)
                await ainvoke_hook(
                    POST_GATEWAY_TURN_HOOK,
                    session_key=session_key,
                    platform=source.platform.value if source.platform else "",
                    source=source.to_dict(),
                    message_id=event.message_id,
                    **extra,
                )
    except Exception:
        logger.warning("%s observer failed", POST_GATEWAY_TURN_HOOK)
