#!/usr/bin/env python3
"""Skills Sync -- manifest-based seeding and updating of bundled skills. Copies repo skills/ into
~/.hermes/skills/, tracking each synced skill's origin hash in .bundled_manifest (v2 "name:hash"
lines; v1 plain names auto-migrate). NEW skills are copied and recorded; EXISTING skills update
only when bundled changed AND the user copy matches the origin hash apart from local-only
references (else user-customized -> SKIP). Additions survive updates; user-DELETED skills are not
re-added; upstream-REMOVED ones leave the manifest once no active or archived copy remains (the
entry is that copy's only built-in provenance record)."""

import hashlib
import json
import logging
import os
import shutil
import stat
import sys
import threading
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional, Set, Tuple

# Force UTF-8 stdout/stderr: GBK-style Windows locales can't encode the glyphs
# printed here (✓ ↑ →), and install.ps1 parses this script's stdout as UTF-8.
for _stream in (sys.stdout, sys.stderr):
    _reconfigure = getattr(_stream, "reconfigure", None)
    if callable(_reconfigure):
        with suppress(ValueError, TypeError):
            _reconfigure(encoding="utf-8", errors="replace")
from hermes_constants import get_bundled_skills_dir, get_hermes_home, get_optional_skills_dir
from agent.skill_utils import ESSENTIAL_SKILLS, is_excluded_skill_path
from tools.skill_usage import read_skill_name
from tools.skills_sync_optional import (
    _backfill_optional_provenance, _ignore_runtime_cache, _is_runtime_cache, _read_hub_install_paths,
)
from utils import atomic_write_text

logger = logging.getLogger(__name__)

HERMES_HOME = get_hermes_home()
SKILLS_DIR = HERMES_HOME / "skills"
MANIFEST_FILE = SKILLS_DIR / ".bundled_manifest"

# Import-time snapshots backing the call-time accessors: long-lived multi-profile runtimes
# retarget HERMES_HOME after import, and frozen constants would resolve (and for
# reset_bundled_skill() DELETE) against the wrong profile. Accessors honor an explicitly
# patched module global and otherwise re-resolve on every call.
# Same bug class and same fix as skills_tool (f8723c478) and skill_manager_tool (c6a3d412d): long-lived
# multi-profile runtimes (Dashboard console, TUI/Desktop backend, cron, kanban workers) import this module
# once under the launch HERMES_HOME and later scope requests to a different profile via
# set_hermes_home_override(). See #65828.
_HERMES_HOME_AT_IMPORT = HERMES_HOME
_SKILLS_DIR_AT_IMPORT = SKILLS_DIR
_MANIFEST_FILE_AT_IMPORT = MANIFEST_FILE


def _live(configured, at_import: Path, fallback) -> Path:
    """The patched module global if it changed since import, else the live value."""
    return Path(configured) if Path(configured) != at_import else fallback()


def _hermes_home() -> Path:
    return _live(HERMES_HOME, _HERMES_HOME_AT_IMPORT, get_hermes_home)


def _skills_dir() -> Path:
    return _live(SKILLS_DIR, _SKILLS_DIR_AT_IMPORT, lambda: _hermes_home() / "skills")


def _manifest_file() -> Path:
    return _live(MANIFEST_FILE, _MANIFEST_FILE_AT_IMPORT, lambda: _skills_dir() / ".bundled_manifest")


# Written by `hermes profile create --no-skills` / installer `--no-skills`: sync seeds only
# essential skills. Mirrors hermes_cli.profiles.NO_BUNDLED_SKILLS_MARKER (no CLI import here).
NO_BUNDLED_SKILLS_MARKER = ".no-bundled-skills"
_BUNDLED_SKILLS_WRITE_LOCK_TIMEOUT_SECONDS = 10.0


@contextmanager
def _bundled_skills_write_lock(home: Path, skills_dir: Path | None = None):
    """Serialize one profile's bundled skill tree and manifest updates.

    Atomic manifest replacement protects a single writer from interruption,
    but it cannot preserve concurrent read-modify-write transactions.  This
    sidecar lock covers both normal seeding and targeted bundled additions.
    """
    from hermes_cli.auth import _auth_lock_holder_for, _file_lock

    resolved_skills_dir = (
        Path(skills_dir) if skills_dir is not None else Path(home) / "skills"
    )
    lock_path = resolved_skills_dir.resolve(strict=False) / ".bundled_manifest.lock"
    with _file_lock(
        lock_path,
        _auth_lock_holder_for(lock_path),
        _BUNDLED_SKILLS_WRITE_LOCK_TIMEOUT_SECONDS,
        f"Timed out waiting for bundled skills writer lock: {lock_path}",
    ):
        yield


@contextmanager
def _profile_home_context(home: Path):
    """Scope dynamic config and curator helpers to an explicit profile home."""
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override

    token = set_hermes_home_override(home)
    try:
        yield
    finally:
        reset_hermes_home_override(token)


def _get_bundled_dir() -> Path:  # HERMES_BUNDLED_SKILLS env first, then repo-relative
    from hermes_cli._startup_fast import project_root_str
    return get_bundled_skills_dir(Path(project_root_str()) / "skills")


