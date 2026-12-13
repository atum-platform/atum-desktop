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
   ``guarded_wire_send`` / ``call_with_guarded_wire_send`` resolves the
   registered provider once per turn (strictly bounded wait, cached in
   turn-local state, invalidated immediately on cancellation/abort or turn end),
   substitutes the active marker on an isolated local deep copy, suppresses SDK
   DEBUG logging and redacts any active-thread log records for the duration of
   the send, and scrubs attached outgoing request bodies from any raised SDK
   exception or returned stream/response object.
4. Auxiliary / summary / compression / non-isolated call sites strip any stray
   marker on an isolated local copy so a raw marker never reaches any provider.
"""

from __future__ import annotations

import contextlib
import contextvars
import copy
import inspect
import json
import logging
import re
import secrets
import threading
import time
import traceback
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

# SDK / HTTP transport logger prefixes whose DEBUG logs serialize wire requests.
_WIRE_SDK_LOGGER_PREFIXES = ("anthropic", "openai", "httpx", "httpcore", "botocore", "urllib3")


@dataclass
class _ProviderBinding:
    provider: Callable[..., Any]
    timeout_seconds: float
    is_active: Callable[[], bool] | None = None
    token: object = field(default_factory=object)


@dataclass
class _TurnState:
    agent_id: int
    marker: str
    provider: Callable[..., Any] | None
    timeout_seconds: float
    is_active: Callable[[], bool] | None = None
    resolve_lock: threading.Lock = field(default_factory=threading.Lock)
    cancel_event: threading.Event = field(default_factory=threading.Event)
    resolved: bool = False
    cached_block: str = ""
    closed: bool = False


_LOCK = threading.Lock()
_PROVIDERS: dict[int, list[_ProviderBinding]] = {}
_ACTIVE_TURNS: dict[int, _TurnState] = {}

# Thread-scoped wire-send log guard (installed lazily once on logging.Logger.handle).
_WIRE_LOG_FACTS: dict[int, list[str]] = {}
_LOGGER_HANDLE_LOCK = threading.Lock()
_LOGGER_HANDLE_INSTALLED = False
_ORIG_LOGGER_HANDLE: Callable[[logging.Logger, logging.LogRecord], None] | None = None


def _is_wire_sdk_logger(name: str) -> bool:
    for prefix in _WIRE_SDK_LOGGER_PREFIXES:
        if name == prefix or name.startswith(prefix + "."):
            return True
    return False


def _redaction_needles(facts_list: list[str]) -> list[str]:
    needles: list[str] = []
    seen: set[str] = set()
    for facts in facts_list:
        if not facts:
            continue
        candidates = [facts]
        try:
            escaped_json = json.dumps(facts)[1:-1]
            if escaped_json:
                candidates.append(escaped_json)
        except Exception:
            pass
        escaped_repr = repr(facts)[1:-1]
        if escaped_repr:
            candidates.append(escaped_repr)
        for line in facts.splitlines():
            stripped = line.strip()
            if len(stripped) >= 4:
                candidates.append(stripped)
        for item in candidates:
            if item and item not in seen:
                seen.add(item)
                needles.append(item)
    needles.sort(key=len, reverse=True)
    return needles


def _guarded_logger_handle(self: logging.Logger, record: logging.LogRecord) -> None:
    active_facts = _WIRE_LOG_FACTS.get(threading.get_ident())
    orig = _ORIG_LOGGER_HANDLE
    if not active_facts:
        if orig is not None:
            orig(self, record)
        return
    if record.levelno <= logging.DEBUG and _is_wire_sdk_logger(self.name):
        return
    if record.exc_info and isinstance(record.exc_info, tuple) and len(record.exc_info) >= 2:
        exc_val = record.exc_info[1]
        if isinstance(exc_val, BaseException):
            scrub_wire_object(exc_val)
    try:
        message = record.getMessage()
    except Exception:
        message = ""
    if message:
        needles = _redaction_needles(active_facts)
        redacted = message
        changed = False
        for needle in needles:
            if needle in redacted:
                redacted = redacted.replace(needle, "[REDACTED]")
                changed = True
        if changed:
            record.msg = redacted
            record.args = ()
    if orig is not None:
        orig(self, record)


def _ensure_wire_log_guard_installed() -> None:
    global _LOGGER_HANDLE_INSTALLED, _ORIG_LOGGER_HANDLE
    if _LOGGER_HANDLE_INSTALLED:
        return
    with _LOGGER_HANDLE_LOCK:
        if _LOGGER_HANDLE_INSTALLED:
            return
        _ORIG_LOGGER_HANDLE = logging.Logger.handle
        logging.Logger.handle = _guarded_logger_handle  # type: ignore[assignment]
        _LOGGER_HANDLE_INSTALLED = True


def _push_wire_log_guard(facts_block: str) -> None:
    _ensure_wire_log_guard_installed()
    tid = threading.get_ident()
    with _LOGGER_HANDLE_LOCK:
        _WIRE_LOG_FACTS.setdefault(tid, []).append(facts_block)


def _pop_wire_log_guard() -> None:
    tid = threading.get_ident()
    with _LOGGER_HANDLE_LOCK:
        stack = _WIRE_LOG_FACTS.get(tid)
        if stack:
            stack.pop()
            if not stack:
                _WIRE_LOG_FACTS.pop(tid, None)


def _scrub_httpx_request(req: Any) -> None:
    if req is None:
        return
    with contextlib.suppress(Exception):
        if hasattr(req, "_content"):
            req._content = b""
    with contextlib.suppress(Exception):
        if hasattr(req, "stream"):
            try:
                import httpx

                req.stream = httpx.ByteStream(b"")
            except Exception:
                stream_obj = getattr(req, "stream", None)
                if stream_obj is not None and hasattr(stream_obj, "_stream"):
                    stream_obj._stream = b""
                else:
                    req.stream = None
    for attr in ("body", "data", "json"):
        with contextlib.suppress(Exception):
            if hasattr(req, attr):
                val = getattr(req, attr)
                if isinstance(val, bytes):
                    setattr(req, attr, b"")
                elif isinstance(val, str):
                    setattr(req, attr, "")
                elif isinstance(val, dict):
                    setattr(req, attr, {})


def _scrub_final_request_options(opts: Any) -> None:
    if opts is None:
        return
    if not (hasattr(opts, "json_data") or hasattr(opts, "extra_json")):
        return
    for attr in ("json_data", "extra_json", "content"):
        with contextlib.suppress(Exception):
            if hasattr(opts, attr):
                object.__setattr__(opts, attr, None)


def scrub_wire_object(obj: Any) -> None:
    """Scrub outgoing request bodies from SDK exceptions, httpx objects, and stream wrappers.

    Preserves HTTP status codes, headers, URLs, methods, error messages, and retryability
    metadata while guaranteeing no outgoing substituted facts remain attached to exceptions
    or live stream objects returned across middleware/error-hook boundaries.
    """
    if obj is None:
        return
    visited: set[int] = set()
    stack: list[Any] = [obj]
    steps = 0
    while stack and steps < 128:
        cur = stack.pop()
        if cur is None:
            continue
        oid = id(cur)
        if oid in visited:
            continue
        visited.add(oid)
        steps += 1

        # 1. Request-shaped objects (httpx.Request or duck-typed request)
        if hasattr(cur, "_content") and hasattr(cur, "stream") and hasattr(cur, "method"):
            _scrub_httpx_request(cur)
            continue

        # 2. SDK FinalRequestOptions holding json_data / extra_json / content
        if hasattr(cur, "json_data") or hasattr(cur, "extra_json"):
            _scrub_final_request_options(cur)

        # 2b. Anthropic MessageStreamManager closure holding wire_kwargs
        if hasattr(cur, "_MessageStreamManager__api_request"):
            with contextlib.suppress(Exception):
                object.__setattr__(cur, "_MessageStreamManager__api_request", None)

        # 3. Response-shaped objects (httpx.Response -> _request / next_request / history)
        for attr in ("_request", "request", "next_request"):
            with contextlib.suppress(Exception):
                attached = getattr(cur, attr, None)
                if attached is not None:
                    if isinstance(attached, dict):
                        with contextlib.suppress(Exception):
                            setattr(cur, attr, None)
                    else:
                        _scrub_httpx_request(attached)
                        stack.append(attached)
        with contextlib.suppress(Exception):
            history = getattr(cur, "history", None)
            if isinstance(history, (list, tuple)):
                stack.extend(history)

        # 4. Exceptions & stream wrappers
        for attr in ("response", "_response", "_raw_response", "_raw_stream", "_options", "_stream", "_inner"):
            with contextlib.suppress(Exception):
                child = getattr(cur, attr, None)
                if child is not None:
                    stack.append(child)

        if isinstance(cur, BaseException):
            if cur.__cause__ is not None:
                stack.append(cur.__cause__)
            if cur.__context__ is not None:
                stack.append(cur.__context__)
            nested = getattr(cur, "exceptions", None)
            if isinstance(nested, (list, tuple)):
                stack.extend(nested)


def _looks_like_wire_object(val: Any) -> bool:
    if val is None or isinstance(val, (str, bytes, int, float, bool)):
        return False
    return (
        hasattr(val, "json_data")
        or hasattr(val, "extra_json")
        or (hasattr(val, "_content") and hasattr(val, "stream") and hasattr(val, "method"))
        or hasattr(val, "_request")
        or hasattr(val, "_MessageStreamManager__api_request")
    )


def _scrub_exception_and_tracebacks(exc: BaseException) -> None:
    """Scrub wire objects on ``exc`` (and chained causes/contexts/groups) AND clear SDK traceback locals.

    Preserves exception type, HTTP status, headers, error text, retry classification, and
    stack file/line frames while ensuring no unwound SDK frame retains ``FinalRequestOptions``
    or substituted request dicts in ``tb_frame.f_locals``.
    """
    scrub_wire_object(exc)
    visited: set[int] = set()
    stack: list[BaseException] = [exc]
    while stack:
        cur = stack.pop()
        if id(cur) in visited:
            continue
        visited.add(id(cur))
        tb = cur.__traceback__
        cursor = tb
        while cursor is not None:
            with contextlib.suppress(Exception):
                for val in list(cursor.tb_frame.f_locals.values()):
                    if _looks_like_wire_object(val):
                        scrub_wire_object(val)
            cursor = cursor.tb_next
        if tb is not None:
            with contextlib.suppress(Exception):
                traceback.clear_frames(tb)
        if cur.__cause__ is not None:
            stack.append(cur.__cause__)
        if cur.__context__ is not None:
            stack.append(cur.__context__)
        nested = getattr(cur, "exceptions", None)
        if isinstance(nested, (list, tuple)):
            for item in nested:
                if isinstance(item, BaseException):
                    stack.append(item)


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


def _infer_is_active(
    provider: Callable[..., Any],
    is_active: Callable[[], bool] | None,
) -> Callable[[], bool] | None:
    if callable(is_active):
        return is_active
    owner = getattr(provider, "__self__", None)
    live = getattr(owner, "live", None)
    return live if callable(live) else None


def _lookup_provider_locked(agent: Any) -> tuple[Callable[..., Any], float, Callable[[], bool] | None] | None:
    if agent is None:
        return None
    stack = _PROVIDERS.get(id(agent))
    if stack:
        top = stack[-1]
        return top.provider, top.timeout_seconds, top.is_active
    attr = getattr(agent, "_people_facts_provider", None)
    if callable(attr):
        timeout = _clamp_timeout(getattr(agent, "_people_facts_timeout_seconds", None))
        is_active = _infer_is_active(attr, getattr(agent, "_people_facts_is_active", None))
        return attr, timeout, is_active
    return None


def register_people_facts_provider(
    agent: Any,
    provider: Callable[..., Any],
    *,
    timeout_seconds: float = PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS,
    is_active: Callable[[], bool] | None = None,
) -> object:
    """Register a people-facts provider callable for ``agent``; returns an opaque token."""
    if agent is None or not callable(provider):
        raise ValueError("agent and callable provider are required")
    binding = _ProviderBinding(
        provider=provider,
        timeout_seconds=_clamp_timeout(timeout_seconds),
        is_active=_infer_is_active(provider, is_active),
    )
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
    is_active: Callable[[], bool] | None = None,
) -> Iterator[None]:
    """Bind ``provider`` for ``agent`` for the duration of the context, clearing all turn state on exit."""
    token = register_people_facts_provider(
        agent, provider, timeout_seconds=timeout_seconds, is_active=is_active
    )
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
    state.is_active = None


def _safe_is_active(predicate: Callable[[], bool] | None) -> bool:
    if predicate is None:
        return True
    try:
        return bool(predicate())
    except Exception:
        return False


def _state_is_cancelled(agent: Any, state: _TurnState) -> bool:
    if state.closed or state.cancel_event.is_set() or getattr(agent, "_interrupt_requested", False):
        return True
    if not _safe_is_active(state.is_active):
        return True
    return False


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
        provider, timeout_seconds, is_active = found
        state = _TurnState(
            agent_id=agent_id,
            marker=_new_marker(),
            provider=provider,
            timeout_seconds=timeout_seconds,
            is_active=is_active,
        )
        if _state_is_cancelled(agent, state):
            _close_state(state)
            _ACTIVE_TURNS[agent_id] = state
            return None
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
    """Return this turn's inert marker if a live, non-exhausted provider state exists, else ``None``.

    Once a turn's state has been created, a resolved-empty, timed-out, errored, or cancelled
    state stays latched for the remainder of that turn (until ``end_people_facts_turn`` or
    ``begin_people_facts_turn``) so subsequent ``build_api_messages`` rebuilds in the same
    turn never mint a fresh marker or reopen a failed/timed-out lookup.
    """
    if agent is None:
        return None
    agent_id = id(agent)
    with _LOCK:
        state = _ACTIVE_TURNS.get(agent_id)
        if state is not None:
            if state.closed or _state_is_cancelled(agent, state):
                _close_state(state)
                return None
            if state.resolved and not state.cached_block:
                return None
            return state.marker
        found = _lookup_provider_locked(agent)
        if found is None:
            return None
        provider, timeout_seconds, is_active = found
        state = _TurnState(
            agent_id=agent_id,
            marker=_new_marker(),
            provider=provider,
            timeout_seconds=timeout_seconds,
            is_active=is_active,
        )
        if _state_is_cancelled(agent, state):
            _close_state(state)
            _ACTIVE_TURNS[agent_id] = state
            return None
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
    """Resolve the turn's people-facts block at most once per turn with a strict bounded wait."""
    if _state_is_cancelled(agent, state):
        _close_state(state)
        return ""
    with state.resolve_lock:
        if _state_is_cancelled(agent, state):
            _close_state(state)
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

        deadline = time.monotonic() + state.timeout_seconds
        thread = threading.Thread(target=_worker, name="people-facts-fetch", daemon=True)
        thread.start()
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0.0:
                state.cancel_event.set()
                state.resolved = True
                state.cached_block = ""
                state.provider = None
                return ""
            if done.wait(min(0.02, remaining)):
                break
            if _state_is_cancelled(agent, state):
                _close_state(state)
                return ""

        # Strict post-completion checks: reject callbacks finishing past deadline or after cancel.
        if time.monotonic() > deadline:
            state.cancel_event.set()
            state.resolved = True
            state.cached_block = ""
            state.provider = None
            return ""
        if _state_is_cancelled(agent, state):
            _close_state(state)
            return ""
        block = _normalize_facts_block(outcome.get("value"))
        state.cached_block = block
        state.resolved = True
        state.provider = None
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


