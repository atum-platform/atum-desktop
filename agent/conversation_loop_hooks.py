"""Neutral extension hooks for :mod:`agent.conversation_loop`.

Kept outside the turn-runtime blindfold-lint wall so hook dispatch and optional
attribute checks stay cleanly typed and isolated from the main loop module.
Stock Hermes registers no hooks here, keeping all paths identical to upstream.
"""

from __future__ import annotations

from contextlib import ExitStack, contextmanager
import json
import logging
import threading
from typing import Any, Callable, Iterator, Optional

logger = logging.getLogger(__name__)

_LOCK = threading.RLock()

_USAGE_WINDOW_RESOLVERS: list[Callable[[Any, dict[str, Any]], Optional[tuple[str, Any, Any]]]] = []
_MANAGED_PROFILE_ENFORCERS: list[Callable[[Any], None]] = []
_IDENTITY_CHECKERS: list[Callable[[Any, str], Optional[bool]]] = []
_COMPATIBLE_PREFIX_EXTENDERS: list[Callable[[Any, str, bool], list[str]]] = []
_LEGACY_PLACE_EXTENDERS: list[Callable[[Any, str], tuple[str, ...]]] = []
_PRE_TURN_CONTEXT_HOOKS: list[Callable[[Any, Any, Any, Any, Callable[[], None]], None]] = []
_TURN_WRAPPERS: list[Callable[[Callable[..., Any]], Callable[..., Any]]] = []
_TURN_SCOPES: list[Callable[[Any], Any]] = []
_PRESENTATION_VERSION_PROVIDERS: list[Callable[[Any], tuple[int, int]]] = []


# ---------------------------------------------------------------------------
# Usage window reset resolvers
# ---------------------------------------------------------------------------

def register_usage_window_resolver(
    resolver: Callable[[Any, dict[str, Any]], Optional[tuple[str, Any, Any]]],
) -> None:
    """Register ``(agent, error_context) -> (display_message, reset_at, extra) | None``."""
    with _LOCK:
        if callable(resolver) and resolver not in _USAGE_WINDOW_RESOLVERS:
            _USAGE_WINDOW_RESOLVERS.append(resolver)


def unregister_usage_window_resolver(
    resolver: Callable[[Any, dict[str, Any]], Optional[tuple[str, Any, Any]]],
) -> None:
    with _LOCK:
        if resolver in _USAGE_WINDOW_RESOLVERS:
            _USAGE_WINDOW_RESOLVERS.remove(resolver)


def resolve_custom_usage_window(agent: Any, context: dict[str, Any]) -> Optional[tuple[str, Any, Any]]:
    with _LOCK:
        resolvers = tuple(_USAGE_WINDOW_RESOLVERS)
    for resolver in resolvers:
        try:
            result = resolver(agent, context)
            if result is not None:
                return result
        except Exception:
            logger.debug("usage_window_resolver failed", exc_info=True)
    return None


# ---------------------------------------------------------------------------
# Managed profile enforcement & prompt restore compatibility
# ---------------------------------------------------------------------------

def register_managed_profile_enforcer(enforcer: Callable[[Any], None]) -> None:
    """Register ``(agent) -> None`` run at the top of ``_restore_or_build_system_prompt``.

    Fail-closed: exceptions propagate to abort prompt assembly.
    """
    with _LOCK:
        if callable(enforcer) and enforcer not in _MANAGED_PROFILE_ENFORCERS:
            _MANAGED_PROFILE_ENFORCERS.append(enforcer)


def unregister_managed_profile_enforcer(enforcer: Callable[[Any], None]) -> None:
    with _LOCK:
        if enforcer in _MANAGED_PROFILE_ENFORCERS:
            _MANAGED_PROFILE_ENFORCERS.remove(enforcer)


def enforce_managed_profile_flags(agent: Any) -> None:
    with _LOCK:
        enforcers = tuple(_MANAGED_PROFILE_ENFORCERS)
    for enforcer in enforcers:
        enforcer(agent)


def register_stored_prompt_identity_checker(checker: Callable[[Any, str], Optional[bool]]) -> None:
    """Register ``(agent, prompt) -> bool | None`` checked before default identity matching.

    Fail-closed: returning a bool short-circuits; raising propagates to caller.
    """
    with _LOCK:
        if callable(checker) and checker not in _IDENTITY_CHECKERS:
            _IDENTITY_CHECKERS.append(checker)


def unregister_stored_prompt_identity_checker(checker: Callable[[Any, str], Optional[bool]]) -> None:
    with _LOCK:
        if checker in _IDENTITY_CHECKERS:
            _IDENTITY_CHECKERS.remove(checker)


def check_custom_stored_prompt_identity(agent: Any, prompt: str) -> Optional[bool]:
    with _LOCK:
        checkers = tuple(_IDENTITY_CHECKERS)
    for checker in checkers:
        verdict = checker(agent, prompt)
        if verdict is not None:
            return bool(verdict)
    return None