def _get_optional_dir() -> Path:
    from hermes_cli._startup_fast import project_root_str
    return get_optional_skills_dir(Path(project_root_str()) / "optional-skills")


def _rel_skills_posix(path: Path) -> str:
    return path.relative_to(_skills_dir()).as_posix()


def _iter_skill_mds(root: Path, sort: bool = False) -> Iterator[Path]:
    """Yield every non-excluded SKILL.md under ``root`` (nothing when it does not exist)."""
    found = root.rglob("SKILL.md") if root.exists() else iter(())
    for skill_md in sorted(found) if sort else found:
        if not is_excluded_skill_path(skill_md):
            yield skill_md


def _iter_active_skill_mds(sort: bool = False) -> Iterator[Path]:
    """Yield every non-excluded SKILL.md in the user's skills tree."""
    return _iter_skill_mds(_skills_dir(), sort)


def _build_external_skill_index() -> set[str]:
    """Names (directory and frontmatter) of every skill provided by external_dirs,
    so sync_skills never shadows an externally-delegated skill."""
    from agent.skill_utils import get_external_skills_dirs, _external_dirs_cache_clear
    _external_dirs_cache_clear()  # so a config edit (or a test patch) is seen
    external_names: set[str] = set()
    for ext_dir in get_external_skills_dirs():
        for skill_md in _iter_skill_mds(ext_dir):
            external_names.update({skill_md.parent.name, read_skill_name(skill_md, "")})
    external_names.discard("")
    return external_names


def _read_manifest(manifest_file: Path | None = None) -> dict[str, str]:
    """``{skill_name: origin_hash}``; v1 plain-name lines get an empty hash (migrates next sync)."""
    path = Path(manifest_file) if manifest_file is not None else _manifest_file()
    try:
        result = {}
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line:
                continue
            if ":" in line:
                # v2 format: name:hash
                name, _, hash_val = line.partition(":")
                result[name.strip()] = hash_val.strip()
            else:
                # v1 format: plain name — empty hash triggers migration
                result[line] = ""
        return result
    except OSError:
        return {}


def _read_suppressed_names() -> set:
    """Built-in skills the curator pruned — must NOT be re-seeded on sync.

    Delegates to ``tools.skill_usage`` (single source of truth) and falls back
    to reading ``~/.hermes/skills/.curator_suppressed`` directly if that import
    is unavailable in a packaged/update context.
    """
    try:
        from tools.skill_usage import read_suppressed_names

        return read_suppressed_names()
    except Exception:
        path = _skills_dir() / ".curator_suppressed"
        if not path.exists():
            return set()
        names = set()
        try:
            for line in path.read_text(encoding="utf-8-sig").splitlines():
                line = line.strip()
                if line and not line.startswith("#"):
                    names.add(line)
        except OSError:
            pass
        return names


def _write_manifest(entries: dict[str, str], manifest_file: Path | None = None) -> bool:
    """Atomically publish a v2 manifest and report whether it landed."""
    from hermes_constants import mkdir_under_hermes_home
    path = Path(manifest_file) if manifest_file is not None else _manifest_file()
    mkdir_under_hermes_home(path.parent)
    try:
        data = "".join(f"{n}:{h}\n" for n, h in sorted(entries.items()))
        atomic_write_text(path, data, tmp_prefix=".bundled_manifest_", preserve_mode=True)
    except Exception as e:
        logger.debug("Failed to write skills manifest %s: %s", path, e, exc_info=True)
        return False
    return True


_RETIRED_SKILLS_LOCK = threading.RLock()
_RETIRED_BUNDLED_SKILLS: set[str] = set()
_RETIRED_SKILL_MIGRATORS: list[Any] = []


def register_retired_bundled_skills(paths: Iterable[str]) -> None:
    """Register relative bundled skill paths (e.g. ``category/name``) to exclude from seeding/listing."""
    with _RETIRED_SKILLS_LOCK:
        for item in paths:
            if isinstance(item, str) and item.strip():
                _RETIRED_BUNDLED_SKILLS.add(item.strip().strip("/"))


def unregister_retired_bundled_skills(paths: Iterable[str]) -> None:
    """Remove previously registered retired bundled skill paths."""
    with _RETIRED_SKILLS_LOCK:
        for item in paths:
            _RETIRED_BUNDLED_SKILLS.discard(str(item).strip().strip("/"))


def register_retired_skill_migrator(migrator: Any) -> None:
    """Register a migrator handling exact retired bundled skill replacements.

    Supported optional methods on *migrator*:
    - ``try_replace(st, skill_name, skill_src, dest, bundled_hash, publish_fn) -> bool``
    - ``should_repair_manifest(relative_posix, user_hash, bundled_hash) -> bool``
    """
    with _RETIRED_SKILLS_LOCK:
        if migrator is not None and migrator not in _RETIRED_SKILL_MIGRATORS:
            _RETIRED_SKILL_MIGRATORS.append(migrator)