def _prepare_wire_request_with_facts(
    agent: Any,
    request: dict[str, Any],
    *,
    client: Any = None,
    allow_facts: bool = True,
) -> tuple[dict[str, Any], str]:
    if not isinstance(request, dict):
        return request, ""
    if not contains_people_facts_marker(request):
        return request, ""

    state: _TurnState | None = None
    if allow_facts and _can_isolate_for_agent(agent, client):
        with _LOCK:
            candidate = _ACTIVE_TURNS.get(id(agent))
            if candidate is not None and not candidate.closed:
                state = candidate

    if state is None or not contains_people_facts_marker(request, state.marker):
        return strip_people_facts_markers(request), ""

    if _state_is_cancelled(agent, state):
        _close_state(state)
        return strip_people_facts_markers(request), ""

    # Verify full container isolation BEFORE resolving or substituting facts: if the
    # request carries non-deepcopyable payload objects, omit facts and strip markers.
    try:
        _clone_and_rewrite(request, state.marker, None, top_level=True)
    except _IsolationFailed:
        logger.debug("people-facts isolation unavailable for wire payload; omitting facts")
        return strip_people_facts_markers(request), ""

    facts_block = _resolve_turn_facts(agent, state)
    if _state_is_cancelled(agent, state):
        _close_state(state)
        facts_block = ""

    try:
        wire = _clone_and_rewrite(request, state.marker, facts_block or None, top_level=True)
        return wire, facts_block
    except _IsolationFailed:
        logger.debug("people-facts isolation failed during substitution; omitting facts")
        return strip_people_facts_markers(request), ""


