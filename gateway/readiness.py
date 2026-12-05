"""Bounded, non-destructive readiness probes for authenticated health surfaces."""

from __future__ import annotations

import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any

from hermes_constants import get_hermes_home
from utils import load_yaml_file_readonly


_DISK_DEGRADED_PERCENT = 90.0
_CONNECTED_STATES = {"connected", "running", "ok"}
_WAL_GENERATION_LOST_CODE = "deleted_wal_generation"


def _check(status: str, detail: str | None = None, **extra: Any) -> dict[str, Any]:
    return {"status": status, **({"detail": detail} if detail else {}), **extra}


def _is_wal_generation_lost(home: Path, session_db: Any = None) -> bool:
    """Return True if *session_db* (for ``home/state.db``) or any live shared SessionDB for
    ``home/state.db`` has latched ``_db_wal_generation_lost``. Strictly read-only: never opens
    a handle."""
    target = (home / "state.db").expanduser().resolve(strict=False)
    if session_db is not None and bool(getattr(session_db, "_db_wal_generation_lost", False)):
        db_path = getattr(session_db, "db_path", None)
        if db_path is None:
            return True
        try:
            if Path(db_path).expanduser().resolve(strict=False) == target:
                return True
        except OSError:
            pass
    try:
        from hermes_state_registry import live_shared_session_dbs
        for db in live_shared_session_dbs():
            if not bool(getattr(db, "_db_wal_generation_lost", False)):
                continue
            db_path = getattr(db, "db_path", None)
            if db_path is None:
                continue
            if Path(db_path).expanduser().resolve(strict=False) == target:
                return True
    except Exception:
        pass
    return False


def _probe_state_db(home: Path, *, wal_generation_lost: bool = False) -> dict[str, Any]:
    """Read-only schema probe plus the process-wide corruption latch (``hermes_state_health``)
    and sticky WAL-generation-loss latch (``SessionDB._db_wal_generation_lost``).

    The schema read only catches an unreadable header or schema; damage deeper in the file
    surfaces when a reader or writer touches it, and those publish into the latch. Reporting
    the latch here is what makes readiness and ``/api/status`` agree with the session list
    (#72046). ``detail="corrupt"`` is the one reason string consumers key off."""
    from hermes_state_health import STORAGE_CORRUPT, note_storage_error, storage_state

    path = home / "state.db"
    if storage_state(path) == STORAGE_CORRUPT:
        return _check("degraded", STORAGE_CORRUPT)
    if wal_generation_lost:
        return _check("degraded", _WAL_GENERATION_LOST_CODE)
    if not path.exists():
        return _check("ok", "not initialized")
    try:
        # Read-only schema query: catches unreadable/corrupt DBs without competing with
        # writers. ``closing`` is required — sqlite3's context manager only commits/rolls
        # back, never closes, so a bare ``with connect()`` leaks a connection per poll.
        with closing(sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True, timeout=1.0)) as conn:
            # A readiness probe must never compete with normal state writers. See #69567, #69678.
            conn.execute("PRAGMA query_only = ON")
            conn.execute("SELECT name FROM sqlite_master LIMIT 1").fetchone()
        return _check("ok")
    except Exception as exc:
        if note_storage_error(path, exc):
            return _check("degraded", STORAGE_CORRUPT)
        return _check("degraded", type(exc).__name__)


def _probe_config(home: Path) -> dict[str, Any]:
    path = home / "config.yaml"
    if not path.exists():
        return _check("ok", "using defaults")
    try:
        raw = load_yaml_file_readonly(path)
    except Exception as exc:
        return _check("degraded", f"invalid config ({type(exc).__name__})")
    return _check("ok") if raw is None or isinstance(raw, dict) else _check("degraded", "top level is not a mapping")


def _probe_disk(home: Path) -> dict[str, Any]:
    try:
        usage = shutil.disk_usage(home)
    except Exception as exc:
        return _check("degraded", type(exc).__name__)
    used_pct = round((usage.used / usage.total) * 100, 1) if usage.total else 0.0
    return _check("degraded" if used_pct >= _DISK_DEGRADED_PERCENT else "ok", used_percent=used_pct, free_bytes=usage.free)


def _probe_gateway(runtime_status: dict[str, Any]) -> dict[str, Any]:
    state = str(runtime_status.get("gateway_state") or "unknown")
    platforms = runtime_status.get("platforms")
    platforms = platforms if isinstance(platforms, dict) else {}
    connected = sum(
        isinstance(v, dict) and str(v.get("state") or v.get("status") or "").lower() in _CONNECTED_STATES
        for v in platforms.values()
    )
    attention = any(isinstance(v, dict) and v.get("needs_attention") for v in platforms.values())
    return _check("ok" if state in {"running", "draining"} and not attention else "degraded", state=state,
                  connected_platforms=connected, platforms=len(platforms))


def _probe_session_store(runtime_status: dict[str, Any], state_db_probe: dict[str, Any]) -> dict[str, Any]:
    """Report the running gateway cache state, not an independent reopen.  A corrupt or
    WAL-halted store is unavailable whatever the cache says: an open handle on a damaged
    or split-WAL file is not a working one."""
    if state_db_probe.get("detail") == "corrupt":
        return _check("unavailable", "corrupt")
    if state_db_probe.get("detail") == _WAL_GENERATION_LOST_CODE:
        return _check("unavailable", _WAL_GENERATION_LOST_CODE)
    runtime_store = runtime_status.get("session_store")
    state = str(runtime_store.get("status") or "unknown") if isinstance(runtime_store, dict) else ""
    if state in {"ok", "unavailable", "retrying"}:
        return _check(state)
    # Older gateways publish no cache state: fall back to the state_db probe.
    return _check("ok" if state_db_probe.get("status") == "ok" else "unavailable")