def unregister_retired_skill_migrator(migrator: Any) -> None:
    """Remove a previously registered retired-skill migrator."""
    with _RETIRED_SKILLS_LOCK:
        if migrator in _RETIRED_SKILL_MIGRATORS:
            _RETIRED_SKILL_MIGRATORS.remove(migrator)


def _is_retired_bundled_path(relative_dir: Path) -> bool:
    with _RETIRED_SKILLS_LOCK:
        return relative_dir.as_posix() in _RETIRED_BUNDLED_SKILLS


def is_retired_skill_copy(skills_root: Path, relative_md: str) -> bool:
    """Hide a pristine copy of a retired bundled skill while preserving user edits."""
    rel = Path(relative_md).parent
    if not _is_retired_bundled_path(rel):
        return False
    origin = _read_manifest(skills_root / ".bundled_manifest").get(rel.name)
    if not origin:
        return False
    try:
        return dir_hash(skills_root / rel) == origin
    except OSError:
        return False


def compute_skill_tree_fingerprint(directory: Path) -> str | None:
    """Prove a whole skill directory tree, failing closed on links, special files or read errors."""
    entries: dict[str, bytes] = {}
    pending = [directory]
    while pending:
        item = pending.pop()
        mode = item.lstat().st_mode
        if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
            return None
        if item != directory and _is_runtime_cache(item, directory):
            continue
        relative = item.relative_to(directory).as_posix()
        if stat.S_ISDIR(mode):
            pending.extend(item.iterdir())
            if item != directory:
                entries[relative + "/"] = b""
        else:
            with item.open("rb") as stream:
                entries[relative] = hashlib.file_digest(stream, "sha256").digest()
    digest = hashlib.sha256()
    for relative, content_hash in sorted(entries.items()):
        digest.update(relative.encode() + b"\0" + content_hash)
    return digest.hexdigest()


def _try_retired_skill_migrators(
    st: "_SyncState", skill_name: str, skill_src: Path, dest: Path, bundled_hash: str,
) -> bool:
    with _RETIRED_SKILLS_LOCK:
        migrators = tuple(_RETIRED_SKILL_MIGRATORS)
    for migrator in migrators:
        replace_fn = getattr(migrator, "try_replace", None)
        if not callable(replace_fn):
            continue
        try:
            if replace_fn(st, skill_name, skill_src, dest, bundled_hash, _publish_skill_update):
                return True
        except Exception as exc:
            st.say(f"  ! Could not migrate retired {skill_name}: {exc}")
    return False


def _should_repair_migrated_manifest(dest: Path, user_hash: str, bundled_hash: str) -> bool:
    if user_hash != bundled_hash:
        return False
    with _RETIRED_SKILLS_LOCK:
        migrators = tuple(_RETIRED_SKILL_MIGRATORS)
    if not migrators:
        return False
    relative = _rel_skills_posix(dest)
    for migrator in migrators:
        repair_fn = getattr(migrator, "should_repair_manifest", None)
        if callable(repair_fn):
            try:
                if repair_fn(relative, user_hash, bundled_hash):
                    return True
            except Exception:
                logger.debug("retired skill migrator should_repair_manifest failed", exc_info=True)
    return False


def _discover_bundled_skills(bundled_dir: Path) -> list[tuple[str, Path]]:
    """``(skill_name, skill_dir)`` per SKILL.md under the bundled dir. Exclusions are evaluated
    relative to the bundled tree: the install prefix itself may contain ``venv``/``site-packages``
    (which once made wheel installs discover zero skills)."""
    if not bundled_dir.exists():
        return []
    return [
        (read_skill_name(md, md.parent.name), md.parent)
        for md in bundled_dir.rglob("SKILL.md")
        if not is_excluded_skill_path(md.relative_to(bundled_dir), root=bundled_dir)
        and not _is_retired_bundled_path(md.parent.relative_to(bundled_dir))]


def _compute_relative_dest(
    skill_dir: Path, bundled_dir: Path, skills_dir: Path | None = None,
) -> Path:
    """Destination preserving category structure (bundled/mlops/axolotl -> skills/mlops/axolotl)."""
    return (Path(skills_dir) if skills_dir is not None else _skills_dir()) / skill_dir.relative_to(bundled_dir)


def _strict_tree(directory: Path) -> list[Path]:
    """Every entry under ``directory``; raises OSError instead of skipping an unreadable directory."""
    def _raise(error: OSError) -> None:
        raise error
    return [Path(root) / name for root, dirs, files in os.walk(directory, onerror=_raise)
            for name in (*dirs, *files)]


def dir_hash(directory: Path, *, include_runtime_cache: bool = False,
              excluded: Optional[set[Path]] = None) -> str:
    """MD5 of package paths/content, excluding generated runtime state.

    The legacy option is only for proving an exact pre-filter origin match.
    Keep the original path encoding so clean existing manifests remain valid.
    An explicit excluded set requires a complete read, never a partial origin proof.
    """
    hasher = hashlib.md5(usedforsecurity=False)
    try:
        # rglob silently skips unreadable directories; an ownership proof must see every entry.
        for fpath in sorted(_strict_tree(directory) if excluded is not None else directory.rglob("*")):
            if excluded and fpath.relative_to(directory) in excluded:
                continue
            if (include_runtime_cache or not _is_runtime_cache(fpath, directory)) and fpath.is_file():
                hasher.update(str(fpath.relative_to(directory)).encode("utf-8"))
                hasher.update(fpath.read_bytes())
    except OSError:
        if excluded is not None:
            return ""  # a partial hash cannot prove ownership after excluding local additions
    return hasher.hexdigest()