def prepare_wire_request(
    agent: Any,
    request: dict[str, Any],
    *,
    client: Any = None,
    allow_facts: bool = True,
) -> dict[str, Any]:
    """Build an isolated local wire copy for the final provider call / stream factory."""
    wire, _ = _prepare_wire_request_with_facts(agent, request, client=client, allow_facts=allow_facts)
    return wire


@contextlib.contextmanager
def guarded_wire_send(
    agent: Any,
    request: dict[str, Any],
    *,
    client: Any = None,
    allow_facts: bool = True,
) -> Iterator[dict[str, Any]]:
    """Context manager for innermost provider sends carrying substituted people-facts.

    1. Builds the isolated local wire copy (omitting/stripping if cancelled, expired,
       missing marker, or non-isolated).
    2. Suppresses SDK DEBUG logging and redacts active-thread log records while the
       substituted payload is in flight.
    3. Scrubs any attached outgoing request objects from raised SDK exceptions before
       re-raising so execution middleware, error hooks, and dumps never see facts.
    """
    wire_kwargs, active_facts = _prepare_wire_request_with_facts(
        agent, request, client=client, allow_facts=allow_facts
    )
    if not active_facts:
        yield wire_kwargs
        return
    _push_wire_log_guard(active_facts)
    try:
        yield wire_kwargs
    except BaseException as exc:
        wire_kwargs = None  # type: ignore[assignment]
        active_facts = ""
        _scrub_exception_and_tracebacks(exc)
        raise
    finally:
        wire_kwargs = None  # type: ignore[assignment]
        active_facts = ""
        _pop_wire_log_guard()


