from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path
from types import SimpleNamespace

from gateway.readiness import collect_runtime_readiness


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

    result = collect_runtime_readiness(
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

    result = collect_runtime_readiness(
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

    unavailable = collect_runtime_readiness(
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

    recovered = collect_runtime_readiness(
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
    healthy = collect_runtime_readiness(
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
    halted = collect_runtime_readiness(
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
        db_a._db_wal_generation_lost = True

        # Profile A omits session_db yet readiness automatically detects its halted live handle.
        monkeypatch.setenv("HERMES_HOME", str(home_a))
        res_a = collect_runtime_readiness(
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
        res_b = collect_runtime_readiness(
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


