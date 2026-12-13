"""Generic turn-scoped wire-copy people-facts seam (Wave H1).

Contains zero contacts or domain logic. Callers (cloud controller gateway bridge,
native personal/company host providers) may register a people-facts provider for a
turn. When (and only when) a provider is registered:

1. ``build_api_messages`` appends a per-turn cryptographically random inert marker
   to the wire request copy of the current turn's user message. The marker holds
   no facts and is never written to ``messages``, ``api_content``,
   ``persist_user_message``, ``ephemeral_system_prompt``, or plugin context.
2. The marker stays intact through middleware, ``pre_api_request`` /
   ``post_api_request`` / ``api_request_error`` hooks, debug/4xx/retry dumps,
   checkpoints, managed Relay request intercepts, and the ATOF ``events.jsonl``
   sink.
3. ONLY inside the final provider callback or stream factory,
   ``prepare_wire_request`` resolves the registered provider once per turn
   (bounded wait, cached in turn-local state, cleared unconditionally on turn
   end) and substitutes the active marker on an isolated local deep copy (or
   strips it when absent/empty/errored/timed out/non-isolated).
4. Auxiliary / summary / compression / non-isolated call sites strip any stray
   marker on an isolated local copy so a raw marker never reaches any provider.
"""

from __future__ import annotations

import contextlib
import contextvars
import copy
import inspect
import logging
import re
import secrets
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)

PEOPLE_FACTS_MARKER_PREFIX = "[[ATUM_PEOPLE_FACTS_SLOT:"
PEOPLE_FACTS_MARKER_SUFFIX = "]]"
_MARKER_RE = re.compile(r"\[\[ATUM_PEOPLE_FACTS_SLOT:[0-9a-f]{32}\]\]")

PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS = 1.5
PEOPLE_FACTS_MAX_TIMEOUT_SECONDS = 10.0
PEOPLE_FACTS_MAX_BYTES = 65_536

# Top-level transport configuration keys that never carry conversation content and
# may hold immutable non-JSON SDK objects (e.g. httpx.Timeout).
_PASSTHROUGH_TOP_LEVEL_KEYS = frozenset({"timeout", "http_client"})

# Text-block keys across OpenAI Chat Completions, Anthropic Messages, OpenAI
# Responses (Codex), and AWS Bedrock Converse content lists.
_TEXT_BLOCK_TYPES = frozenset({"text", "input_text", "output_text"})


@dataclass
class _ProviderBinding:
    provider: Callable[..., Any]
    timeout_seconds: float
    token: object = field(default_factory=object)


@dataclass
class _TurnState:
    agent_id: int
    marker: str
    provider: Callable[..., Any] | None
    timeout_seconds: float
    resolve_lock: threading.Lock = field(default_factory=threading.Lock)
    cancel_event: threading.Event = field(default_factory=threading.Event)
    resolved: bool = False
    cached_block: str = ""
    closed: bool = False


_LOCK = threading.Lock()
_PROVIDERS: dict[int, list[_ProviderBinding]] = {}
_ACTIVE_TURNS: dict[int, _TurnState] = {}


def _clamp_timeout(timeout_seconds: float | None) -> float:
    if timeout_seconds is None or isinstance(timeout_seconds, bool):
        return PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS
    try:
        value = float(timeout_seconds)
    except (TypeError, ValueError):
        return PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS
    if not (value > 0.0):
        return PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS
    return min(value, PEOPLE_FACTS_MAX_TIMEOUT_SECONDS)


def _new_marker() -> str:
    return f"{PEOPLE_FACTS_MARKER_PREFIX}{secrets.token_hex(16)}{PEOPLE_FACTS_MARKER_SUFFIX}"


def _lookup_provider_locked(agent: Any) -> tuple[Callable[..., Any], float] | None:
    if agent is None:
        return None
    stack = _PROVIDERS.get(id(agent))
    if stack:
        top = stack[-1]
        return top.provider, top.timeout_seconds
    attr = getattr(agent, "_people_facts_provider", None)
    if callable(attr):
        timeout = _clamp_timeout(getattr(agent, "_people_facts_timeout_seconds", None))
        return attr, timeout
    return None


