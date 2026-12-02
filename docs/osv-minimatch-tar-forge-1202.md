# OSV: minimatch, tar and node-forge pins (2026-12-02)

Branch `fix/osv-minimatch-1202` (PR #225). Records why the root `overrides` in
`package.json` look the way they do after the OSV scan flagged three packages.

## Root cause of the `npm ci` EUSAGE

CI runs Node 24 with npm 11.19.1. Two older overrides, `"minimatch@9": "11.0.1"`
and `"minimatch@10": "11.0.1"`, still forced exactly 11.0.1 for the `^9` and
`^10` requests from `@electron/universal`, `app-builder-lib` and
`@typescript-eslint/typescript-estree`. The first PR commit added a third override,
`"minimatch@^11": "11.0.8"`, and regenerated the lock with npm 10.9.8, which did
not flag the conflict. npm 11's `npm ci` did: the lock held 11.0.8, the overrides
asked for 11.0.1, and it reported `Missing: minimatch@11.0.1 from lock file`.

No package requests `minimatch@^11`, so the new override matched nothing.

## Decisions

| Advisory | Package | Decision |
| --- | --- | --- |
| GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 | minimatch 11.0.1 | `minimatch@9` and `minimatch@10` overrides now say `11.0.8`; the unused `minimatch@^11` override is removed. One override family, one version. |
| GHSA-25mm-r35j-6hgm (high) | tar 7.5.22 | Superseded by the 2026-12-02 tar 8 decision below. #225 pinned `tar` to `7.5.21` because OSV then listed no advisory for it. |
| GHSA-w73w-hhm4-q25p (low) | node-forge 1.4.3 | New override `node-forge: 1.4.4` (the fix release; `@anthropic-ai/sandbox-runtime` asks for `^1.4.0`). `.npmrc` already exempts `node-forge` from `min-release-age`. |

`.npmrc` already exempts `tar`, `minimatch` and `node-forge` from `min-release-age`.

See [tar 8 (2026-12-02)](#tar-8-2026-12-02) for the current `tar` pin.

## Lock regeneration

Use CI's npm, not the local default:

```bash
npx -y npm@11.19.1 install --package-lock-only --ignore-scripts
npx -y npm@11.19.1 update tar node-forge --package-lock-only --ignore-scripts
```

npm does not re-resolve existing lock entries when only `overrides` change, so the
`update` call is needed to move `tar` and `node-forge`. It nests `tar` under both
consumers; the lock was edited by hand to the hoisted shape (`node_modules/tar` and
`node_modules/tar/node_modules/yallist`), and a second `install --package-lock-only`
leaves it unchanged. `npm dedupe` cannot be used here (it reports an ERESOLVE peer
conflict that predates this change). npm 11 also drops the stray `"peer": true`
flag from the optional esbuild platform packages.

## Verification

- `npx -y npm@11.19.1 ci --dry-run --ignore-scripts`: passes. The same command on
  the previous PR head fails with `Missing: minimatch@11.0.1 from lock file`.
- The same dry run passes with npm 10.9.8.
- `osv-scanner` 2.3.8 (the CI pin) with the workflow's arguments: "No issues found".
  It also still prints a pre-existing unused ignore in `osv-scanner.toml`
  (`GHSA-fc5q-39xc-vjpf`); left alone, out of scope.
- No `node_modules` were installed; no build or test suite was run for this change.

## tar 8 (2026-12-02)

Branch `fix/osv-tar8-1203`. After #225 merged, OSV published 14 advisories (13 high) against
`tar` 7.5.21 (GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6, GHSA-7c32-79xj-j3jp,
GHSA-ffhw-4r4q-5cwv, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg, GHSA-jmj2-9c5q-vw73,
GHSA-mhqm-9wj8-w7r4, GHSA-mpg7-vg3p-wc3m, GHSA-p96f-8xj2-g85p, GHSA-ph3c-p786-j4rp,
GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh). Main CI "Public
dependency OSV scan" failed on 8d2658b5. The classes are symlink and linkpath escapes
during extraction, PAX header injection, and archive-driven memory/CPU exhaustion.

**No 7.x release fixes them.** The fix versions are 8.0.0 (all but GHSA-7c32-79xj-j3jp)
and 8.0.2. `7.5.22` to `7.5.24` are affected too. OSV reports no advisory for 8.0.2, 8.0.3
and 8.0.5 (OSV API query, 2026-12-02). Neither `app-builder-lib` (latest 26.18.1)
nor `node-gyp` (latest 13.1.0) has moved off `tar@^7.5.7`.

### Decision

Override `tar` to **8.0.2** (the lowest release with no advisory; 8.0.3 to 8.0.5 are newer
patch releases, not needed to clear the scan). `.npmrc` keeps the `min-release-age` exemption
for `tar`. The lock drops five packages that tar 8 no longer needs (`@isaacs/fs-minipass`,
`chownr`, `minipass`, `minizlib`, nested `yallist`); tar 8 has no runtime dependencies.
tar 8 needs Node >=22, and the repo `engines` are `^22.22.0 || ^24.11.0 || >=26`.

Rejected: an `osv-scanner.toml` ignore of 14 IDs. It would keep the extractors that the
advisories describe in the toolchain, when a clean version exists and the one affected
consumer path is unused (below).

### Compatibility (tested, not assumed)

tar 8 is a new API: ESM-first with a CJS build (`require('tar')` still works through the
`exports` map), Node >=22, callbacks and Node streams removed, `sync` option removed,
`extract()` and `list()` take `file` or `input`, and every command returns a promise.
Full list: tar `CHANGELOG.md` "8.0".

How each consumer calls it, and the result against 8.0.2. The checks ran in a scratch
directory outside the repo: `app-builder-lib@26.15.3` and `node-gyp@12.4.0` installed
with `overrides: {tar: ...}`, then their real functions run, once on 7.5.21 and once on
8.0.2.

| Consumer call | Used by | tar 7.5.21 | tar 8.0.2 |
| --- | --- | --- | --- |
| `tar.create({file, portable, cwd, prefix}, [dir])` (`app-builder-lib` `targets/archive.js`, real `tar()` for `tar.gz`) | `electron-builder` tar/archive targets | pass | pass |
| `tar.extract({file, cwd, strip: 1})` (`app-builder-lib` `util/electronGet.js`, real `extractArchive()` on a `.tar.gz`) | Electron/toolset download unpack | pass | pass |
| `tar.extract({file, strip, filter, onwarn, cwd})` (`node-gyp` `install --tarball`) | node-gyp with a local header tarball | pass | pass |
| `pipeline(res.body, ShaSum, tar.extract({strip, cwd, filter, onwarn}))` (`node-gyp` `install`, header download) | node-gyp default header download | pass | **fail**: `TypeError: extract needs input or file` |

**The one incompatibility.** node-gyp's download path treats `tar.extract()` as a writable
stream. In tar 8 it returns a promise, so the pipeline throws. Only node-gyp's header
download is affected, and only through `@electron/rebuild`, which is a dev dependency used by
`apps/desktop/scripts/rebuild-native.mjs`. Nothing in the repo or CI calls that script
(`rebuildNodePty` has no caller; `matrix-builder.json`, `matrix-release-builder.json` and the
updater gates set `npmRebuild: false`). The failure is loud, not silent. A header comment in
the script records the limit.

Workarounds if someone needs `rebuild-native.mjs` before upstream catches up: give node-gyp
a local header tarball (`--tarball`, tested above), or run it from a checkout that pins
`tar` back to 7.5.x for that one task (that checkout will fail the OSV scan).

Revisit when `node-gyp` (or `@electron/rebuild`) declares `tar@^8`; then the limit and the
comment in `rebuild-native.mjs` go away.

### Lock regeneration and verification

```bash
npx -y npm@11.19.1 install --package-lock-only --ignore-scripts
npx -y npm@11.19.1 update tar --package-lock-only --ignore-scripts
```

A second `install --package-lock-only` leaves the lock unchanged.

- `npx -y npm@11.19.1 ci --dry-run --ignore-scripts`: passes.
- `osv-scanner` 2.3.8 (darwin_arm64 build of the CI pin, checksum from the release
  `osv-scanner_SHA256SUMS`) with `--lockfile=uv.lock --lockfile=package-lock.json`: "No
  issues found" (the existing unused-ignore note for `GHSA-fc5q-39xc-vjpf` remains).
- The OSV API lists the 14 advisories above for tar 7.5.21 and none for 8.0.2.
- A full `electron-builder` packaging run was not done: the disk had 4.7 to 5.4 GiB free,
  below the 6 GiB floor for a packaging run. The two `app-builder-lib` entry points that
  call `tar` were run directly instead (table above). The scratch installs were deleted.
