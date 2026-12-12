"""scripts/ci/bundled_npm_lock.py: lockfiles for the npm trees inside pinned archives, for OSV."""

import hashlib
import importlib.util
import io
import json
import sys
import tarfile
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location(
    "bundled_npm_lock", REPO / "scripts" / "ci" / "bundled_npm_lock.py"
)
bundled_npm_lock = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = bundled_npm_lock  # dataclasses resolve their module by name
_spec.loader.exec_module(bundled_npm_lock)


def _archive(path: Path, files: dict[str, object]) -> Path:
    with tarfile.open(path, "w:gz") as bundle:
        for name, content in files.items():
            data = (
                content if isinstance(content, str) else json.dumps(content)
            ).encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            bundle.addfile(info, io.BytesIO(data))
    return path


def _npm_tree(prefix: str) -> dict[str, object]:
    return {
        f"{prefix}package.json": {"name": "npm", "version": "11.21.3"},
        f"{prefix}lib/cli.js": "",
        f"{prefix}node_modules/tar/package.json": {"name": "tar", "version": "7.5.22"},
        f"{prefix}node_modules/tar/dist/esm/package.json": {"type": "module"},
        f"{prefix}node_modules/@npmcli/arborist/package.json": {
            "name": "@npmcli/arborist",
            "version": "9.1.0",
        },
        f"{prefix}node_modules/cacache/node_modules/tar/package.json": {
            "name": "tar",
            "version": "6.2.1",
        },
        f"{prefix}node_modules/@sigstore/core/node_modules/@scope/x/package.json": {
            "name": "@scope/x",
            "version": "1.0.0",
        },
        f"{prefix}node_modules/broken/package.json": "{not json",
        f"{prefix}node_modules/@scope/package.json": {
            "name": "not-a-package",
            "version": "0.0.0",
        },
        "elsewhere/node_modules/outside/package.json": {
            "name": "outside",
            "version": "1.0.0",
        },
    }


@pytest.mark.parametrize(
    ("relative", "location"),
    [
        ("node_modules/tar/package.json", "node_modules/tar"),
        ("node_modules/@npmcli/arborist/package.json", "node_modules/@npmcli/arborist"),
        (
            "node_modules/a/node_modules/@s/b/package.json",
            "node_modules/a/node_modules/@s/b",
        ),
        ("node_modules/tar/dist/esm/package.json", None),
        ("node_modules/@scope/package.json", None),
        ("node_modules/package.json", None),
        ("package.json", None),
        ("node_modules/tar/README.md", None),
    ],
)
def test_package_location_accepts_only_install_paths(relative, location):
    assert bundled_npm_lock.package_location(relative) == location


def test_lock_lists_every_installed_package_under_npm(tmp_path):
    prefix = "node-v26.15.0-darwin-arm64/lib/node_modules/npm/"
    archive = _archive(tmp_path / "node.tar.gz", _npm_tree(prefix))

    lock = bundled_npm_lock.lock_from_archive(archive, prefix, "browser-runtime-npm")

    assert lock["lockfileVersion"] == 3
    assert lock["packages"] == {
        "": {"name": "browser-runtime-npm"},
        "node_modules/npm": {"version": "11.21.3"},
        "node_modules/npm/node_modules/@npmcli/arborist": {"version": "9.1.0"},
        "node_modules/npm/node_modules/@sigstore/core/node_modules/@scope/x": {
            "version": "1.0.0"
        },
        "node_modules/npm/node_modules/cacache/node_modules/tar": {"version": "6.2.1"},
        "node_modules/npm/node_modules/tar": {"version": "7.5.22"},
    }


def test_archive_without_npm_is_an_error(tmp_path):
    archive = _archive(
        tmp_path / "x.tgz",
        {"package/node_modules/tar/package.json": {"name": "tar", "version": "1.0.0"}},
    )
    with pytest.raises(SystemExit, match="no npm package.json"):
        bundled_npm_lock.lock_from_archive(archive, "elsewhere/", "x")


def test_committed_pins_name_both_bundled_npms():
    items = {item.name: item for item in bundled_npm_lock.bundled_npms(REPO)}
    pm_npm = json.loads((REPO / "pm" / "lock.json").read_text())["packages"]["npm"]
    node = json.loads((REPO / "apps" / "desktop" / "browser-runtime.json").read_text())[
        "node"
    ]

    assert items["hermes-pm-npm"].url == pm_npm["artifacts"]["any"]["url"]
    assert items["hermes-pm-npm"].sha256 == pm_npm["artifacts"]["any"]["sha256"]
    assert items["hermes-pm-npm"].npm_prefix == "package/"
    assert items["browser-runtime-npm"].url == node["url"]
    assert items["browser-runtime-npm"].sha256 == node["sha256"]
    assert (
        items["browser-runtime-npm"].npm_prefix
        == f"{node['root']}/lib/node_modules/npm/"
    )


def test_fetch_verifies_the_pinned_sha256(tmp_path):
    (tmp_path / "src").mkdir()
    source = _archive(tmp_path / "src" / "npm-1.0.0.tgz", _npm_tree("package/"))
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    item = bundled_npm_lock.BundledNpm("t", "test", source.as_uri(), digest, "package/")

    cached = bundled_npm_lock.fetch_verified(item, tmp_path / "cache")
    assert cached.read_bytes() == source.read_bytes()

    # A cached file that no longer matches is replaced by a fresh download.
    cached.write_bytes(b"tampered")
    assert (
        bundled_npm_lock.fetch_verified(item, tmp_path / "cache").read_bytes()
        == source.read_bytes()
    )

    wrong = bundled_npm_lock.BundledNpm(
        "t", "test", source.as_uri(), "0" * 64, "package/"
    )
    with pytest.raises(SystemExit, match="does not match pin"):
        bundled_npm_lock.fetch_verified(wrong, tmp_path / "cache2")


def test_main_writes_one_lock_per_bundled_npm(tmp_path, monkeypatch):
    archive = _archive(tmp_path / "a.tgz", _npm_tree("package/"))
    items = [
        bundled_npm_lock.BundledNpm(n, "test", archive.as_uri(), "x", "package/")
        for n in ("one", "two")
    ]
    monkeypatch.setattr(bundled_npm_lock, "bundled_npms", lambda root: items)
    monkeypatch.setattr(bundled_npm_lock, "fetch_verified", lambda item, cache: archive)

    assert bundled_npm_lock.main(["--out", str(tmp_path / "out")]) == 0
    for name in ("one", "two"):
        lock = json.loads((tmp_path / "out" / name / "package-lock.json").read_text())
        assert lock["packages"]["node_modules/npm/node_modules/tar"] == {
            "version": "7.5.22"
        }