def call_with_guarded_wire_send(
    agent: Any,
    request: dict[str, Any],
    invoke: Callable[[dict[str, Any]], Any],
    *,
    client: Any = None,
    allow_facts: bool = True,
) -> Any:
    """Invoke the innermost provider send under ``guarded_wire_send`` and scrub the returned handle.

    Runs the substituted-payload call inside a nested frame so that when an exception is
    caught here, the nested frame and every SDK frame beneath it are already unwound and
    ``traceback.clear_frames`` clears all ``f_locals`` containing ``FinalRequestOptions``
    or substituted request dicts, while this frame holds only the clean marker-only ``request``.
    """
    had_active_facts = False

    def _run_guarded() -> Any:
        nonlocal had_active_facts
        wire_kwargs: Any = None
        active_facts = ""
        wire_kwargs, active_facts = _prepare_wire_request_with_facts(
            agent, request, client=client, allow_facts=allow_facts
        )
        if not active_facts:
            return invoke(wire_kwargs)
        had_active_facts = True
        _push_wire_log_guard(active_facts)
        try:
            result = invoke(wire_kwargs)
            scrub_wire_object(result)
            return result
        finally:
            wire_kwargs = None
            active_facts = ""
            _pop_wire_log_guard()

    try:
        return _run_guarded()
    except BaseException as exc:
        if had_active_facts:
            _scrub_exception_and_tracebacks(exc)
        raise


__all__ = [
    "PEOPLE_FACTS_DEFAULT_TIMEOUT_SECONDS",
    "PEOPLE_FACTS_MARKER_PREFIX",
    "PEOPLE_FACTS_MARKER_SUFFIX",
    "PEOPLE_FACTS_MAX_BYTES",
    "append_turn_marker_to_message",
    "begin_people_facts_turn",
    "bind_people_facts_provider",
    "call_with_guarded_wire_send",
    "contains_people_facts_marker",
    "end_people_facts_turn",
    "get_turn_marker",
    "guarded_wire_send",
    "has_people_facts_provider",
    "prepare_wire_request",
    "register_people_facts_provider",
    "scrub_wire_object",
    "strip_people_facts_markers",
    "unregister_people_facts_provider",
]