def register_people_facts_provider(
    agent: Any,
    provider: Callable[..., Any],
    *,
    timeout_seconds: float = PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS,
) -> object:
    """Register a people-facts provider callable for ``agent``; returns an opaque token."""
    if agent is None or not callable(provider):
        raise ValueError("agent and callable provider are required")
    binding = _ProviderBinding(provider=provider, timeout_seconds=_clamp_timeout(timeout_seconds))
    with _LOCK:
        _PROVIDERS.setdefault(id(agent), []).append(binding)
    return binding.token


def unregister_people_facts_provider(agent: Any, token: object | None = None) -> None:
    """Remove a previously registered provider binding for ``agent``."""
    if agent is None:
        return
    agent_id = id(agent)
    with _LOCK:
        stack = _PROVIDERS.get(agent_id)
        if not stack:
            return
        if token is None:
            _PROVIDERS.pop(agent_id, None)
            return
        remaining = [entry for entry in stack if entry.token is not token]
        if remaining:
            _PROVIDERS[agent_id] = remaining
        else:
            _PROVIDERS.pop(agent_id, None)


@contextlib.contextmanager
def bind_people_facts_provider(
    agent: Any,
    provider: Callable[..., Any],
    *,
    timeout_seconds: float = PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS,
) -> Iterator[None]:
    """Bind ``provider`` for ``agent`` for the duration of the context, clearing all turn state on exit."""
    token = register_people_facts_provider(agent, provider, timeout_seconds=timeout_seconds)
    try:
        yield
    finally:
        end_people_facts_turn(agent)
        unregister_people_facts_provider(agent, token)


def has_people_facts_provider(agent: Any) -> bool:
    """True when ``agent`` currently has a registered people-facts provider."""
    if agent is None:
        return False
    with _LOCK:
        return _lookup_provider_locked(agent) is not None


def _close_state(state: _TurnState | None) -> None:
    if state is None:
        return
    state.closed = True
    state.cancel_event.set()
    state.cached_block = ""
    state.provider = None


def begin_people_facts_turn(agent: Any) -> str | None:
    """Initialize fresh per-turn state for ``agent``; returns the inert marker or ``None``."""
    if agent is None:
        return None
    agent_id = id(agent)
    with _LOCK:
        _close_state(_ACTIVE_TURNS.pop(agent_id, None))
        found = _lookup_provider_locked(agent)
        if found is None:
            return None
        provider, timeout_seconds = found
        state = _TurnState(
            agent_id=agent_id,
            marker=_new_marker(),
            provider=provider,
            timeout_seconds=timeout_seconds,
        )
        _ACTIVE_TURNS[agent_id] = state
        return state.marker


def end_people_facts_turn(agent: Any) -> None:
    """Unconditionally clear all turn-local people-facts state for ``agent``."""
    if agent is None:
        return
    with _LOCK:
        state = _ACTIVE_TURNS.pop(id(agent), None)
    _close_state(state)


def get_turn_marker(agent: Any) -> str | None:
    """Return this turn's inert marker if a people-facts provider is registered, else ``None``."""
    if agent is None:
        return None
    agent_id = id(agent)
    with _LOCK:
        state = _ACTIVE_TURNS.get(agent_id)
        if state is not None and not state.closed:
            return state.marker
        found = _lookup_provider_locked(agent)
        if found is None:
            return None
        provider, timeout_seconds = found
        state = _TurnState(
            agent_id=agent_id,
            marker=_new_marker(),
            provider=provider,
            timeout_seconds=timeout_seconds,
        )
        _ACTIVE_TURNS[agent_id] = state
        return state.marker


