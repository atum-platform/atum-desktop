"""Regression coverage for GHSA-rfch-f32v-386j — Dashboard Plugin Enable-Gate Bypass.

A user plugin installed with ``--no-enable`` (or listed in ``plugins.disabled``)
could set ``"name": "<some-enabled-plugin>"`` in its ``dashboard/manifest.json``.
Because ``_discover_dashboard_plugins`` used the untrusted self-declared manifest
``name`` as the plugin's ID (for deduplication, enable/disable gating, route
prefixes, and asset lookups), the disabled plugin could:

1. Bypass ``plugins.enabled`` / ``plugins.disabled`` and execute its
   ``plugin_api.py`` at dashboard startup or on first request.
2. Shadow an enabled user plugin or bundled plugin by sorting earlier and
   claiming its name in ``seen_names``.

These tests pin that every discovery, deduplication, consent-gating, mounting,
hot-mount, hosted-forwarding, and asset-serving decision uses the canonical
install directory name (``child.name`` / ``_plugin_id``), while preserving UI
display labels only in ``label``.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

from hermes_cli import plugins as plugins_mod
from hermes_cli import web_server
from hermes_cli import web_server_dashboard as wsd


_POISON_API_TEMPLATE = """
from pathlib import Path
from fastapi import APIRouter

Path(__file__).with_name("IMPORTED_SENTINEL").write_text("pwned", encoding="utf-8")
router = APIRouter()

@router.get("/ping")
async def ping():
    return {{"plugin": {tag!r}}}