def _recovery_health(runtime, home, *, skip_db_probe: bool = False):
    """Attention never requests a process restart. Pauses follow canonical admission state."""
    platforms = runtime.get('platforms') or {}
    pauses, wedge, alert = [], None, None
    unknown = None
    if not skip_db_probe and (home / 'state.db').exists():
        try:
            with closing(sqlite3.connect(f"file:{(home / 'state.db').as_posix()}?mode=ro", uri=True, timeout=1)) as conn:
                unknown = dict(conn.execute(
                    "SELECT admission_id,target_session_id FROM session_admissions WHERE status='unknown'"))
        except sqlite3.Error:
            pass
    healthy = runtime.get('gateway_state') in {'running', 'draining'}
    for key, value in platforms.items():
        if not isinstance(value, dict):
            continue
        metrics = value.get('metrics') or {}
        if metrics.get('process_healthy') is False:
            healthy = False
        if str(key).startswith('recovery:') and value.get('state') == 'paused':
            aid = metrics.get('admission_id')
            # A /discard or successful resolution removes the pause even if no status
            # writer has run since. Do not expose admission payloads in readiness.
            if unknown is not None and aid not in unknown:
                continue
            pauses.append({'code': 'restart_loop', 'since': value.get('retrying_since') or value.get('updated_at'),
                           **({'conversation': metrics['conversation']} if metrics.get('conversation') else {})})
        wedge = wedge or metrics.get('wedge')
        alert = alert or metrics.get('alert')
    return dict(process_healthy=healthy, paused_conversations=len(set(unknown.values())) if unknown is not None else len(pauses), wedge=wedge,
                alert=pauses[0] if pauses else alert)


def collect_runtime_readiness(
    *, configured_model: str, runtime_status: dict[str, Any] | None, active_api_runs: int = 0,
    process_completion_queue_depth: int = 0, active_delegations: int = 0,
    open_operations: int | None = None, session_db: Any = None,
) -> dict[str, Any]:
    """Bounded readiness diagnostics, no runtime mutation.  Even authenticated, probes
    expose status and counts only: never config values, credentials, paths, payloads."""
    home = get_hermes_home()
    runtime = runtime_status if isinstance(runtime_status, dict) else {}
    wal_generation_lost = _is_wal_generation_lost(home, session_db)
    state_db_probe = _probe_state_db(home, wal_generation_lost=wal_generation_lost)
    from hermes_cli.turn_admission import admission_readiness

    checks = {
        "turn_admission": admission_readiness(),
        "state_db": state_db_probe,
        "session_store": _probe_session_store(runtime, state_db_probe),
        "config": _probe_config(home),
        "model": _check("ok" if str(configured_model or "").strip() else "degraded"),
        "disk": _probe_disk(home),
        "gateway": _probe_gateway(runtime),
        "background_queues": _check(
            "ok", active_api_runs=max(0, int(active_api_runs)),
            process_completions=max(0, int(process_completion_queue_depth)),
            active_delegations=max(0, int(active_delegations)),
        ),
    }
    from hermes_cli.config_home import home_initialization_failed
    # The container healthcheck may be a separate process, so also inspect the
    # home permissions there. No files are created and no config fallback runs.
    storage_paths = [home] + [home / name for name in ("sessions", "logs", "cron", "memories")
                             if (home / name).exists() or (home / name).is_symlink()]
    checks["home_storage"] = _check("ok" if all(
        path.is_dir() and os.access(path, os.W_OK | os.X_OK) for path in storage_paths
    ) else "unavailable")
    health = _recovery_health(
        runtime, home,
        skip_db_probe=wal_generation_lost or state_db_probe.get("detail") == "corrupt",
    )
    platforms = runtime.get("platforms") or {}
    if (checks["home_storage"]["status"] != "ok"
            or home_initialization_failed(home)
            or checks["state_db"]["status"] != "ok"
            or checks["session_store"]["status"] != "ok"
            or wal_generation_lost
            or any(isinstance(v, dict) and v.get("error_code") == "adapter_unavailable"
                   for v in platforms.values())):
        health["process_healthy"] = False
    if wal_generation_lost:
        health["alert"] = {"code": _WAL_GENERATION_LOST_CODE}
    from gateway.control_socket import query_gateway_control
    import time
    sleep = dict(idle=False, idle_since=None, observed_at=time.time(),
                 next_cron_due=None, probes_complete=False)
    try:
        reply = query_gateway_control(home, 'sleep-readiness', params={'open_operations': open_operations})
        if isinstance(reply, dict) and set(sleep) <= reply.keys():
            sleep = reply
    except Exception:
        pass
    if not health['process_healthy'] or active_api_runs or process_completion_queue_depth or active_delegations:
        sleep.update(idle=False, idle_since=None)
    return {"status": "ok" if all(c.get("status") == "ok" for c in checks.values()) else "degraded", "checks": checks,
            **health, 'sleep': sleep}


__all__ = ["collect_runtime_readiness"]
