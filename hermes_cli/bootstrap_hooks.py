"""Neutral process-level bootstrap hooks invoked before plugin discovery and at runtime entrypoints.

Allows an external runtime extension module (discovered via ``HERMES_BOOTSTRAP_MODULE``
or an optional bundled ``plugins.runtime`` module, or registered directly via
:func:`register_bootstrap_hook`) to install neutral hooks without replacing core
Hermes source files.

Stock Hermes ships no ``plugins.runtime`` module and sets no bootstrap env var, so
:func:`run_bootstrap_hooks` is a zero-cost no-op by default.
"""

from __future__ import annotations

from importlib import import_module
import logging
import os
import threading
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)

_LOCK = threading.RLock()
_BOOTSTRAP_HOOKS: list[Callable[..., Any]] = []
_RUNTIME_MODULE_CACHE: dict[str, Any] = {}
_NOT_FOUND = object()


def register_bootstrap_hook(callback: Callable[..., Any]) -> None:
    """Register a callable ``callback(*, bootstrap_only: bool = False, strict: bool = False)``."""
    with _LOCK:
        if callable(callback) and callback not in _BOOTSTRAP_HOOKS:
            _BOOTSTRAP_HOOKS.append(callback)


def unregister_bootstrap_hook(callback: Callable[..., Any]) -> None:
    """Remove a previously registered bootstrap hook."""
    with _LOCK:
        if callback in _BOOTSTRAP_HOOKS:
            _BOOTSTRAP_HOOKS.remove(callback)


def clear_runtime_module_cache() -> None:
    """Clear the cached optional runtime bootstrap module (primarily for tests)."""
    with _LOCK:
        _RUNTIME_MODULE_CACHE.clear()


def _resolve_optional_module(module_name: str) -> Optional[Any]:
    with _LOCK:
        cached = _RUNTIME_MODULE_CACHE.get(module_name)
    if cached is _NOT_FOUND:
        return None
    if cached is not None:
        return cached
    try:
        mod = import_module(module_name)
    except ModuleNotFoundError as exc:
        if exc.name == module_name:
            with _LOCK:
                _RUNTIME_MODULE_CACHE[module_name] = _NOT_FOUND
            return None
        raise
    with _LOCK:
        _RUNTIME_MODULE_CACHE[module_name] = mod
    return mod


def _bootstrap_suppressed() -> bool:
    """True when safe-worker mode or plugin discovery suppression forbids probing custom modules."""
    from utils import env_var_enabled

    if env_var_enabled("HERMES_SAFE_MODE"):
        return True
    try:
        from agent.safe_worker_policy import safe_worker_enabled

        if safe_worker_enabled():
            return True
    except Exception:
        pass
    try:
        from hermes_cli.plugins_discovery import plugin_discovery_suppressed

        if plugin_discovery_suppressed():
            return True
    except Exception:
        pass
    return False


def get_runtime_extension_module() -> Optional[Any]:
    """Return the optional process-level runtime extension module if installed, else ``None``.

    Checks ``HERMES_BOOTSTRAP_MODULE`` first, then optional ``plugins.runtime``.
    A broken installed module raises so policy hooks are never silently dropped.
    """
    if _bootstrap_suppressed():
        return None
    configured = (os.environ.get("HERMES_BOOTSTRAP_MODULE") or "").strip()
    if configured:
        module = _resolve_optional_module(configured)
        if module is None:
            raise ModuleNotFoundError("Configured bootstrap module was not found", name=configured)
        if not callable(getattr(module, "install_neutral_hooks", None)):
            raise RuntimeError("Configured bootstrap module has no install_neutral_hooks callable")
        return module
    return _resolve_optional_module("plugins.runtime")


def run_bootstrap_hooks(*, bootstrap_only: bool = False, strict: bool = False) -> None:
    """Invoke the optional runtime bootstrap installer and any registered bootstrap hooks.

    When *strict* is True, errors from an installed bootstrap module or registered hook
    propagate so fail-closed startup/turn policies cannot be bypassed silently.
    When *strict* is False, errors are logged and isolated.
    """
    if _bootstrap_suppressed():
        return
    try:
        mod = get_runtime_extension_module()
    except Exception:
        if strict:
            raise
        logger.warning("Failed to load runtime bootstrap module", exc_info=True)
        mod = None

    if mod is not None:
        installer = getattr(mod, "install_neutral_hooks", None)
        if callable(installer):
            try:
                installer(bootstrap_only=bootstrap_only, strict=strict)
            except Exception:
                if strict:
                    raise
                logger.warning("Runtime bootstrap hook installer failed", exc_info=True)

    with _LOCK:
        hooks = tuple(_BOOTSTRAP_HOOKS)
    for hook in hooks:
        try:
            hook(bootstrap_only=bootstrap_only, strict=strict)
        except Exception:
            if strict:
                raise
            logger.warning("Registered bootstrap hook failed", exc_info=True)