def register_compatible_identity_prefix_extender(
    extender: Callable[[Any, str, bool], list[str]],
) -> None:
    """Register ``(agent, expected_prefix, managed) -> list[str]`` adding legacy compatible prefixes."""
    with _LOCK:
        if callable(extender) and extender not in _COMPATIBLE_PREFIX_EXTENDERS:
            _COMPATIBLE_PREFIX_EXTENDERS.append(extender)


def unregister_compatible_identity_prefix_extender(
    extender: Callable[[Any, str, bool], list[str]],
) -> None:
    with _LOCK:
        if extender in _COMPATIBLE_PREFIX_EXTENDERS:
            _COMPATIBLE_PREFIX_EXTENDERS.remove(extender)


def compatible_identity_prefixes(agent: Any, expected: str, managed: bool) -> list[str]:
    prefixes = [expected]
    with _LOCK:
        extenders = tuple(_COMPATIBLE_PREFIX_EXTENDERS)
    for extender in extenders:
        try:
            extra = extender(agent, expected, managed)
            if extra:
                for item in extra:
                    if isinstance(item, str) and item and item not in prefixes:
                        prefixes.append(item)
        except Exception:
            logger.debug("compatible_identity_prefix_extender failed", exc_info=True)
    return prefixes


def register_legacy_place_extender(extender: Callable[[Any, str], tuple[str, ...]]) -> None:
    """Register ``(agent, place) -> tuple[str, ...]`` adding accepted legacy place sections."""
    with _LOCK:
        if callable(extender) and extender not in _LEGACY_PLACE_EXTENDERS:
            _LEGACY_PLACE_EXTENDERS.append(extender)


def unregister_legacy_place_extender(extender: Callable[[Any, str], tuple[str, ...]]) -> None:
    with _LOCK:
        if extender in _LEGACY_PLACE_EXTENDERS:
            _LEGACY_PLACE_EXTENDERS.remove(extender)


def extra_legacy_place_parts(agent: Any, place: str) -> tuple[str, ...]:
    out: list[str] = []
    with _LOCK:
        extenders = tuple(_LEGACY_PLACE_EXTENDERS)
    for extender in extenders:
        try:
            extra = extender(agent, place)
            if extra:
                out.extend(p for p in extra if isinstance(p, str) and p)
        except Exception:
            logger.debug("legacy_place_extender failed", exc_info=True)
    return tuple(out)


def register_pre_turn_context_hook(
    hook: Callable[[Any, Any, Any, Any, Callable[[], None]], None],
) -> None:
    """Register ``(agent, system_message, conversation_history, resume_request, restore_fn) -> None``.

    Fail-closed: exceptions propagate (e.g. refusing turn resume under a managed profile).
    """
    with _LOCK:
        if callable(hook) and hook not in _PRE_TURN_CONTEXT_HOOKS:
            _PRE_TURN_CONTEXT_HOOKS.append(hook)


def unregister_pre_turn_context_hook(
    hook: Callable[[Any, Any, Any, Any, Callable[[], None]], None],
) -> None:
    with _LOCK:
        if hook in _PRE_TURN_CONTEXT_HOOKS:
            _PRE_TURN_CONTEXT_HOOKS.remove(hook)


def run_pre_turn_context_hooks(
    agent: Any,
    system_message: Any,
    conversation_history: Any,
    resume_request: Any,
    restore_fn: Callable[[], None],
) -> None:
    with _LOCK:
        hooks = tuple(_PRE_TURN_CONTEXT_HOOKS)
    for hook in hooks:
        hook(agent, system_message, conversation_history, resume_request, restore_fn)


# ---------------------------------------------------------------------------
# Presentation version / pinned tool snapshot helpers
# ---------------------------------------------------------------------------

def register_presentation_version_provider(provider: Callable[[Any], tuple[int, int]]) -> None:
    """Register ``(pin) -> (current_version, saved_version)`` for tool presentation migrations."""
    with _LOCK:
        if callable(provider) and provider not in _PRESENTATION_VERSION_PROVIDERS:
            _PRESENTATION_VERSION_PROVIDERS.append(provider)


def unregister_presentation_version_provider(provider: Callable[[Any], tuple[int, int]]) -> None:
    with _LOCK:
        if provider in _PRESENTATION_VERSION_PROVIDERS:
            _PRESENTATION_VERSION_PROVIDERS.remove(provider)


def decode_saved_tool_pin(session_row: Any) -> Any:
    """Decode ``session_row['tool_names']`` once for prompt-restore and pin-restore."""
    saved_tools = session_row.get("tool_names") if session_row else None
    try:
        return json.loads(saved_tools) if saved_tools else None
    except ValueError:
        return None


