#!/usr/bin/env python3
"""Lockfiles for the npm trees Atum ships inside its pinned archives.

The CI OSV scan reads lockfiles, and a bundled npm has none: its dependencies
travel inside the npm package itself. Three bundled npms run on users' Macs
(see docs/bundled-npm-tar-1212.md):

* ``hermes-pm-npm``: the npm that Hermes PM pins in ``pm/lock.json``. MCP stdio
  launches resolve ``npx`` through it (``tools/mcp_tool_config.py``).
* ``hermes-pm-node-npm``: the npm inside the Node archive that Hermes PM pins in
  ``pm/lock.json``. PM runs it to install the standalone npm above
  (``pm/packages.py`` ``Npm``), and it is the npm next to PM's ``node``.
* ``browser-runtime-npm``: the npm inside the Node archive pinned in
  ``apps/desktop/browser-runtime.json``. The desktop app stages it
  (``apps/desktop/scripts/stage-bundled-runtime.mjs``) and puts its ``bin`` on
  the assistant's PATH.

For each one this script downloads the pinned archive, checks its pinned
sha256, reads every ``node_modules/**/package.json`` straight out of the
archive (nothing is extracted to disk), and writes a lockfileVersion 3
``package-lock.json`` with npm itself at ``node_modules/npm``. Feed the output
to ``osv-scanner scan source --lockfile=<dir>/<name>/package-lock.json``.

It fails rather than write a partial inventory: an unreadable or nameless
manifest, or a bundled dependency of npm missing from the tree, is an error.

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

# PM pins one Node archive per platform; npm is pure JavaScript, so every one
# carries the same npm tree. Scan the shipped Mac platform's.
PM_NODE_PLATFORM = "darwin-arm64"


@dataclass(frozen=True)
class BundledNpm:
    """One pinned archive and where npm's package root sits inside it."""

    name: str
    pin_source: str
    url: str
    sha256: str
    npm_prefix: str  # archive path of npm's package root, with trailing "/"


def _archive_root(url: str) -> str:
    """``node-v26.12.1-darwin-arm64`` for ``.../node-v26.12.1-darwin-arm64.tar.xz``."""
    name = url.rsplit("/", 1)[-1]
    for suffix in (".tar.gz", ".tar.xz", ".tgz"):
        if name.endswith(suffix):
            return name[: -len(suffix)]
    raise SystemExit(f"unsupported Node archive {name!r}")


def bundled_npms(repo_root: Path) -> list[BundledNpm]:
    """Every bundled npm, read from the committed pins."""
    pm = json.loads((repo_root / "pm" / "lock.json").read_text(encoding="utf-8-sig"))[
        "packages"
    ]
    pm_npm = pm["npm"]
    pm_artifact = pm_npm["artifacts"]["any"]
    pm_node = pm["node"]
    pm_node_artifact = pm_node["artifacts"][PM_NODE_PLATFORM]
    runtime = json.loads(
        (repo_root / "apps" / "desktop" / "browser-runtime.json").read_text(
            encoding="utf-8-sig"
        )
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
            name="hermes-pm-node-npm",
            pin_source=f"pm/lock.json packages.node {pm_node['version']} {PM_NODE_PLATFORM}",
            url=pm_node_artifact["url"],
            sha256=pm_node_artifact["sha256"],
            npm_prefix=f"{_archive_root(pm_node_artifact['url'])}/lib/node_modules/npm/",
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
                npm_manifest = _manifest(bundle, member, archive)
                continue
            location = package_location(relative)
            if location is None:
                continue
            manifest = _manifest(bundle, member, archive)
            name, version = manifest.get("name"), manifest.get("version")
            if not isinstance(name, str) or not isinstance(version, str):
                raise SystemExit(
                    f"{archive.name}: {member.name} has no name/version; inventory incomplete"
                )
            entry = {"version": version}
            if name != location.rsplit("node_modules/", 1)[-1]:
                entry["name"] = name
            packages[f"node_modules/npm/{location}"] = entry
    if npm_manifest is None:
        raise SystemExit(f"{archive.name}: no npm package.json under {npm_prefix!r}")
    if npm_manifest.get("name") != "npm" or not isinstance(
        npm_manifest.get("version"), str
    ):
        raise SystemExit(f"{archive.name}: {npm_prefix}package.json is not npm's")
    # npm ships every dependency inside itself; each must be in the tree we read.
    bundled = npm_manifest.get("bundleDependencies") or list(
        npm_manifest.get("dependencies") or {}
    )
    if not bundled:
        raise SystemExit(f"{archive.name}: npm declares no bundled dependencies")
    missing = sorted(
        dep for dep in bundled if f"node_modules/npm/node_modules/{dep}" not in packages
    )
    if missing:
        raise SystemExit(
            f"{archive.name}: npm's bundled dependencies missing from the archive: {', '.join(missing)}"
        )
    packages["node_modules/npm"] = {"version": npm_manifest["version"]}
    return {
        "name": lock_name,
        "lockfileVersion": 3,
        "requires": True,
        "packages": {"": {"name": lock_name}, **dict(sorted(packages.items()))},
    }


def _manifest(bundle: tarfile.TarFile, member: tarfile.TarInfo, archive: Path) -> dict:
    handle = bundle.extractfile(member)
    try:
        data = json.loads(handle.read().decode("utf-8-sig")) if handle else None
    except (UnicodeDecodeError, json.JSONDecodeError):
        data = None
    if not isinstance(data, dict):
        raise SystemExit(f"{archive.name}: unreadable manifest {member.name}")
    return data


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
        target.write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")
        npm_version = lock["packages"]["node_modules/npm"]["version"]
        count = len(lock["packages"]) - 1
        print(
            f"{item.name}: npm {npm_version} from {item.pin_source} ({count} packages) -> {target}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