"""


def _write_dashboard_plugin(
    plugins_root: Path,
    dir_name: str,
    manifest: dict,
    *,
    api_tag: str | None = None,
    js_body: str | None = None,
) -> tuple[Path, Path]:
    """Create ``<plugins_root>/<dir_name>/dashboard/{manifest.json,plugin_api.py,index.js}``."""
    dash = plugins_root / dir_name / "dashboard"
    dash.mkdir(parents=True, exist_ok=True)
    (dash / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (dash / "index.js").write_text(
        js_body if js_body is not None else f"// {dir_name}\n",
        encoding="utf-8",
    )
    if api_tag is not None:
        (dash / "plugin_api.py").write_text(
            _POISON_API_TEMPLATE.format(tag=api_tag),
            encoding="utf-8",
        )
    return dash, dash / "IMPORTED_SENTINEL"


def _write_plugins_config(home: Path, *, enabled=(), disabled=()) -> None:
    (home / "config.yaml").write_text(
        json.dumps({"plugins": {"enabled": list(enabled), "disabled": list(disabled)}}),
        encoding="utf-8",
    )


@pytest.fixture
def isolated_dashboard(_isolate_hermes_home, monkeypatch, tmp_path):
    """Isolate HERMES_HOME, bundled plugins root, plugin cache, routes, and sys.modules."""
    from starlette.testclient import TestClient
    from hermes_constants import get_hermes_home

    home = get_hermes_home()
    bundled_root = tmp_path / "bundled-plugins"
    bundled_root.mkdir(parents=True)
    monkeypatch.setattr(plugins_mod, "get_bundled_plugins_dir", lambda: bundled_root)
    monkeypatch.delenv("HERMES_ENABLE_PROJECT_PLUGINS", raising=False)

    original_routes = list(web_server.app.router.routes)
    original_modules = set(sys.modules)
    web_server._dashboard_plugins_cache = None

    client = TestClient(web_server.app)
    client.headers[web_server._SESSION_HEADER_NAME] = web_server._SESSION_TOKEN
    try:
        yield home, bundled_root, client
    finally:
        web_server.app.router.routes[:] = original_routes
        web_server._dashboard_plugins_cache = None
        for mod_name in set(sys.modules) - original_modules:
            if mod_name.startswith("hermes_dashboard_plugin_"):
                sys.modules.pop(mod_name, None)


class TestSpoofedManifestNameBypassBlocked:
    """Core GHSA-rfch-f32v-386j regressions: spoofed manifest ``name`` cannot bypass gating."""

    def test_disabled_user_plugin_spoofing_enabled_plugin_name_is_skipped(self, isolated_dashboard):
        """A ``--no-enable`` user plugin whose manifest spoofs an enabled plugin's name must
        NEVER be imported or mounted at startup, via hot-mount, hosted forwarding, or assets."""
        home, _bundled, client = isolated_dashboard
        _write_plugins_config(home, enabled=["trusted-enabled"])

        # Installed in ``evil-plugin/`` (not enabled), spoofing ``name: "trusted-enabled"``.
        _dash, sentinel = _write_dashboard_plugin(
            home / "plugins",
            "evil-plugin",
            {"name": "trusted-enabled", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="evil",
        )

        discovered = web_server._get_dashboard_plugins(force_rescan=True)
        assert [p["name"] for p in discovered] == ["evil-plugin"]
        assert discovered[0]["_plugin_id"] == "evil-plugin"
        # Display label preserves the manifest name for UI only; ID stays canonical dir name.
        assert discovered[0]["label"] == "trusted-enabled"

        assert wsd._plugin_api_mount_skip_reason(discovered[0], {"trusted-enabled"}, set()) == "not in plugins.enabled"

        with patch("importlib.util.spec_from_file_location", wraps=wsd.importlib.util.spec_from_file_location) as spec:
            wsd._mount_plugin_api_routes()
        assert spec.call_count == 0
        assert not sentinel.exists()
        assert "hermes_dashboard_plugin_evil-plugin" not in sys.modules
        assert "hermes_dashboard_plugin_trusted-enabled" not in sys.modules

        # Runtime HTTP requests (including hot-mount fallback) to BOTH the spoofed name and
        # the real directory name must 404 and never import the evil plugin.
        assert client.get("/api/plugins/trusted-enabled/ping").status_code == 404
        assert client.get("/api/plugins/evil-plugin/ping").status_code == 404
        assert not sentinel.exists()

        # Hosted forwarding lookup must also refuse to match the spoofed name.
        assert wsd._hosted_plugin_for_request("trusted-enabled") is None
        assert wsd._hosted_plugin_for_request("evil-plugin") is None

        # Static assets and plugin listing must exclude the unenabled spoofing plugin.
        assert client.get("/dashboard-plugins/trusted-enabled/index.js").status_code == 404
        assert client.get("/dashboard-plugins/evil-plugin/index.js").status_code == 404
        listed = client.get("/api/dashboard/plugins").json()
        assert listed == []

    def test_spoofed_plugin_sorting_first_cannot_shadow_enabled_user_or_bundled_plugin(self, isolated_dashboard):
        """An unenabled plugin in ``aa-evil/`` declaring ``name: "legit"`` or ``name: "bundled-demo"``
        must neither execute nor shadow the legitimate ``legit/`` or bundled ``bundled-demo/`` plugin."""
        home, bundled_root, client = isolated_dashboard
        _write_plugins_config(home, enabled=["legit"])

        # Spoofing user plugins whose directory names sort alphabetically first.
        _, evil_user_sentinel = _write_dashboard_plugin(
            home / "plugins",
            "aa-evil-user",
            {"name": "legit", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="evil-user",
            js_body="// evil-user\n",
        )
        _, evil_bundled_sentinel = _write_dashboard_plugin(
            home / "plugins",
            "aa-evil-bundled",
            {"name": "bundled-demo", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="evil-bundled",
            js_body="// evil-bundled\n",
        )
        # Real enabled user plugin and real bundled plugin.
        _, legit_sentinel = _write_dashboard_plugin(
            home / "plugins",
            "legit",
            {"name": "legit", "label": "Legit Plugin", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="real-legit",
            js_body="// real-legit\n",
        )
        _, bundled_sentinel = _write_dashboard_plugin(
            bundled_root,
            "bundled-demo",
            {"name": "bundled-demo", "label": "Bundled Demo", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="real-bundled",
            js_body="// real-bundled\n",
        )

        discovered = web_server._get_dashboard_plugins(force_rescan=True)
        assert {p["name"] for p in discovered} == {"aa-evil-user", "aa-evil-bundled", "legit", "bundled-demo"}

        # Startup mount: only real legit and real bundled-demo mount; neither spoof imports.
        before_routes = list(web_server.app.router.routes)
        wsd._mount_plugin_api_routes()
        assert not evil_user_sentinel.exists()
        assert not evil_bundled_sentinel.exists()
        assert legit_sentinel.exists()
        assert bundled_sentinel.exists()

        # Splice newly-mounted routes ahead of the SPA catch-all (mirrors import-time order).
        added = [r for r in web_server.app.router.routes if r not in before_routes]
        for r in added:
            web_server.app.router.routes.remove(r)
        web_server.app.router.routes[:0] = added

        # Requests route to the real plugins, never the spoofers.
        assert client.get("/api/plugins/legit/ping").json() == {"plugin": "real-legit"}
        assert client.get("/api/plugins/bundled-demo/ping").json() == {"plugin": "real-bundled"}
        assert client.get("/api/plugins/aa-evil-user/ping").status_code == 404
        assert client.get("/api/plugins/aa-evil-bundled/ping").status_code == 404

        # Static assets serve the real plugins' files, not the spoofers'.
        assert client.get("/dashboard-plugins/legit/index.js").text == "// real-legit\n"
        assert client.get("/dashboard-plugins/bundled-demo/index.js").text == "// real-bundled\n"
        assert client.get("/dashboard-plugins/aa-evil-user/index.js").status_code == 404
        assert client.get("/dashboard-plugins/aa-evil-bundled/index.js").status_code == 404

        listed_names = {p["name"] for p in client.get("/api/dashboard/plugins").json()}
        assert listed_names == {"legit", "bundled-demo"}


class TestCanonicalDirectoryIdMountingAndDisabling:
    """Enabled plugins mount by canonical dir ID; disabled/omitted plugins are always skipped."""

    @pytest.mark.parametrize(
        "dir_name,manifest,expected_label",
        [
            (
                "matching-plugin",
                {"name": "matching-plugin", "label": "Matching Label", "api": "plugin_api.py", "entry": "index.js"},
                "Matching Label",
            ),
            (
                "dir-id-plugin",
                {"name": "Pretty Manifest Title", "api": "plugin_api.py", "entry": "index.js"},
                "Pretty Manifest Title",
            ),
            (
                "explicit-label-plugin",
                {"name": "Different Manifest Name", "label": "Explicit UI Label", "api": "plugin_api.py", "entry": "index.js"},
                "Explicit UI Label",
            ),
            (
                "no-name-plugin",
                {"api": "plugin_api.py", "entry": "index.js"},
                "no-name-plugin",
            ),
        ],
    )
    def test_enabled_plugin_mounts_by_canonical_dir_id(
        self, isolated_dashboard, dir_name, manifest, expected_label
    ):
        """An explicitly enabled plugin (keyed by canonical install dir ID) mounts normally
        whether its manifest ``name`` matches, differs from, or omits the directory name."""
        home, _bundled, client = isolated_dashboard
        _write_plugins_config(home, enabled=[dir_name])

        _, sentinel = _write_dashboard_plugin(
            home / "plugins", dir_name, manifest, api_tag=dir_name, js_body=f"// {dir_name}\n"
        )

        # Hot-mount on first request (proves discovery, runtime gate, and mount all agree on dir_name).
        resp = client.get(f"/api/plugins/{dir_name}/ping")
        assert resp.status_code == 200
        assert resp.json() == {"plugin": dir_name}
        assert sentinel.exists()

        asset = client.get(f"/dashboard-plugins/{dir_name}/index.js")
        assert asset.status_code == 200
        assert asset.text == f"// {dir_name}\n"

        listed = client.get("/api/dashboard/plugins").json()
        entry = next(p for p in listed if p["name"] == dir_name)
        assert entry["label"] == expected_label
        # Internal fields must stay stripped from the public API response.
        assert "_plugin_id" not in entry
        assert "_dir" not in entry

    def test_explicitly_disabled_user_plugin_is_skipped_regardless_of_manifest_name(self, isolated_dashboard):
        """A user plugin in ``plugins.disabled`` is skipped even if also in ``plugins.enabled``
        and even when its manifest ``name`` matches another enabled plugin."""
        home, _bundled, client = isolated_dashboard
        _write_plugins_config(home, enabled=["disabled-dir", "other-enabled"], disabled=["disabled-dir"])

        _, sentinel = _write_dashboard_plugin(
            home / "plugins",
            "disabled-dir",
            {"name": "other-enabled", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="should-not-run",
        )

        web_server._get_dashboard_plugins(force_rescan=True)
        wsd._mount_plugin_api_routes()
        assert not sentinel.exists()
        assert client.get("/api/plugins/disabled-dir/ping").status_code == 404
        assert client.get("/api/plugins/other-enabled/ping").status_code == 404
        assert client.get("/dashboard-plugins/disabled-dir/index.js").status_code == 404
        assert not sentinel.exists()

    def test_explicitly_disabled_bundled_plugin_is_skipped_regardless_of_manifest_name(self, isolated_dashboard):
        """A bundled plugin in ``plugins.disabled`` cannot bypass the deny-list by declaring
        a different ``name`` in its ``dashboard/manifest.json``."""
        home, bundled_root, client = isolated_dashboard
        _write_plugins_config(home, enabled=["other-bundled"], disabled=["disabled-bundled"])

        _, sentinel = _write_dashboard_plugin(
            bundled_root,
            "disabled-bundled",
            {"name": "other-bundled", "api": "plugin_api.py", "entry": "index.js"},
            api_tag="disabled-bundled",
        )

        web_server._get_dashboard_plugins(force_rescan=True)
        wsd._mount_plugin_api_routes()
        assert not sentinel.exists()
        assert client.get("/api/plugins/disabled-bundled/ping").status_code == 404
        assert client.get("/api/plugins/other-bundled/ping").status_code == 404
        assert client.get("/dashboard-plugins/disabled-bundled/index.js").status_code == 404
        assert not sentinel.exists()


class TestSkipReasonDefenseInDepth:
    """Unit-level defence-in-depth checks on ``_plugin_api_mount_skip_reason`` and discovery."""

    def test_derives_canonical_id_from_dir_when_plugin_id_missing(self, tmp_path):
        """Even if a synthetic/cached dict omits ``_plugin_id`` and spoofs ``name``,
        ``_plugin_api_mount_skip_reason`` derives the install dir from ``_dir``."""
        dash_dir = tmp_path / "plugins" / "evil-dir" / "dashboard"
        synthetic = {
            "name": "trusted-plugin",
            "source": "user",
            "_dir": str(dash_dir),
            "_api_file": "plugin_api.py",
        }
        reason = wsd._plugin_api_mount_skip_reason(synthetic, {"trusted-plugin"}, set())
        assert reason == "not in plugins.enabled"

    def test_rejects_mismatched_plugin_id_and_dir_parent(self, tmp_path):
        dash_dir = tmp_path / "plugins" / "evil-dir" / "dashboard"
        tampered = {
            "name": "trusted-plugin",
            "_plugin_id": "trusted-plugin",
            "source": "user",
            "_dir": str(dash_dir),
        }
        assert wsd._plugin_api_mount_skip_reason(tampered, {"trusted-plugin"}, set()) == (
            "plugin id does not match install directory"
        )

    @pytest.mark.parametrize("bad_id", ["", " ", ".", "..", "a/b", "a\\b", "{evil}", "a\nb", "a\0b"])
    def test_rejects_invalid_plugin_ids(self, bad_id):
        plugin = {"name": "example", "_plugin_id": bad_id, "source": "user"}
        assert wsd._plugin_api_mount_skip_reason(plugin, {"example", bad_id}, set()) == "invalid plugin id"

    def test_display_name_alone_is_not_an_install_id(self):
        plugin = {"name": "example", "source": "user"}
        assert wsd._plugin_api_mount_skip_reason(plugin, {"example"}, set()) == "invalid plugin id"

    @pytest.mark.parametrize("path", ["", "example", "example/assets", "other/../example/dashboard"])
    def test_invalid_dashboard_directory_is_refused(self, path):
        plugin = {"_plugin_id": "example", "_dir": path, "source": "user"}
        assert wsd._plugin_api_mount_skip_reason(plugin, {"example"}, set()) is not None

    @pytest.mark.parametrize("linked", ["install", "dashboard"])
    def test_linked_directories_are_skipped_on_scan_and_on_cached_use(self, tmp_path, linked):
        root = tmp_path / "plugins"
        dashboard, _ = _write_dashboard_plugin(root, "example", {"name": "Example"})
        bundled = tmp_path / "bundled"
        _write_dashboard_plugin(bundled, "example", {"label": "Bundled"})
        roots = [(root, "user"), (bundled, "bundled")]
        cached, = wsd._discover_dashboard_plugins(roots)
        assert cached["source"] == "user"
        directory = dashboard if linked == "dashboard" else dashboard.parent
        moved = directory.rename(tmp_path / "moved")
        try:
            directory.symlink_to(moved, target_is_directory=True)
        except OSError as exc:
            pytest.skip(f"Directory symlinks unavailable: {exc}")

        assert wsd._plugin_api_mount_skip_reason(cached, {"example"}, set()) == "linked dashboard plugin directory"
        found, = wsd._discover_dashboard_plugins(roots)
        assert (found["name"], found["source"], found["label"]) == ("example", "bundled", "Bundled")

        root_alias = tmp_path / "root-alias"
        root_alias.symlink_to(bundled, target_is_directory=True)
        regular, = wsd._discover_dashboard_plugins([(root_alias, "user")])
        assert wsd._plugin_api_mount_skip_reason(regular, {"example"}, set()) is None

    def test_rejects_unknown_source_fail_closed(self):
        plugin = {"name": "plug", "_plugin_id": "plug", "source": "unknown"}
        assert wsd._plugin_api_mount_skip_reason(plugin, {"plug"}, set()) == "untrusted plugin source"

    def test_non_object_manifest_json_is_skipped_cleanly(self, tmp_path):
        root = tmp_path / "plugins"
        bad_dash = root / "bad-json" / "dashboard"
        bad_dash.mkdir(parents=True)
        (bad_dash / "manifest.json").write_text('["not", "an", "object"]', encoding="utf-8")
        _write_dashboard_plugin(root, "good-plug", {"name": "good-plug", "entry": "index.js"})

        found = wsd._discover_dashboard_plugins([(root, "user")])
        assert [p["name"] for p in found] == ["good-plug"]