def _matches_origin_hash(directory: Path, origin_hash: str, user_hash: Optional[str] = None,
                         *, excluded: Optional[set[Path]] = None) -> bool:
    """Prove unchanged package ownership against a clean OR exact legacy hash.

    Never re-baseline a differing package merely because it contains a cache:
    if legacy cached bytes changed/disappeared, the old origin cannot be proven.
    A genuinely edited package must remain protected in that case.
    """
    if not origin_hash:
        return False
    current = dir_hash(directory, excluded=excluded) if user_hash is None or excluded is not None else user_hash
    return current == origin_hash or dir_hash(
        directory, include_runtime_cache=True, excluded=excluded) == origin_hash


_REFERENCE_INVENTORY = ".bundled_references.json"  # shipped reference paths per origin hash


def read_reference_inventory(manifest_file: Path) -> dict:
    try:
        data = json.loads(manifest_file.with_name(_REFERENCE_INVENTORY).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {name: entry for name, entry in data.items()
            if isinstance(entry, dict) and isinstance(entry.get("hash"), str)
            and isinstance(entry.get("paths"), list)
            and all(isinstance(path, str) for path in entry["paths"])}


def write_reference_inventory(manifest_file: Path, inventory: dict) -> None:
    try:
        atomic_write_text(manifest_file.with_name(_REFERENCE_INVENTORY),
                          json.dumps(inventory, sort_keys=True) + "\n", preserve_mode=True)
    except OSError:
        logger.warning("Could not save bundled reference ownership", exc_info=True)


def reference_paths(directory: Path) -> set[Path]:
    return {p.relative_to(directory) for p in (directory / "references").rglob("*")
            if p.is_file() and not _is_runtime_cache(p, directory)}


def local_reference_additions(directory: Path, source: Path, origin_hash: str,
                             inventory: dict) -> Optional[set[Path]]:
    """Local additions for an update-clean package, or None when it must be kept.

    A hash-bound inventory remembers shipped references even after upstream removes
    them. Old installations can prove an exact origin after excluding only paths
    absent from today's source; ambiguous old histories stay protected.
    """
    try:
        refs = directory / "references"
        if refs.is_symlink() or any(p.is_symlink() for p in refs.rglob("*")):
            return None  # copying through links could read or overwrite outside the skill
        if inventory.get("hash") == origin_hash:
            owned = {Path(p) for p in inventory["paths"]}
        else:
            if _matches_origin_hash(directory, origin_hash, excluded=set()):
                return set()  # pristine pre-inventory installs also accept upstream deletions
            owned = reference_paths(source)
        additions = reference_paths(directory) - owned
        for rel in additions:
            target = source / rel
            if target.exists() or target.is_symlink() or any(
                    (source / parent).is_file() or (source / parent).is_symlink() for parent in rel.parents):
                return None  # file/file or file/directory collision: never overwrite local content
            if rel.suffix in {".pyc", ".pyo"} and (source / rel.with_suffix(".py")).exists():
                return None  # upstream's .py would reclassify this local file as disposable cache
        if not _matches_origin_hash(directory, origin_hash, excluded=additions):
            return None
        return additions
    except OSError:
        logger.debug("Could not inspect references in %s; keeping local package", directory, exc_info=True)
        return None


def _move_dir(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(src), str(dest))


def _copy_dir(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(src, dest, ignore=_ignore_runtime_cache)


def _recover_renamed_skill(
    st: "_SyncState", skill_name: str, dest: Path, skill_src: Path
) -> Optional[str]:
    """Move a bundled skill's stale copy to its new canonical path after an upstream RENAME /
    RECATEGORIZATION (else it is misread as user-deleted and stranded forever). Only a copy
    matching the origin hash apart from preserved local references moves. Returns rel source path."""
    origin_hash = st.manifest.get(skill_name, "")
    if not origin_hash:
        return None
    if st.active_index is None:  # by frontmatter name
        st.active_index = {}
        for md in _iter_active_skill_mds():
            st.active_index.setdefault(read_skill_name(md, md.parent.name), []).append(md.parent)
        st.hub_paths = _read_hub_install_paths()
    for candidate in st.active_index.get(skill_name, []):
        if candidate == dest or not candidate.is_dir():
            continue
        try:
            rel = _rel_skills_posix(candidate)
        except ValueError:
            continue
        if rel in st.hub_paths:  # the hub owns its install paths
            continue
        if local_reference_additions(
            candidate,
            skill_src,
            origin_hash,
            st.reference_inventory.get(skill_name, {}),
        ) is None:
            st.say(
                f"  ⚠ {skill_name}: upstream moved this skill to {_rel_skills_posix(dest)}, but your "
                f"modified copy at {rel} was kept — it will not receive updates. "
                f"Run `hermes skills reset {skill_name} --restore` to move to the new location.")
            continue
        try:
            _move_dir(candidate, dest)
        except OSError:
            logger.warning("Could not relocate renamed skill %s -> %s", candidate, dest, exc_info=True)
            return None
        logger.info("Relocated renamed bundled skill: %s -> %s", candidate, dest)
        st.say(f"  → {skill_name} (moved {rel} → {_rel_skills_posix(dest)})")
        return rel
    return None


@dataclass
class _SyncState:
    """Mutable accumulator threaded through one sync_skills() run."""
    manifest: dict[str, str]
    quiet: bool
    reference_inventory: dict = field(default_factory=dict)
    skipped: int = 0
    copied: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    user_modified: list[str] = field(default_factory=list)
    suppressed: list[str] = field(default_factory=list)
    relocated: list[str] = field(default_factory=list)
    shadowed_by_external: list[str] = field(default_factory=list)
    active_index: Optional[dict[str, list[Path]]] = None  # rename-recovery indexes are expensive on
    hub_paths: set[str] = field(default_factory=set)  # bind mounts: built lazily, only when needed

    def say(self, msg: str) -> None:
        if not self.quiet:
            print(msg)


def _recover_orphan_backup(dest: Path) -> None:
    """If an interrupted update left the user's only copy in ``dest.bak`` with dest gone, move it
    back so the skill isn't misread as user-deleted."""
    orphan = dest.with_suffix(".bak")
    if orphan.exists() and not dest.exists():
        try:
            _move_dir(orphan, dest)
            logger.info("Recovered orphaned skill backup: %s", orphan)
        except OSError:
            logger.warning("Could not recover orphaned skill backup %s", orphan, exc_info=True)


def _defer_to_external(st: _SyncState, skill_name: str, dest: Path, bundled_hash: str) -> None:
    """An external_dirs source provides this skill; a local copy would be a name collision the
    loader refuses. Defer for ALL manifest states; remove a stale local shadow from an earlier
    sync only when byte-identical (a user's own skill differs)."""
    st.shadowed_by_external.append(skill_name)
    st.skipped += 1
    st.say(f"  ⇢ {skill_name} (deferred to external_dirs, not written to local tree)")
    if dest.exists() and dir_hash(dest) == bundled_hash:
        _rmtree_writable(dest)
        st.say(f"  ✓ removed stale shadow of {skill_name}")
        st.manifest.pop(skill_name, None)


def _install_new_skill(st: _SyncState, skill_name: str, skill_src: Path, dest: Path, bundled_hash: str) -> None:
    """Handle a skill never offered before (not in manifest)."""
    try:
        if dest.exists():
            # Never overwrite a same-named user skill. Baseline the manifest only when
            # byte-identical: a differing copy's bundled_hash reads as "user-modified" forever.
            st.skipped += 1
            if dir_hash(dest) == bundled_hash:
                st.manifest[skill_name] = bundled_hash
            else:
                st.say(
                    f"  ⚠ {skill_name}: bundled version shipped but you already have a local skill "
                    f"by this name — yours was kept. Run `hermes skills reset {skill_name}` to "
                    f"replace it with the bundled version.")
        else:
            _copy_dir(skill_src, dest)
            st.copied.append(skill_name)
            st.manifest[skill_name] = bundled_hash
            st.say(f"  + {skill_name}")
    except OSError as e:
        st.say(f"  ! Failed to copy {skill_name}: {e}")  # not in manifest — next sync retries


def _replace_skill_dir(skill_src: Path, dest: Path, local_references=()) -> None:
    """Replace ``dest`` with a fresh copy of ``skill_src`` via a .bak sibling; restore on failure."""
    backup = dest.with_suffix(".bak")
    if backup.exists() or backup.is_symlink():  # may hold the user's only copy of something: never delete it
        raise OSError(f"{backup} already exists; move it aside to resume updates")
    shutil.move(str(dest), str(backup))
    try:
        # Copy additions first, before copytree installs read-only package directory modes.
        for rel in local_references:
            target = dest / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(backup / rel, target)
        shutil.copytree(
            skill_src,
            dest,
            ignore=_ignore_runtime_cache,
            dirs_exist_ok=bool(local_references),
        )
    except OSError:
        if backup.exists():  # clear a partially-written dest so it can't shadow/block the restore
            if dest.exists():
                try:
                    _rmtree_writable(dest)
                except OSError:
                    logger.warning("Could not clear partial copy %s during restore", dest,
                                   exc_info=True)
            if not dest.exists():
                shutil.move(str(backup), str(dest))
        raise
    try:
        _rmtree_writable(backup)
    except OSError:
        logger.debug("Could not remove backup %s", backup, exc_info=True)


def _update_existing_skill(st: _SyncState, skill_name: str, skill_src: Path, dest: Path, bundled_hash: str) -> None:
    """Handle a skill that is in the manifest AND on disk."""
    origin_hash = st.manifest.get(skill_name, "")
    if origin_hash and bundled_hash == origin_hash:  # bundled unchanged: skip without hashing the user copy
        st.skipped += 1
        return
    user_hash = dir_hash(dest)
    if not origin_hash or _should_repair_migrated_manifest(dest, user_hash, bundled_hash):
        # v1 migration: baseline from user's copy (or repair manifest provenance after migration).
        st.manifest[skill_name] = user_hash
        st.skipped += 1
        return
    additions = local_reference_additions(
        dest, skill_src, origin_hash, st.reference_inventory.get(skill_name, {})
    )
    if additions is None:
        st.user_modified.append(skill_name)
        st.say(f"  ~ {skill_name} (user-modified, skipping)")
        return
    # Bundled changed; owned bytes are pristine and additions have no upstream collision.
    _publish_skill_update(st, skill_name, skill_src, dest, bundled_hash, additions)


def _publish_skill_update(
    st: _SyncState, skill_name: str, skill_src: Path, dest: Path, bundled_hash: str,
    additions=(),
) -> None:
    try:
        _replace_skill_dir(skill_src, dest, additions)
    except OSError as e:
        st.say(f"  ! Failed to update {skill_name}: {e}")
        return
    st.manifest[skill_name] = bundled_hash
    st.updated.append(skill_name)
    st.say(f"  ↑ {skill_name} (updated)")


def _seed_category_descriptions(bundled_dir: Path, only_dirs: Optional[set[Path]]) -> None:
    """Copy category DESCRIPTION.md files not already present; ``only_dirs`` restricts
    seeding to the essential skills' categories on opted-out profiles."""
    for desc_md in bundled_dir.rglob("DESCRIPTION.md"):
        dest_desc = _skills_dir() / desc_md.relative_to(bundled_dir)
        if (only_dirs is not None and dest_desc.parent not in only_dirs) or dest_desc.exists():
            continue
        try:
            dest_desc.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(desc_md, dest_desc)
        except OSError as e:
            logger.debug("Could not copy %s: %s", desc_md, e)


def _sync_skills_locked(quiet: bool = False) -> dict:
    """Sync bundled skills into ~/.hermes/skills/ using the manifest; returns the per-category
    result dict. Opted-out profiles seed ONLY ESSENTIAL_SKILLS (the system prompt always
    points at ``hermes-agent``)."""
    essential_only = (_hermes_home() / NO_BUNDLED_SKILLS_MARKER).exists()
    if essential_only and not quiet:
        print("  (profile opted out of bundled skills via .no-bundled-skills — seeding essential skills only)")
    bundled_dir = _get_bundled_dir()
    if not bundled_dir.exists():
        return {"copied": [], "updated": [], "skipped": 0, "user_modified": [], "cleaned": [],
                "suppressed": [], "total_bundled": 0, "optional_provenance_backfilled": []}
    _skills_dir().mkdir(parents=True, exist_ok=True)
    bundled_skills = _discover_bundled_skills(bundled_dir)
    if essential_only:
        bundled_skills = [(name, src) for name, src in bundled_skills if name in ESSENTIAL_SKILLS]
    suppressed = _read_suppressed_names()
    external_index = _build_external_skill_index()
    st = _SyncState(
        manifest=_read_manifest(),
        quiet=quiet,
        reference_inventory=read_reference_inventory(_manifest_file()),
    )

    for skill_name, skill_src in bundled_skills:
        # Curator-pruned built-ins must not resurrect on every update; essentials are exempt.
        if skill_name in suppressed and skill_name not in ESSENTIAL_SKILLS:
            st.suppressed.append(skill_name)
            continue
        dest = _compute_relative_dest(skill_src, bundled_dir)
        bundled_hash = dir_hash(skill_src)
        # Recoveries run BEFORE classification so a missing dest isn't misread as user-deleted.
        _recover_orphan_backup(dest)
        if (
            not dest.exists()
            and skill_name in st.manifest
            and _recover_renamed_skill(st, skill_name, dest, skill_src)
        ):
            st.relocated.append(skill_name)
        if skill_name in external_index:
            _defer_to_external(st, skill_name, dest, bundled_hash)
        elif _try_retired_skill_migrators(st, skill_name, skill_src, dest, bundled_hash):
            continue
        elif skill_name not in st.manifest:
            _install_new_skill(st, skill_name, skill_src, dest, bundled_hash)
        elif dest.exists():
            _update_existing_skill(st, skill_name, skill_src, dest, bundled_hash)
        else:
            st.skipped += 1  # in manifest but not on disk — user deleted it
        if st.manifest.get(skill_name) == bundled_hash:
            # Source paths are known only for this exact baseline, never from a modified copy.
            st.reference_inventory[skill_name] = {
                "hash": bundled_hash,
                "paths": sorted(p.as_posix() for p in reference_paths(skill_src)),
            }
    # Clean manifest entries for skills removed upstream once no copy is left. A dropped built-in still
    # on disk (active or archived) keeps its entry: it is the only provenance record, and without it the
    # copy reads as agent-authored ("Learned", editable) (#95415). Skipped when opted out: bundled_skills
    # is only the essential set there, so cleaning would drop tracking for everything else.
    removed = [] if essential_only else sorted(set(st.manifest) - {name for name, _ in bundled_skills})
    present = set()
    if removed:  # curator archive is flat: directory name == skill name
        archive = _skills_dir() / ".archive"
        present = {read_skill_name(md, md.parent.name) for md in _iter_active_skill_mds()} | (
            {p.name for p in archive.iterdir() if p.is_dir()} if archive.is_dir() else set())
    cleaned = [name for name in removed if name not in present]
    for name in cleaned:
        del st.manifest[name]
    _seed_category_descriptions(
        bundled_dir,
        {_compute_relative_dest(src, bundled_dir).parent for _, src in bundled_skills} if essential_only else None)
    write_reference_inventory(
        _manifest_file(),
        {name: entry for name, entry in st.reference_inventory.items() if name in st.manifest},
    )
    _write_manifest(st.manifest)
    return {
        "copied": st.copied, "updated": st.updated, "skipped": st.skipped, "user_modified": st.user_modified,
        "cleaned": cleaned, "suppressed": st.suppressed, "relocated": st.relocated,
        "total_bundled": len(bundled_skills),
        "optional_provenance_backfilled": _backfill_optional_provenance(quiet=quiet),
        "shadowed_by_external": st.shadowed_by_external,
        "skipped_opt_out": essential_only}  # lets callers report "opted out", not a normal sync


def sync_skills(quiet: bool = False) -> dict:
    """Sync bundled skills while holding the profile's manifest writer lock."""
    with _bundled_skills_write_lock(_hermes_home(), _skills_dir()):
        return _sync_skills_locked(quiet=quiet)


def _suppression_was_removed(skills_dir: Path, skill_name: str) -> bool:
    """Verify a curator suppression update without trusting a swallowed error."""
    path = skills_dir / ".curator_suppressed"
    if not path.exists():
        return True
    try:
        return skill_name not in {
            line.strip()
            for line in path.read_text(encoding="utf-8-sig").splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        }
    except OSError:
        return False


def _assert_target_is_confined(skills_dir: Path, dest: Path) -> None:
    """Reject a targeted destination that crosses a local symlink boundary."""
    try:
        relative_dest = dest.relative_to(skills_dir)
    except ValueError as exc:
        raise ValueError(f"Bundled skill destination escapes {skills_dir}") from exc

    if skills_dir.is_symlink():
        raise ValueError(f"Bundled skills directory is a symlink: {skills_dir}")

    current = skills_dir
    for part in relative_dest.parts:
        current = current / part
        if current.is_symlink():
            raise ValueError(f"Bundled skill destination crosses a symlink: {current}")

    try:
        dest.resolve(strict=False).relative_to(skills_dir.resolve(strict=False))
    except (OSError, ValueError) as exc:
        raise ValueError(f"Bundled skill destination escapes {skills_dir}") from exc


def _tree_contains_symlink(path: Path) -> bool:
    """Return whether an existing installed tree contains any symlink."""
    if path.is_symlink():
        return True
    try:
        return any(candidate.is_symlink() for candidate in path.rglob("*"))
    except OSError:
        return True


def _find_local_name_collision(
    skills_dir: Path, skill_name: str, expected_dest: Path,
) -> Path | None:
    """Find an active-profile skill with the same frontmatter name elsewhere."""
    from itertools import chain

    from agent.skill_utils import iter_held_skill_index_files, iter_skill_index_files

    expected = expected_dest.resolve(strict=False)
    # Held skills still reserve their names. Inspect their metadata through the
    # explicit held listing without exposing them as usable instructions.
    candidates = chain(
        iter_skill_index_files(skills_dir, "SKILL.md"),
        (path for path, _reason in iter_held_skill_index_files(skills_dir)),
    )
    for skill_md in candidates:
        candidate_dir = skill_md.parent
        if read_skill_name(skill_md, candidate_dir.name) != skill_name:
            continue
        try:
            if candidate_dir.resolve(strict=False) == expected:
                continue
        except OSError:
            pass
        return candidate_dir
    return None


def add_bundled_skill(name: str, home: Path | None = None) -> dict:
    """Add one exact shipped bundled skill to one profile.

    This is deliberately narrower than :func:`sync_skills`: it never invokes
    a whole-profile seed, Store/optional-skill download, reset, or opt-out
    change.  A successful retry repairs a prior publication whose manifest or
    curator-suppression update did not complete.

    Returns a mapping containing ``action`` and ``name``.  A user-created
    local collision or an external skill with the same shipped name raises
    :class:`FileExistsError` so neither copy can be silently replaced.
    """
    requested_name = name if isinstance(name, str) else str(name or "")
    if not requested_name:
        return {"action": "not_found", "name": requested_name}

    profile_home = Path(home) if home is not None else get_hermes_home()
    skills_dir = profile_home / "skills"
    manifest_file = skills_dir / ".bundled_manifest"
    bundled_dir = _get_bundled_dir()
    matches = [
        (skill_name, skill_src)
        for skill_name, skill_src in _discover_bundled_skills(bundled_dir)
        if skill_name == requested_name
    ]
    if len(matches) != 1:
        return {
            "action": "not_found" if not matches else "ambiguous",
            "name": requested_name,
        }

    skill_name, skill_src = matches[0]
    # Source is selected only from the shipped index. Validate here for a
    # clear early error and again inside the writer lock before any mutation.
    try:
        dest = _compute_relative_dest(skill_src, bundled_dir, skills_dir)
    except ValueError as exc:
        raise ValueError(f"Unsafe bundled skill source for {skill_name!r}") from exc
    _assert_target_is_confined(skills_dir, dest)

    bundled_hash = dir_hash(skill_src)
    with _bundled_skills_write_lock(profile_home, skills_dir):
        # Config-backed external directories and the curator suppression file
        # follow get_hermes_home() dynamically. Scope only this synchronous
        # operation; do not mutate this module's launch-bound globals.
        with _profile_home_context(profile_home):
            _assert_target_is_confined(skills_dir, dest)
            if skill_name in _build_external_skill_index():
                raise FileExistsError(
                    f"{skill_name!r} is already provided by an external skills directory"
                )

            skills_dir.mkdir(parents=True, exist_ok=True)
            local_collision = _find_local_name_collision(
                skills_dir, skill_name, dest,
            )
            if local_collision is not None:
                raise FileExistsError(
                    f"{skill_name!r} already exists locally at {local_collision}"
                )
            if dest.exists():
                if _tree_contains_symlink(dest):
                    raise ValueError(
                        f"{skill_name!r} existing skill tree contains a symlink"
                    )
                if dir_hash(dest) != bundled_hash:
                    raise FileExistsError(
                        f"{skill_name!r} already exists locally and differs from the bundled skill"
                    )
                action = "already_present"
            else:
                import tempfile

                stage_root = Path(
                    tempfile.mkdtemp(
                        dir=str(skills_dir.parent),
                        prefix=".bundled_skill_stage_",
                    )
                )
                staged_skill = stage_root / "skill"
                try:
                    shutil.copytree(skill_src, staged_skill)
                    # os.replace is an atomic directory publish because the
                    # stage lives beside the destination on the same volume.
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    os.replace(staged_skill, dest)
                    action = "added"
                except BaseException:
                    shutil.rmtree(stage_root, ignore_errors=True)
                    raise
                else:
                    try:
                        stage_root.rmdir()
                    except OSError:
                        pass

            manifest = _read_manifest(manifest_file)
            if manifest.get(skill_name) != bundled_hash:
                manifest[skill_name] = bundled_hash
                if not _write_manifest(manifest, manifest_file):
                    return {"action": "recovery_needed", "name": skill_name}

            suppressed = _read_suppressed_names()
            if skill_name in suppressed:
                from tools import skill_usage

                # Lift the curator prune the way upstream's bundled reset does.
                skill_usage._toggle_suppressed_name(skill_name, add=False)
                # The toggle is intentionally best-effort; verify
                # its persisted result before claiming the targeted add is done.
                if not _suppression_was_removed(skills_dir, skill_name):
                    return {"action": "recovery_needed", "name": skill_name}

    return {"action": action, "name": skill_name}


def _rmtree_writable(path: Path) -> None:
    """rmtree that first makes read-only entries writable (Nix/deb/rpm keep r-x dirs; unlinking
    a child needs a writable parent, so chmod both). Scope guard: refuses anything not a STRICT
    child of the active skills root (bad join / missing HERMES_HOME / malicious manifest entry).

    Handles immutable package sources (Nix store, deb/rpm installs) that preserve read-only permissions on
    copied files *and* directories (``r-xr-xr-x``). Removing a child requires write permission on its parent
    directory, so the retry handler makes the failing path **and its parent** writable before re-attempting.
    See #34860, #34972.
    """
    target = Path(path).resolve()
    skills_root = _skills_dir().resolve()
    if skills_root not in target.parents:
        raise ValueError(f"refusing to rmtree {target!r}: not strictly under {skills_root!r} (scope guard — see #48200)")

    def _on_error(func, fpath, _exc):
        for p in (os.path.dirname(fpath), fpath):
            with suppress(OSError):
                os.chmod(p, stat.S_IRWXU)
        func(fpath)
    if sys.version_info >= (3, 12):
        shutil.rmtree(path, onexc=_on_error)
    else:
        shutil.rmtree(path, onerror=_on_error)


if __name__ == "__main__":
    print("Syncing bundled skills into ~/.hermes/skills/ ...")
    result = sync_skills(quiet=False)
    parts = [f"{len(result['copied'])} new", f"{len(result['updated'])} updated", f"{result['skipped']} unchanged"]
    if names := result["user_modified"]:
        shown = ", ".join(names[:5]) + (f", +{len(names) - 5} more" if len(names) > 5 else "")
        parts.append(f"{len(names)} user-modified (kept): {shown}")
    if result["cleaned"]:
        parts.append(f"{len(result['cleaned'])} cleaned from manifest")
    if backfilled := result.get("optional_provenance_backfilled"):
        parts.append(f"{len(backfilled)} official optional backfilled")
    print(f"\nDone: {', '.join(parts)}. {result['total_bundled']} total bundled.")
