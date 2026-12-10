# Public dependency OSV scan lockfile bump

Date: 2026-12-10 · CI fix, lockfiles only (no application source changes).

The `Public dependency OSV scan` job (`dependency-audit` in
`.github/workflows/public-client.yml`) runs `osv-scanner scan source
--lockfile=uv.lock --lockfile=package-lock.json` and failed with four findings.
Three are now fixed in the lockfiles; `glob` cannot be fixed without source
changes and is documented below.

## What was bumped

| Package | Ecosystem | Before | After | Fixed in | Pulled by | Fix |
|---|---|---|---|---|---|---|
| `filelock` | PyPI | 4.2.9 | 4.3.3 | 4.3.0 | `huggingface-hub`, `torch` | `uv lock --upgrade-package filelock` (pyproject already allowed `>=4.2.1,<5`) |
| `cross-spawn` | npm (dev) | 7.1.0 | 7.1.1 | 7.1.1 | `eslint`, `cross-env`, `builder-util`, `@malept/cross-spawn-promise` | the root `overrides` entry itself pinned the vulnerable 7.1.0; bumped to 7.1.1 |
| `minimatch` | npm (dev) | 11.0.8 | 11.0.10 | 11.0.10 | `@typescript-eslint/typescript-estree` (`^10`), `app-builder-lib` (`^10`), `@electron/universal` (`^9`) | the root `minimatch@9` / `minimatch@10` overrides pinned 11.0.8; bumped both to 11.0.10 |
| `glob` | npm (dev) | 7.2.3 | **7.2.3 (unchanged)** | 14.0.6 | `@electron/asar` 3.4.1 (`^7.1.6`), `rimraf` 2.6.3 via `temp` 0.9.4 via `electron-winstaller` | **not fixable lockfile-only, see below** |

Findings closed: `GHSA-22wc-j8c9-7gxg` / `GHSA-386w-3w6q-9c53` and the rest of
the `filelock` 4.2.9 family, `GHSA-w3gc-668g-rf8f` (`cross-spawn`),
`GHSA-3924-r96c-gp9w` (`minimatch`).

## Why `glob` 7.2.3 stays

`GHSA-c6wh-w8c3-cv3g` (`CVE-2026-144291`, brace-in-`root` ignore bypass) is fixed
only in `glob` 14.0.6; there is no 7.x patch (7.2.3 is the last 7.x release).
Both parents need an API that no longer exists in glob 14:

- `@electron/asar` 3.4.1 `lib/crawlfs.js` does `promisify(glob).…` and then
  `await glob(dir, options)` — the removed callback form. asar's own fix is
  `@electron/asar` 4.x, which is ESM-only (`"type": "module"`, `engines.node >=
  22.12`) and moved `createPackage`/friends to a promise API. `app-builder-lib`
  26.18.0 — still current — pins `@electron/asar` to `3.4.1` exactly and loads it
  through CJS `require`, so an override would break Electron packaging for both
  `app-builder-lib` and this repo's `apps/desktop/scripts/*.mjs` callers.
- `rimraf` 2.6.3 (through `temp` 0.9.4, still current, via
  `electron-winstaller` 5.4.4) also uses the glob callback API.

So the safe options are (a) wait for `app-builder-lib` / `electron-winstaller` to
move off asar 3 + `temp`, then drop the finding, or (b) an explicit
`[[IgnoredVulns]]` entry in `osv-scanner.toml` with the dev-tooling justification.
No waiver was added here because it is a policy decision, not a lockfile chore.
Overriding `glob@7` to 14 under `@electron/asar`/`rimraf` was rejected: it would
hang or throw at pack time.

## Also in this change

- `.npmrc`: added `min-release-age-exclude[]=cross-spawn`, following the file's
  existing convention for fresh security fixes. `min-release-age=14` otherwise
  refuses 7.1.1 (released 2026-11-28, 12 days old at the time), matching the
  existing `minimatch`, `tar`, `js-yaml`, … entries. Remove it once 7.1.1 is
  older than two weeks.
- `package-lock.json` also picked up a stale workspace peer record: `@atum/kit`
  declares `peerDependencies.react-dom`, which the lock had never recorded. npm
  refreshed it while re-resolving; nothing else moved.

## How it was verified

- `osv-scanner` v2.3.8 (`osv-scanner_darwin_arm64`, the same version the CI job
  pins) at the repo root:
  `osv-scanner scan source --lockfile=uv.lock --lockfile=package-lock.json`
  → only `glob` (dev) remains, everything else filtered by `osv-scanner.toml`.
- `uv lock --upgrade-package filelock` regenerated `uv.lock` with uv 0.13.13.
  Note `uv.lock` / `pyproject.toml` use `exclude-newer-package`, which uv 0.9.x
  cannot parse — regenerate the lock with a current uv. The newer uv also
  normalises a few equivalent marker expressions (De Morgan rewrites only).
- `npm install --package-lock-only --ignore-scripts` (Node 24.21.0 / npm
  11.19.0, the repo's supported engines) resolved the new versions; re-running
  with `--dry-run` was a no-op, so the lock matches `package.json`.
- `python3 scripts/public_guard.py --base origin/main --head HEAD` (see the
  commit's pre-push table).