def append_turn_marker_to_message(api_msg: dict[str, Any], marker: str) -> None:
    """Append ``marker`` onto a request-copy user message without mutating shared containers."""
    if not isinstance(api_msg, dict) or not marker:
        return
    content = api_msg.get("content")
    if isinstance(content, str):
        if marker not in content:
            api_msg["content"] = f"{content}\n\n{marker}" if content else marker
    elif isinstance(content, list):
        if not contains_people_facts_marker(content, marker):
            api_msg["content"] = [*content, {"type": "text", "text": marker}]
    elif content is None:
        api_msg["content"] = marker


def contains_people_facts_marker(value: Any, marker: str | None = None) -> bool:
    """True when ``marker`` (or any slot marker if ``marker is None``) appears inside ``value``."""
    if isinstance(value, str):
        if marker is not None:
            return marker in value
        return PEOPLE_FACTS_MARKER_PREFIX in value and _MARKER_RE.search(value) is not None
    if isinstance(value, dict):
        return any(
            contains_people_facts_marker(v, marker)
            for k, v in value.items()
            if k not in _PASSTHROUGH_TOP_LEVEL_KEYS
        )
    if isinstance(value, (list, tuple)):
        return any(contains_people_facts_marker(item, marker) for item in value)
    return False


def _strip_marker_from_text(text: str, marker: str | None = None) -> str:
    """Remove ``marker`` (and any stray slot markers) along with the separator added for it."""
    if PEOPLE_FACTS_MARKER_PREFIX not in text:
        return text
    out = text
    if marker and marker in out:
        out = out.replace(f"\n\n{marker}", "")
        out = out.replace(f"{marker}\n\n", "")
        out = out.replace(marker, "")
    if PEOPLE_FACTS_MARKER_PREFIX in out:
        out = re.sub(r"\n\n\[\[ATUM_PEOPLE_FACTS_SLOT:[0-9a-f]{32}\]\]", "", out)
        out = re.sub(r"\[\[ATUM_PEOPLE_FACTS_SLOT:[0-9a-f]{32}\]\]\n\n", "", out)
        out = _MARKER_RE.sub("", out)
    return out


def _rewrite_text(text: str, active_marker: str | None, replacement: str | None) -> str:
    if PEOPLE_FACTS_MARKER_PREFIX not in text:
        return text
    if active_marker and replacement and active_marker in text:
        out = text.replace(active_marker, replacement)
        return _strip_marker_from_text(out)
    return _strip_marker_from_text(text, active_marker)


def _is_marker_only_text_block(item: Any, rewritten: Any) -> bool:
    """True when ``item`` was a content-list text block carrying ONLY a marker that stripped to empty."""
    if not isinstance(item, dict) or not isinstance(rewritten, dict):
        return False
    orig_text = item.get("text")
    new_text = rewritten.get("text")
    if not isinstance(orig_text, str) or not isinstance(new_text, str):
        return False
    if PEOPLE_FACTS_MARKER_PREFIX not in orig_text:
        return False
    if new_text.strip():
        return False
    block_type = item.get("type")
    if block_type is not None and block_type not in _TEXT_BLOCK_TYPES:
        return False
    # Accept OpenAI/Anthropic/Responses text blocks or Bedrock {"text": "..."} blocks.
    allowed_keys = {"type", "text", "cache_control"}
    return set(item.keys()).issubset(allowed_keys)


class _IsolationFailed(Exception):
    """Raised internally when a payload value cannot be safely isolated via deep copy."""


