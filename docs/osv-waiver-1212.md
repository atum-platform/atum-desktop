# OSV dependency fixes and waiver (12 Dec 2026)

- **Owner approval:** 2026-12-12, Minh: "yes". Fix the simple advisories now, waive `glob` and the npm bundled in the app's Node runtime, and pick those up with the next Node runtime update.
- **Revisit by:** 2027-01-15. The `glob` scanner exception expires on that date, so the check fails again if nothing has changed.
- **Previous OSV note:** [security/2026-12-01-osv-react-router-cross-spawn.md](security/2026-12-01-osv-react-router-cross-spawn.md)

## Scan result

The "Public dependency OSV scan" job (`.github/workflows/public-client.yml`, `dependency-audit`) was run locally with the same OSV Scanner 2.3.8 release. The darwin-arm64 binary was checked against the release `SHA256SUMS`, which also lists the Linux checksum the workflow pins. The command was `osv-scanner scan source --lockfile=uv.lock --lockfile=package-lock.json`.

| State | Findings | Exit |
|---|---|---|
| `origin/main` (`d25e123c`) | 33: filelock ×30, cross-spawn ×1, glob ×1, minimatch ×1 | 1 |
| After the bumps | 1: glob GHSA-c6wh-w8c3-cv3g | 1 |
| After the bumps and the `glob` waiver | 0 ("No issues found") | 0 |

The existing `GHSA-fc5q-39xc-vjpf` (picomatch) entry in `osv-scanner.toml` is reported as unused. It was left unchanged.

## Fixed in this change

| Package | Before → after | Advisories | How |
|---|---|---|---|
| cross-spawn (npm, dev) | 7.1.0 → 7.1.2 | GHSA-w3gc-668g-rf8f (High; fixed in 7.1.1) | Root `overrides` pin. 7.1.2 only adds a fix on top of 7.1.1 for a Windows batch-file regression that 7.1.1 introduced; the tarballs were diffed. |
| minimatch (npm, dev) | 11.0.8 → 11.0.10 | GHSA-3924-r96c-gp9w (Low; 11.0.6 to before 11.0.10) | Root `overrides` for `minimatch@9` and `minimatch@10`. |
| filelock (PyPI) | 4.2.9 → 4.3.2 | 30 advisories (GHSA-22wc-j8c9-7gxg family; highest fix 4.3.0) | `uv lock --upgrade-package filelock==4.3.2` with uv 0.13.5 (the version pinned in `pm/lock.json`). The `[tool.uv] constraint-dependencies` floor was raised to `filelock>=4.3.0,<5`. |

Release-age rules:

- **npm:** `.npmrc` sets `min-release-age=14`. At bump time cross-spawn 7.1.2 was 13.9 days old, so a dated `min-release-age-exclude[]=cross-spawn` entry was added in the file's existing style. Remove it after 2026-12-13. minimatch was already excluded.
- **Python:** `exclude-newer = "3 days"` applies. filelock 4.3.2 was released 2026-11-27, so it also meets the 14-day npm window.

