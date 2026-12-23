"""Regression test: Hermes Mobile connector must NOT be default-enabled in plugin-catalog."""

from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[2]
CATALOG_DIR = REPO / "plugin-catalog"


def test_hermes_mobile_app_connector_is_not_default_enabled():
    manifest = CATALOG_DIR / "hermes-mobile-app-connector.yaml"
    assert manifest.is_file(), "plugin-catalog/hermes-mobile-app-connector.yaml must exist"
    data = yaml.safe_load(manifest.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    assert data.get("name") == "hermes-mobile-app-connector"
    assert not data.get("default"), (
        "hermes-mobile-app-connector must not be default-enabled on fresh or upgraded homes"
    )


def test_no_catalog_entry_default_enables_mobile_connector():
    for entry in sorted(CATALOG_DIR.glob("*.yaml")):
        data = yaml.safe_load(entry.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            continue
        name = str(data.get("name") or entry.stem).lower()
        if "mobile" in name or "hermes-mobile-app-connector" in str(data.get("subdir") or "").lower():
            assert not data.get("default"), f"{entry.name} must not set default={data.get('default')!r}"