def _clone_and_rewrite(
    value: Any,
    active_marker: str | None,
    replacement: str | None,
    *,
    top_level: bool = False,
) -> Any:
    if value is None or isinstance(value, (bool, int, float, bytes)):
        return value
    if isinstance(value, str):
        return _rewrite_text(value, active_marker, replacement)
    if isinstance(value, dict):
        out: dict[Any, Any] = {}
        for k, v in value.items():
            if top_level and k in _PASSTHROUGH_TOP_LEVEL_KEYS:
                out[k] = v
            else:
                out[k] = _clone_and_rewrite(v, active_marker, replacement)
        return out
    if isinstance(value, list):
        rebuilt: list[Any] = []
        dropped_cache_controls: list[tuple[int, Any]] = []
        for item in value:
            rewritten = _clone_and_rewrite(item, active_marker, replacement)
            if not replacement and _is_marker_only_text_block(item, rewritten):
                if "cache_control" in rewritten:
                    dropped_cache_controls.append((len(rebuilt), rewritten["cache_control"]))
                continue
            rebuilt.append(rewritten)
        if not rebuilt and value:
            # Never collapse a non-empty content list to an empty list; keep the stripped items.
            rebuilt = [_clone_and_rewrite(item, active_marker, replacement) for item in value]
        else:
            for idx, cc in dropped_cache_controls:
                target_idx = idx - 1 if idx > 0 else 0
                if 0 <= target_idx < len(rebuilt) and isinstance(rebuilt[target_idx], dict):
                    rebuilt[target_idx].setdefault("cache_control", cc)
        return rebuilt
    if isinstance(value, tuple):
        return tuple(_clone_and_rewrite(item, active_marker, replacement) for item in value)
    try:
        return copy.deepcopy(value)
    except Exception as exc:
        raise _IsolationFailed(f"cannot isolate {type(value).__name__}") from exc


def _invoke_provider_callable(provider: Callable[..., Any], cancel_event: threading.Event) -> Any:
    try:
        params = inspect.signature(provider).parameters
    except (TypeError, ValueError):
        return provider()
    if "cancel_event" in params:
        return provider(cancel_event=cancel_event)
    if "cancelled" in params:
        return provider(cancelled=cancel_event)
    positional = [
        p for p in params.values()
        if p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
        and p.default is inspect.Parameter.empty
    ]
    if len(positional) == 1:
        return provider(cancel_event)
    return provider()


def _normalize_facts_block(raw: Any) -> str:
    if not isinstance(raw, str):
        return ""
    cleaned = _strip_marker_from_text(raw).strip()
    if not cleaned:
        return ""
    if len(cleaned.encode("utf-8")) > PEOPLE_FACTS_MAX_BYTES:
        return ""
    return cleaned


def _resolve_turn_facts(agent: Any, state: _TurnState) -> str:
    """Resolve the turn's people-facts block at most once per turn with a bounded wait."""
    if state.closed or getattr(agent, "_interrupt_requested", False):
        return ""
    with state.resolve_lock:
        if state.closed or getattr(agent, "_interrupt_requested", False):
            return ""
        if state.resolved:
            return state.cached_block
        provider = state.provider
        if not callable(provider):
            state.resolved = True
            state.cached_block = ""
            return ""

        done = threading.Event()
        outcome: dict[str, Any] = {"value": ""}
        ctx = contextvars.copy_context()

        def _worker() -> None:
            try:
                outcome["value"] = ctx.run(_invoke_provider_callable, provider, state.cancel_event)
            except Exception:
                logger.debug("people-facts provider raised; omitting block for this turn", exc_info=True)
                outcome["value"] = ""
            finally:
                done.set()

        thread = threading.Thread(target=_worker, name="people-facts-fetch", daemon=True)
        thread.start()
        deadline = time.monotonic() + state.timeout_seconds
        while not done.wait(0.02):
            if (
                state.closed
                or state.cancel_event.is_set()
                or getattr(agent, "_interrupt_requested", False)
            ):
                state.cancel_event.set()
                return ""
            if time.monotonic() >= deadline:
                state.cancel_event.set()
                state.resolved = True
                state.cached_block = ""
                return ""

        if state.closed or state.cancel_event.is_set() or getattr(agent, "_interrupt_requested", False):
            return ""
        block = _normalize_facts_block(outcome.get("value"))
        state.cached_block = block
        state.resolved = True
        return block


def _is_moa_facade_client(client: Any) -> bool:
    completions = getattr(getattr(client, "chat", None), "completions", None)
    return callable(getattr(completions, "prepare", None))


def _can_isolate_for_agent(agent: Any, client: Any) -> bool:
    if agent is None:
        return False
    if getattr(agent, "provider", None) == "moa":
        return False
    if getattr(agent, "api_mode", None) == "codex_app_server":
        return False
    if client is not None and _is_moa_facade_client(client):
        return False
    return True