def check_presentation_staleness(agent: Any, stored_prompt: Any, pin: Any) -> tuple[bool, Any]:
    """Check whether a saved tool pin needs a presentation-version rebuild.

    Returns ``(is_stale, updated_pin)``. Checks registered providers first, then falls back
    to optional ``tool_snapshot.PRESENTATION_VERSION`` if present.
    """
    from agent import tool_snapshot as _tool_snapshot

    with _LOCK:
        providers = tuple(_PRESENTATION_VERSION_PROVIDERS)
    if providers:
        presentation, saved_presentation = 0, 0
        for provider in providers:
            try:
                cur, saved = provider(pin)
                if cur > presentation:
                    presentation, saved_presentation = int(cur), int(saved)
            except Exception:
                logger.debug("presentation_version_provider failed", exc_info=True)
    else:
        presentation = int(getattr(_tool_snapshot, "PRESENTATION_VERSION", 0) or 0)
        pin_ver_fn = getattr(_tool_snapshot, "pin_presentation_version", None)
        saved_presentation = int(pin_ver_fn(pin)) if (presentation and callable(pin_ver_fn)) else 0

    if presentation:
        agent._presentation_version = saved_presentation
    if (
        stored_prompt
        and presentation
        and saved_presentation < presentation
        and getattr(agent, "_persist_disabled", False) is not True
    ):
        next_pin = {**pin, "version": None} if isinstance(pin, dict) else pin
        return True, next_pin
    return False, pin


def update_persisted_presentation_version(agent: Any) -> None:
    """Record current presentation version on *agent* right before persisting pinned tools."""
    from agent import tool_snapshot as _tool_snapshot

    presentation = int(getattr(_tool_snapshot, "PRESENTATION_VERSION", 0) or 0)
    with _LOCK:
        providers = tuple(_PRESENTATION_VERSION_PROVIDERS)
    for provider in providers:
        try:
            cur, _ = provider(None)
            presentation = max(presentation, int(cur))
        except Exception:
            logger.debug("presentation_version_provider failed", exc_info=True)
    if presentation:
        agent._presentation_version = max(presentation, int(getattr(agent, "_presentation_version", 0) or 0))


# ---------------------------------------------------------------------------
# Conversation turn wrappers & context scopes
# ---------------------------------------------------------------------------

def register_conversation_turn_wrapper(
    wrapper: Callable[[Callable[..., Any]], Callable[..., Any]],
) -> None:
    """Register a decorator ``wrapper(run_fn) -> wrapped_run_fn`` around ``run_conversation``."""
    with _LOCK:
        if callable(wrapper) and wrapper not in _TURN_WRAPPERS:
            _TURN_WRAPPERS.append(wrapper)


def unregister_conversation_turn_wrapper(
    wrapper: Callable[[Callable[..., Any]], Callable[..., Any]],
) -> None:
    with _LOCK:
        if wrapper in _TURN_WRAPPERS:
            _TURN_WRAPPERS.remove(wrapper)


def wrap_conversation_runner(run_fn: Callable[..., Any]) -> Callable[..., Any]:
    """Compose all registered conversation turn wrappers around *run_fn*."""
    with _LOCK:
        wrappers = tuple(_TURN_WRAPPERS)
    wrapped = run_fn
    for wrapper in wrappers:
        wrapped = wrapper(wrapped)
    return wrapped


def register_turn_context_scope(scope_factory: Callable[[Any], Any]) -> None:
    """Register a context-manager factory ``(agent) -> ContextManager`` entered for every turn."""
    with _LOCK:
        if callable(scope_factory) and scope_factory not in _TURN_SCOPES:
            _TURN_SCOPES.append(scope_factory)


def unregister_turn_context_scope(scope_factory: Callable[[Any], Any]) -> None:
    with _LOCK:
        if scope_factory in _TURN_SCOPES:
            _TURN_SCOPES.remove(scope_factory)


@contextmanager
def enter_turn_context_scopes(agent: Any) -> Iterator[None]:
    """Enter all registered turn-context scopes (plus optional runtime plugin scope)."""
    with _LOCK:
        scopes = tuple(_TURN_SCOPES)
    with ExitStack() as stack:
        for factory in scopes:
            cm = factory(agent)
            if cm is not None:
                stack.enter_context(cm)
        yield


def is_native_turn_settled(exc: BaseException) -> bool:
    """True when *exc* is :class:`gateway.turn_recovery.NativeTurnSettled`."""
    from gateway import turn_recovery

    settled_cls = getattr(turn_recovery, "NativeTurnSettled", None)
    return settled_cls is not None and isinstance(exc, settled_cls)


def native_turn_settled_outcome(exc: BaseException) -> str:
    """Return ``exc.outcome`` for a :class:`NativeTurnSettled` exception."""
    return str(getattr(exc, "outcome", "") or "")
