from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path
from types import SimpleNamespace

from gateway.readiness import collect_process_health, collect_runtime_readiness


def _compare_health(**kwargs):
    """The lightweight probe must match all four recovery signals on real storage."""
    fast = collect_process_health(runtime_status=kwargs["runtime_status"], session_db=kwargs.get("session_db"))
    full = collect_runtime_readiness(**kwargs)
    assert fast == {key: full[key] for key in ("process_healthy", "paused_conversations", "wedge", "alert")}
    return full


def test_collect_runtime_readiness_reports_healthy_local_runtime(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    home.mkdir()
    (home / "config.yaml").write_text(
        "model:\n  provider: openrouter\n  model: test/model\n",
        encoding="utf-8",
    )
    with sqlite3.connect(home / "state.db") as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(
        "gateway.readiness.shutil.disk_usage",
        lambda _path: SimpleNamespace(total=100, used=20, free=80),
    )

    result = _compare_health(
        configured_model="test/model",
        runtime_status={
            "gateway_state": "running",
            "platforms": {"telegram": {"state": "connected"}},
            "updated_at": "2026-07-09T00:00:00Z",
        },
        active_api_runs=2,
    )

    assert result["status"] == "ok"
    assert result["checks"]["state_db"]["status"] == "ok"
    assert result["checks"]["session_store"]["status"] == "ok"
    assert result["checks"]["config"]["status"] == "ok"
    assert result["checks"]["model"]["status"] == "ok"
    assert result["checks"]["gateway"]["status"] == "ok"
    assert result["checks"]["background_queues"]["active_api_runs"] == 2
    assert result["checks"]["disk"]["status"] in {"ok", "degraded"}


def test_collect_runtime_readiness_degrades_on_invalid_config_and_stopped_gateway(
    tmp_path, monkeypatch
):
    home = tmp_path / ".hermes"
    home.mkdir()
    (home / "config.yaml").write_text("model: [unterminated", encoding="utf-8")
    monkeypatch.setenv("HERMES_HOME", str(home))

    result = _compare_health(
        configured_model="",
        runtime_status={"gateway_state": "stopped", "platforms": {}},
    )

    assert result["status"] == "degraded"
    assert result["checks"]["config"]["status"] == "degraded"
    assert result["checks"]["model"]["status"] == "degraded"
    assert result["checks"]["gateway"]["status"] == "degraded"
    # Readiness is diagnostic data, not an exception or a destructive repair.
    assert (home / "config.yaml").read_text(encoding="utf-8") == "model: [unterminated"


def test_readiness_uses_running_session_store_state_over_independent_probe(
    tmp_path, monkeypatch
):
    home = tmp_path / ".hermes"
    home.mkdir()
    with sqlite3.connect(home / "state.db") as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    monkeypatch.setenv("HERMES_HOME", str(home))

    unavailable = _compare_health(
        configured_model="test/model",
        runtime_status={
            "gateway_state": "running",
            "platforms": {},
            "session_store": {"status": "unavailable"},
        },
    )

    assert unavailable["checks"]["state_db"]["status"] == "ok"
    assert unavailable["checks"]["session_store"] == {"status": "unavailable"}
    assert unavailable["status"] == "degraded"

    recovered = _compare_health(
        configured_model="test/model",
        runtime_status={
            "gateway_state": "running",
            "platforms": {},
            "session_store": {"status": "ok"},
        },
    )
    assert recovered["checks"]["session_store"] == {"status": "ok"}


def test_readiness_surfaces_deleted_wal_generation_from_explicit_session_db(
    tmp_path, monkeypatch
):
    home = tmp_path / ".hermes"
    home.mkdir()
    with sqlite3.connect(home / "state.db") as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(
        "gateway.readiness.shutil.disk_usage",
        lambda _path: SimpleNamespace(total=100, used=20, free=80),
    )

    healthy_db = SimpleNamespace(_db_wal_generation_lost=False)
    healthy = _compare_health(
        configured_model="test/model",
        runtime_status={
            "gateway_state": "running",
            "platforms": {},
            "session_store": {"status": "ok"},
        },
        session_db=healthy_db,
    )
    assert healthy["status"] == "ok"
    assert healthy["process_healthy"] is True
    assert healthy["alert"] is None

    halted_db = SimpleNamespace(_db_wal_generation_lost=True)
    halted = _compare_health(
        configured_model="test/model",
        runtime_status={
            "gateway_state": "running",
            "platforms": {},
            "session_store": {"status": "ok"},
        },
        session_db=halted_db,
    )
    assert halted["status"] == "degraded"
    assert halted["process_healthy"] is False
    assert halted["alert"] == {"code": "deleted_wal_generation"}
    assert halted["checks"]["state_db"] == {
        "status": "degraded",
        "detail": "deleted_wal_generation",
    }
    assert halted["checks"]["session_store"] == {
        "status": "unavailable",
        "detail": "deleted_wal_generation",
    }
    assert halted["sleep"]["idle"] is False


def test_readiness_surfaces_deleted_wal_generation_from_shared_registry_scoped_to_home(
    tmp_path, monkeypatch
):
    from hermes_state_registry import acquire, release

    home_a = tmp_path / "profile_a"
    home_b = tmp_path / "profile_b"
    home_a.mkdir()
    home_b.mkdir()
    monkeypatch.setattr(
        "gateway.readiness.shutil.disk_usage",
        lambda _path: SimpleNamespace(total=100, used=20, free=80),
    )

    db_a = acquire(home_a / "state.db")
    db_b = acquire(home_b / "state.db")
    try:
        db_a._store._bound_store().holder()._db_wal_generation_lost = True

        # Profile A omits session_db yet readiness automatically detects its halted live handle.
        monkeypatch.setenv("HERMES_HOME", str(home_a))
        res_a = _compare_health(
            configured_model="test/model",
            runtime_status={
                "gateway_state": "running",
                "platforms": {},
                "session_store": {"status": "ok"},
            },
        )
        assert res_a["status"] == "degraded"
        assert res_a["process_healthy"] is False
        assert res_a["alert"] == {"code": "deleted_wal_generation"}

        # Profile B in the same process stays healthy.
        monkeypatch.setenv("HERMES_HOME", str(home_b))
        res_b = _compare_health(
            configured_model="test/model",
            runtime_status={
                "gateway_state": "running",
                "platforms": {},
                "session_store": {"status": "ok"},
            },
        )
        assert res_b["status"] == "ok"
        assert res_b["process_healthy"] is True
        assert res_b["alert"] is None
    finally:
        # Clear sticky flag before release so close() runs cleanly without capture requirements.
        db_a._db_wal_generation_lost = False
        release(db_b)
        release(db_a)


def test_readiness_ignores_explicit_session_db_from_other_profile(tmp_path, monkeypatch):
    """Sol R1 P2-1: explicit session_db with a db_path belonging to profile A must not poison
    readiness for profile B, while matching profile A still reports deleted_wal_generation."""
    home_a = tmp_path / "profile_a"
    home_b = tmp_path / "profile_b"
    home_a.mkdir()
    home_b.mkdir()
    with sqlite3.connect(home_a / "state.db") as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    with sqlite3.connect(home_b / "state.db") as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    monkeypatch.setattr(
        "gateway.readiness.shutil.disk_usage",
        lambda _path: SimpleNamespace(total=100, used=20, free=80),
    )

    latched_a = SimpleNamespace(_db_wal_generation_lost=True, db_path=home_a / "state.db")
    runtime = {
        "gateway_state": "running",
        "platforms": {},
        "session_store": {"status": "ok"},
    }

    monkeypatch.setenv("HERMES_HOME", str(home_b))
    res_b = _compare_health(
        configured_model="test/model",
        runtime_status=runtime,
        session_db=latched_a,
    )
    assert res_b["status"] == "ok"
    assert res_b["process_healthy"] is True
    assert res_b["alert"] is None

    monkeypatch.setenv("HERMES_HOME", str(home_a))
    res_a = _compare_health(
        configured_model="test/model",
        runtime_status=runtime,
        session_db=latched_a,
    )
    assert res_a["status"] == "degraded"
    assert res_a["process_healthy"] is False
    assert res_a["alert"] == {"code": "deleted_wal_generation"}


def test_readiness_opens_zero_sqlite_connections_when_wal_lost_or_corrupt_latched(
    tmp_path, monkeypatch
):
    """Sol R1 P2-2: when deleted_wal_generation or storage corruption is already latched,
    neither _probe_state_db nor _recovery_health opens state.db via sqlite3.connect."""
    from persistence.sqlite._state.health import mark_storage_corrupt, reset_storage_state

    home = tmp_path / ".hermes"
    home.mkdir()
    db_path = home / "state.db"
    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE probe (id INTEGER PRIMARY KEY)")
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(
        "gateway.readiness.shutil.disk_usage",
        lambda _path: SimpleNamespace(total=100, used=20, free=80),
    )

    connect_calls: list[tuple] = []

    def spy_connect(*args, **kwargs):
        connect_calls.append((args, kwargs))
        raise AssertionError("sqlite3.connect must not be called when storage halt is latched")

    monkeypatch.setattr("gateway.readiness.sqlite3.connect", spy_connect)
    runtime = {
        "gateway_state": "running",
        "platforms": {},
        "session_store": {"status": "ok"},
    }

    # 1) WAL generation lost latch
    halted_db = SimpleNamespace(_db_wal_generation_lost=True, db_path=db_path)
    wal_res = _compare_health(
        configured_model="test/model",
        runtime_status=runtime,
        session_db=halted_db,
    )
    assert wal_res["status"] == "degraded"
    assert wal_res["process_healthy"] is False
    assert wal_res["alert"] == {"code": "deleted_wal_generation"}
    assert connect_calls == []

    # 2) Structural corruption latch
    mark_storage_corrupt(db_path, "database disk image is malformed")
    try:
        corrupt_res = _compare_health(
            configured_model="test/model",
            runtime_status=runtime,
        )
        assert corrupt_res["status"] == "degraded"
        assert corrupt_res["process_healthy"] is False
        assert corrupt_res["checks"]["state_db"] == {"status": "degraded", "detail": "corrupt"}
        assert connect_calls == []
    finally:
        reset_storage_state(db_path)


def test_process_probe_does_not_need_plugins_config_or_control_socket(tmp_path, monkeypatch):
    import sys

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    for name in ("hermes_cli.turn_admission", "hermes_cli.plugins", "hermes_cli.config_backend",
                 "gateway.control_socket"):
        monkeypatch.setitem(sys.modules, name, None)
    result = collect_process_health(runtime_status={"gateway_state": "running"})
    assert result == {"process_healthy": True, "paused_conversations": 0, "wedge": None, "alert": None}


def test_process_reports_recovery_without_restarting_paused_conversations(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    runtime = {"gateway_state": "running", "platforms": {
        "recovery:test": {"state": "paused", "updated_at": 1, "metrics": {"admission_id": "a"}},
    }}
    with sqlite3.connect(tmp_path / "state.db") as conn:
        conn.execute("CREATE TABLE session_admissions (admission_id TEXT, target_session_id TEXT, status TEXT)")
        conn.execute("INSERT INTO session_admissions VALUES ('a', 'one', 'unknown')")
        conn.commit()
        paused = _compare_health(configured_model="test", runtime_status=runtime)
        assert paused["process_healthy"] is True
        assert paused["alert"] == {"code": "restart_loop", "since": 1}
        assert paused["paused_conversations"] == 1
        conn.execute("DELETE FROM session_admissions")
    resolved = _compare_health(configured_model="test", runtime_status=runtime)
    assert resolved["paused_conversations"] == 0
    assert resolved["alert"] is None


def test_process_probe_distinguishes_recovery_from_restart_conditions(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    for state in ("running", "draining", "suspended", "stopped", "startup_failed", "degraded", "unknown", None):
        full = _compare_health(configured_model="test", runtime_status={"gateway_state": state})
        assert full["process_healthy"] is (state in ("running", "draining"))

    for extra, healthy in (
        ({"platforms": {"test": {"error_code": "adapter_unavailable"}}}, False),
        ({"platforms": {"test": {"metrics": {"process_healthy": False}}}}, False),
        ({"platforms": {"test": {"metrics": "unknown"}}}, False),
        ({"platforms": ["invalid"]}, False),
        ({"platforms": []}, True),
        ({"session_store": {"status": "retrying"}}, False),
        ({"session_store": {"status": "unavailable"}}, False),
        ({"session_store": {"status": "legacy"}}, True),
        ({"unknown_field": "future"}, True),
    ):
        status = {"gateway_state": "running", **extra}
        full = _compare_health(configured_model="test", runtime_status=status)
        assert full["process_healthy"] is healthy, extra