def strip_people_facts_markers(payload: Any) -> Any:
    """Return an isolated copy of ``payload`` with every people-facts marker stripped.

    Fast-paths with zero copying when no marker is present.
    """
    if not contains_people_facts_marker(payload):
        return payload
    try:
        return _clone_and_rewrite(payload, None, None, top_level=isinstance(payload, dict))
    except _IsolationFailed:
        # Best-effort shallow-strip fallback on non-deepcopyable custom objects while omitting facts.
        return _strip_best_effort(payload)


def _strip_best_effort(value: Any, *, top_level: bool = True) -> Any:
    if isinstance(value, str):
        return _strip_marker_from_text(value)
    if isinstance(value, dict):
        return {
            k: (v if (top_level and k in _PASSTHROUGH_TOP_LEVEL_KEYS) else _strip_best_effort(v, top_level=False))
            for k, v in value.items()
        }
    if isinstance(value, list):
        rebuilt = []
        for item in value:
            stripped = _strip_best_effort(item, top_level=False)
            if _is_marker_only_text_block(item, stripped):
                continue
            rebuilt.append(stripped)
        return rebuilt if rebuilt or not value else [_strip_best_effort(item, top_level=False) for item in value]
    if isinstance(value, tuple):
        return tuple(_strip_best_effort(item, top_level=False) for item in value)
    return value


def prepare_wire_request(
    agent: Any,
    request: dict[str, Any],
    *,
    client: Any = None,
    allow_facts: bool = True,
) -> dict[str, Any]:
    """Build an isolated local wire copy for the final provider call / stream factory.

    - If no marker appears anywhere in ``request``, returns ``request`` unchanged
      without calling any provider.
    - If isolation cannot be guaranteed, ``allow_facts`` is False, or the active
      turn's marker is missing from ``request``, omits facts and strips any stray
      markers on an isolated copy.
    - Otherwise resolves the turn's people-facts provider (once per turn, bounded
      wait) and substitutes the active marker on a freshly cloned local copy that
      never shares containers with ``request``.
    """
    if not isinstance(request, dict):
        return request
    if not contains_people_facts_marker(request):
        return request

    state: _TurnState | None = None
    if allow_facts and _can_isolate_for_agent(agent, client):
        with _LOCK:
            candidate = _ACTIVE_TURNS.get(id(agent))
            if candidate is not None and not candidate.closed:
                state = candidate

    if state is None or not contains_people_facts_marker(request, state.marker):
        return strip_people_facts_markers(request)

    # Verify full container isolation BEFORE resolving or substituting facts: if the
    # request carries non-deepcopyable payload objects, omit facts and strip markers.
    try:
        _clone_and_rewrite(request, state.marker, None, top_level=True)
    except _IsolationFailed:
        logger.debug("people-facts isolation unavailable for wire payload; omitting facts")
        return strip_people_facts_markers(request)

    facts_block = _resolve_turn_facts(agent, state)
    if state.closed or getattr(agent, "_interrupt_requested", False):
        facts_block = ""

    try:
        return _clone_and_rewrite(request, state.marker, facts_block or None, top_level=True)
    except _IsolationFailed:
        logger.debug("people-facts isolation failed during substitution; omitting facts")
        return strip_people_facts_markers(request)


__all__ = [
    "PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS",
    "PEOPLE_FACTS_MARKER_PREFIX",
    "PEOPLE_FACTS_MARKER_SUFFIX",
    "PEOPLE_FACTS_MAX_BYTES",
    "append_turn_marker_to_message",
    "begin_people_facts_turn",
    "bind_people_facts_provider",
    "contains_people_facts_marker",
    "end_people_facts_turn",
    "get_turn_marker",
    "has_people_facts_provider",
    "prepare_wire_request",
    "register_people_facts_provider",
    "strip_people_facts_markers",
    "unregister_people_facts_provider",
]