The lockfile diff is limited to those packages, with one exception. npm also rewrote the `packages/atum-kit` peer-dependency metadata to add `react-dom`. That entry was already declared in `packages/atum-kit/package.json` (#277) but the lock had drifted, and npm regenerates it on any lock write.

## Waiver 1: glob 7.2.3 (npm, dev): GHSA-c6wh-w8c3-cv3g

- **Advisory:** GHSA-c6wh-w8c3-cv3g / CVE-2026-144291, Medium. An absolute `ignore` pattern is silently bypassed when the `root`/`cwd` path contains braces. Affects all versions before 14.0.6, and there is no 7.x fix.
- **Where it comes from:** `package-lock.json`, dev only:
  - `apps/desktop` → `@electron/asar@3.4.1` → `glob@7.2.3`
  - `electron-builder` → `app-builder-lib` → `electron-builder-squirrel-windows` → `electron-winstaller@5.4.0` → `temp@0.9.4` → `rimraf@2.6.3` → `glob@7.2.3`
- **Why it isn't a lockfile-only fix:** glob 14 removed the callback API. `@electron/asar` 3.x calls `promisify(glob)` (`lib/crawlfs.js:35`), and `temp@0.9.4` pins `rimraf ~2.6.2`, which needs `glob ^7.1.3`.
- **Why it's not reachable:** the advisory needs a caller that passes `ignore` with an absolute pattern while `root`/`cwd` contains braces. No caller passes `ignore` at all:
  - **@electron/asar:** `crawl()` calls `glob(dir, options)` (`lib/crawlfs.js:51`). `options` is `globOptions` with only `dot` set (`lib/asar.js:68-69`). That path runs only through `createPackage*`:
    - electron-builder writes `app.asar` with `createPackageFromStreams` (`app-builder-lib/out/asar/asarUtil.js:64`), which doesn't use glob.
    - Our scripts only call `extractFile` and `listPackage` (`apps/desktop/scripts/matrix-after-pack.mjs:2`, `third-party-notices.mjs:34`, `audit-matrix-ship-artifact.mjs:9`). `createPackage` appears only in a test fixture (`audit-matrix-ship-artifact.test.mjs:6`).
    - `@electron/universal` calls `createPackageWithOptions(x64Dir, …, { unpack })` only for universal builds. We don't build those: the mac targets are arm64 `dmg`/`zip`.
  - **rimraf 2.6.3:** calls glob with `{ nosort: true, silent: true }` (`rimraf.js:10-13`), and only on the Windows Squirrel installer path. We ship no Windows target: `matrix-builder.json` and `matrix-release-builder.json` have no `win` config.
  - **Packaging:** glob is a dev dependency only. `matrix-builder.json` `files` excludes `node_modules`, and electron-builder adds back only production dependencies, so glob never ships in `app.asar`.
- **Fix path:**
  1. Migrate `apps/desktop` to `@electron/asar` 4.x (which depends on `glob ^14.0.2` and `minimatch ^11.0.1`).
  2. Remove the Windows-only `electron-winstaller` → `temp` → `rimraf@2` chain. That needs an upstream `electron-winstaller` that drops `temp`; 5.4.4 still requires `@electron/asar ^3.2.1` and `temp ^0.9.0`. The alternative is to exclude Squirrel.Windows from the dependency tree.
- **Scanner mechanism:** an `[[IgnoredVulns]]` entry in `osv-scanner.toml` with `ignoreUntil = 2027-01-15` and a `reason` that points here. Expiry was verified: the same config with a past date reports the finding again and exits 1.

## Waiver 2: npm 10.9.4 bundled in the app's Node 22.22.0 runtime

- **Where it comes from:** `apps/desktop/browser-runtime.json` pins `node-v22.22.0-darwin-arm64.tar.gz`. `apps/desktop/scripts/stage-bundled-runtime.mjs:435-449` copies that archive's `lib/node_modules/npm` and links `bin/npm` and `bin/npx`. They ship under `Contents/Resources/runtime/browser/node/lib/node_modules/npm/node_modules`.
- **Not covered by the CI scan:** the OSV job scans only `uv.lock` and `package-lock.json`. The bundled npm tree has no lockfile, so `osv-scanner scan source -r` on it finds 0 packages. No `osv-scanner.toml` entry applies, and none was invented; this document is the waiver record.
- **Inventory:** taken from the installed `Atum Matrix Candidate.app` on 2026-12-12, by collecting every `node_modules/**/package.json` name and version and posting them to `https://api.osv.dev/v1/querybatch`. It found 193 packages and 85 advisories:

| Package@version (in npm 10.9.4) | Advisories | Worst | Examples |
|---|---|---|---|
| tar@7.4.3 (cacache, node-gyp) | 27 | Critical | GHSA-23hp-3jrh-7fpw, GHSA-34x7-hfp2-rc4v, GHSA-8qq5-rm4j-mr97 |
| tar@6.2.1 | 25 | Critical | GHSA-23hp-3jrh-7fpw, GHSA-83g3-92jg-28cx, GHSA-hqgx-p3r3-2cfg |
| brace-expansion@2.0.2 | 7 | High | GHSA-3jxr-9vmj-r5cp, GHSA-mh99-v99m-4gvg |
| ip-address@9.0.5 | 6 | High | GHSA-mwp4-54f8-5fhr, GHSA-v2v4-37r5-5v8g |
| minimatch@9.0.5 | 5 | High | GHSA-23c5-xmqv-rm74, GHSA-3ppc-4f35-3m26 |
| cross-spawn@7.0.6 | 3 | Critical | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f |
| glob@10.4.5 | 3 | High | GHSA-5j98-mcp5-4vw2, GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g |
| picomatch@4.0.2 (tinyglobby) | 2 | High | GHSA-c2c7-rcm5-vvqj, GHSA-3v7f-55p6-f55p |
| postcss-selector-parser@7.1.0 | 2 | Moderate | GHSA-rj75-hqrm-r3gf, GHSA-w9m9-85wc-3x92 |
| pacote@19.0.1, pacote@20.0.0 | 1 each | High | GHSA-w4pp-8pjf-rmxw |
| sigstore@3.1.0 | 1 | High | GHSA-52v5-jr5w-gjxr |
| @sigstore/core@2.0.0 | 1 | Moderate | GHSA-jfc7-64v2-mr8c |
| diff@5.2.0 | 1 | Low | GHSA-73rr-hh4g-fpgx |

### Reachability (corrects the approval premise)

The approval was given on the understanding that "no reachable call path has been found". That holds for the two packages it named, but not for the whole bundled npm:

- **cross-spawn 7.0.6: not reachable.** All three advisories concern `cmd.exe` and batch-file escaping on Windows. `lib/parse.js:28` returns the command unchanged when `process.platform !== 'win32'`, and the runtime ships only for `darwin`/`arm64` (`browser-runtime.json` `target`).
- **glob 10.4.5: not reachable for these advisories.**
  - npm's glob callers are `lib/commands/help*.js`, `cacache/lib/{rm,verify,util/glob}.js` and `@npmcli/map-workspaces`. None passes an `AbortSignal` (GHSA-3g3m).
  - Only `map-workspaces` passes `ignore`, and those are relative patterns (`**/node_modules/**` plus the negated workspace globs). GHSA-c6wh needs absolute ones.
  - glob's own CLI (GHSA-5j98) isn't exposed: `runtime/browser/node/bin` contains only `node`, `npm` and `npx`.
- **tar, pacote, sigstore and the rest: reachable.**
  - npm and npx ship on purpose so MCP servers and skills can run through `npx` (`stage-bundled-runtime.mjs:435-437`).
  - The runtime's `node/bin` is placed on the assistant backend's `PATH` (`apps/desktop/electron/bundled-runtime.ts:363`).
  - Every `npx <pkg>` or `npm install` fetches registry tarballs and extracts them with this npm's `pacote` and `tar`.
  - A malicious or compromised package tarball could therefore trigger tar's extraction bugs: path traversal and hardlink/symlink escapes, which could write files outside the cache as the user, plus denial-of-service hangs and crashes.
  - The added risk is limited, because running `npx <pkg>` already executes that package's code and its dependencies' install scripts as the user. The real extra exposure is tarballs that npm extracts but that the user did not choose to run, plus crashes of the npx call itself.
- The owner should reconfirm the waiver with this correction in view. Until the runtime update, the practical mitigation is to run only `npx` package specs the user or the skill/MCP catalogue has chosen; this is current behavior and no new control was added.

### Fix path

Upgrade the bundled Node runtime and its npm. The npm builds in the current Node releases were inventoried the same way:

| Node release (2026-12-07, security) | Bundled npm | OSV advisories in npm's tree |
|---|---|---|
| 22.22.0 (current pin) | 10.9.4 | 85 |
| 22.24.0 | 10.9.9 | 51 (tar@7.5.22 ×23, brace-expansion ×7, ip-address ×6, cross-spawn ×3, …) |
| 24.24.0 / 26.15.0 | 11.21.3 | 28 (tar@7.5.22 ×23, glob@13.0.6 ×3, minimatch@10.2.5 ×2) |

- No current Node release clears `tar`: many of its fixes exist only in tar 8.x, which npm has not adopted.
- Moving to Node 24 LTS (npm 11.21.3) cuts the count to 28.
- The bump requires editing the pinned version and checksums in `browser-runtime.json` and the hard-coded `22.22.0` checks in `stage-bundled-runtime.mjs:82-83`.
- Under the 14-day release-age rule, the 2026-12-07 releases become eligible on 2026-12-21.
- If tar must be cleared before npm adopts tar 8, the remaining option is to override npm's bundled `tar` while staging. That is a custom patch to a vendored tool and was not done here.

## Verification (2026-12-12, Node 24.21.0 / npm 11.19.0)

- `npm ci --dry-run --ignore-scripts` exited 0, so the lock and manifests are in sync. `npm install --ignore-scripts` reified cross-spawn 7.1.2 and minimatch 11.0.10. A full `npm ci` was not run because of Mac disk pressure; hosted CI runs `npm ci`.
- `npx tsc --noEmit -p apps/desktop` exited 0.
- A build-tool smoke script exercised:
  - `cross-spawn` directly;
  - `builder-util` `exec`/`spawn`;
  - `@malept/cross-spawn-promise` (used by `@electron/rebuild`);
  - app-builder-lib's `FileMatcher` with the real `matrix-builder.json` `files` patterns (minimatch 11.0.10);
  - typescript-estree's minimatch.

  It passed. `cross-env` and `electron-builder --version` also ran.
- `eslint electron/ 'scripts/**/*.ts'` in `apps/desktop` reported 0 errors.
- Vitest passed: `audit-matrix-ship-artifact.test.mjs` (33 tests; exercises `@electron/asar` `createPackage`, which is the glob 7 path), plus `third-party-notices.test.mjs` and `audit-runtime-licenses.test.mjs` (46 tests). `node --test scripts/atum-branding.test.mjs` passed 4/4.
- Python:
  - `uv lock --check` (uv 0.13.5, CPython 3.14) exited 0.
  - In a scratch 3.14 venv with filelock 4.3.2 and the locked huggingface-hub 1.24.0, these all worked: `FileLock` acquire/contention/timeout, `SoftFileLock`, and huggingface-hub's `WeakFileLock`.
  - A full `uv sync` was not run because it pulls torch, which is too large for the disk at the time.
