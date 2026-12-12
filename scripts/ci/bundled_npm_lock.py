#!/usr/bin/env python3
"""Lockfiles for the npm trees Atum ships inside its pinned archives.

The CI OSV scan reads lockfiles, and a bundled npm has none: its dependencies
travel inside the npm package itself. Two bundled npms are reachable through a
bare ``npx`` (see docs/bundled-npm-tar-1212.md):

* ``hermes-pm-npm``: the npm that Hermes PM pins in ``pm/lock.json``. MCP stdio
  launches resolve ``npx`` through it (``tools/mcp_tool_config.py``).
* ``browser-runtime-npm``: the npm inside the Node archive pinned in
  ``apps/desktop/browser-runtime.json``. The desktop app stages it
  (``apps/desktop/scripts/stage-bundled-runtime.mjs``) and puts its ``bin`` on
  the assistant's PATH.

For each one this script downloads the pinned archive, checks its pinned
sha256, reads every ``node_modules/**/package.json`` straight out of the
archive (nothing is extracted to disk), and writes a lockfileVersion 3
``package-lock.json`` with npm itself at ``node_modules/npm``. Feed the output
to ``osv-scanner scan source --lockfile=<dir>/<name>/package-lock.json``.

Usage:

    python scripts/ci/bundled_npm_lock.py --out DIR [--cache DIR] [--repo-root .]

``--cache`` reuses archives already downloaded there (still sha256-checked).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import tarfile
import urllib.request
from dataclasses import dataclass
from pathlib import Path, PurePosixPath


@dataclass(frozen=True)
class BundledNpm:
    """One pinned archive and where npm's package root sits inside it."""

    name: str
    pin_source: str
    url: str
    sha256: str
    npm_prefix: str  # archive path of npm's package root, with trailing "/"


def bundled_npms(repo_root: Path) -> list[BundledNpm]:
    """Both bundled npms, read from the committed pins."""
    pm_npm = json.loads((repo_root / "pm" / "lock.json").read_text())["packages"]["npm"]
    pm_artifact = pm_npm["artifacts"]["any"]
    runtime = json.loads(
        (repo_root / "apps" / "desktop" / "browser-runtime.json").read_text()
    )["node"]
    return [
        BundledNpm(
            name="hermes-pm-npm",
            pin_source=f"pm/lock.json packages.npm {pm_npm['version']}",
            url=pm_artifact["url"],
            sha256=pm_artifact["sha256"],
            npm_prefix="package/",
        ),
        BundledNpm(
            name="browser-runtime-npm",
            pin_source=f"apps/desktop/browser-runtime.json node {runtime['version']}",
            url=runtime["url"],
            sha256=runtime["sha256"],
            npm_prefix=f"{runtime['root']}/lib/node_modules/npm/",
        ),
    ]


def package_location(relative: str) -> str | None:
    """``node_modules/a/node_modules/@s/b`` for ``node_modules/a/node_modules/@s/b/package.json``.

    None for any other package.json, such as the ``dist/esm/package.json``
    type markers that many packages ship."""
    parts = PurePosixPath(relative).parts
    if not parts or parts[-1] != "package.json":
        return None
    dirs = parts[:-1]
    i = 0
    while i < len(dirs):
        if dirs[i] != "node_modules" or i + 1 >= len(dirs):
            return None
        width = 2 if dirs[i + 1].startswith("@") else 1
        if i + width >= len(dirs):
            return None
        i += 1 + width
    return "/".join(dirs) or None


def lock_from_archive(archive: Path, npm_prefix: str, lock_name: str) -> dict:
    """lockfileVersion 3 document for the npm tree under *npm_prefix* in *archive*."""
    npm_manifest: dict | None = None
    packages: dict[str, dict] = {}
    with tarfile.open(archive, "r:*") as bundle:
        for member in bundle:
            if not member.isfile() or not member.name.startswith(npm_prefix):
                continue
            relative = member.name[len(npm_prefix) :]
            if relative == "package.json":
                npm_manifest = _manifest(bundle, member)
                continue
            location = package_location(relative)
            if location is None:
                continue
            manifest = _manifest(bundle, member)
            name, version = manifest.get("name"), manifest.get("version")
            if not isinstance(name, str) or not isinstance(version, str):
                continue
            entry = {"version": version}
            if name != location.rsplit("node_modules/", 1)[-1]:
                entry["name"] = name
            packages[f"node_modules/npm/{location}"] = entry
    if npm_manifest is None:
        raise SystemExit(f"{archive.name}: no npm package.json under {npm_prefix!r}")
    packages["node_modules/npm"] = {"version": npm_manifest["version"]}
    return {
        "name": lock_name,
        "lockfileVersion": 3,
        "requires": True,
        "packages": {"": {"name": lock_name}, **dict(sorted(packages.items()))},
    }


def _manifest(bundle: tarfile.TarFile, member: tarfile.TarInfo) -> dict:
    handle = bundle.extractfile(member)
    if handle is None:
        return {}
    try:
        return json.loads(handle.read().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_verified(item: BundledNpm, cache: Path) -> Path:
    """The pinned archive in *cache*, downloaded if absent; sha256 must match the pin."""
    cache.mkdir(parents=True, exist_ok=True)
    archive = cache / item.url.rsplit("/", 1)[-1]
    if not archive.is_file() or sha256_file(archive) != item.sha256:
        partial = archive.with_name(archive.name + ".partial")
        with (
            urllib.request.urlopen(item.url, timeout=300) as response,
            partial.open("wb") as out,
        ):
            shutil.copyfileobj(response, out)
        partial.replace(archive)
    actual = sha256_file(archive)
    if actual != item.sha256:
        raise SystemExit(
            f"{item.name}: {archive.name} sha256 {actual} does not match pin {item.sha256}"
        )
    return archive


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--out",
        type=Path,
        required=True,
        help="directory to write <name>/package-lock.json into",
    )
    parser.add_argument(
        "--cache",
        type=Path,
        help="archive download directory (default: <out>/.archives)",
    )
    parser.add_argument(
        "--repo-root", type=Path, default=Path(__file__).resolve().parents[2]
    )
    args = parser.parse_args(argv)
    cache = args.cache or args.out / ".archives"
    for item in bundled_npms(args.repo_root):
        archive = fetch_verified(item, cache)
        lock = lock_from_archive(archive, item.npm_prefix, item.name)
        target = args.out / item.name / "package-lock.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(lock, indent=2) + "\n")
        npm_version = lock["packages"]["node_modules/npm"]["version"]
        count = len(lock["packages"]) - 1
        print(
            f"{item.name}: npm {npm_version} from {item.pin_source} ({count} packages) -> {target}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
