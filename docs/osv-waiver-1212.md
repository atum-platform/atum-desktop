# OSV dependency fixes and waiver (12 Dec 2026)

- **Owner approval:** 2026-12-12, Minh: "yes". Fix the simple advisories now, waive `glob` and the npm bundled in the app's Node runtime, and pick those up with the next Node runtime update.
- **Decision 2026-12-12:** owner delegated ("go with your judgement"); ruling: fix natively, with a bridge waiver expiring 2026-12-26. This covers Waiver 2 (the npm toolchains reachable through `npx`), after review showed that their `tar` is reachable.
- **Expiry:**
  - `glob` (Waiver 1): 2027-01-15. The scanner exception expires on that date, so the check fails again if nothing has changed.
  - npm/`tar` (Waiver 2): hard expiry **2026-12-26**. These trees are not scanner-visible, so this document is the only expiry record.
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

- **npm:** `.npmrc` sets `min-release-age=14`. At bump time cross-spawn 7.1.2 was 13.9 days old, so a dated `min-release-age-exclude[]=cross-spawn` entry was added in the file's existing style. 7.1.2 was published 2026-11-29T03:57Z, so the entry can be removed on or after 2026-12-13 10:57 ICT. minimatch was already excluded.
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
  1. Migrate `apps/desktop` to `@electron/asar` 4.x. It declares `glob ^14.0.2` and `minimatch ^11.0.1`, so the lock must resolve `glob >=14.0.6`. A resolved 14.0.2 to 14.0.5 would still match the advisory.
  2. Remove the Windows-only `electron-winstaller` → `temp` → `rimraf@2` chain. That needs an upstream `electron-winstaller` that drops `temp`; 5.4.4 still requires `@electron/asar ^3.2.1` and `temp ^0.9.0`. The alternative is to exclude Squirrel.Windows from the dependency tree.
- **Scanner mechanism:** an `[[IgnoredVulns]]` entry in `osv-scanner.toml` with `ignoreUntil = 2027-01-15` and a `reason` that points here. Expiry was verified: the same config with a past date reports the finding again and exits 1.

## Waiver 2 (bridge, hard expiry 2026-12-26): npm toolchains reachable through `npx`

The desktop agent can run `npx` and `npm` through two separate npm copies. Both bundle a `tar` with open advisories, and **`tar` is reachable through `npx` on both paths**.

| | Path A: Hermes PM npm | Path B: staged runtime npm |
|---|---|---|
| npm | **12.0.2** | **10.9.4** (bundled in Node 22.22.0) |
| Its `tar` | 7.5.19: 20 matches (19 High, 1 Moderate) | 6.2.1: 25 matches; 7.4.3: 27 matches (worst Critical) |
| Pinned in | `pm/lock.json:512-519` (`npm-12.0.2.tgz`, sha256 `5dbb86c7…a1dc67`) | `apps/desktop/browser-runtime.json` (`node-v22.22.0-darwin-arm64.tar.gz`) |
| Used by | Standard MCP stdio launches with a bare `npx`, `npm` or `node` command | Anything that picks `npx`/`npm` from the backend `PATH`, or names this copy by absolute path |
| Whole tree (OSV) | 144 packages; 50 matches across 50 unique advisory IDs | 193 packages; 85 matches across 59 unique advisory IDs |
| Fix path | Repin `npm` in `pm/lock.json` once an npm release ships a fixed `tar` (none does yet) | Bump the Node pin in `browser-runtime.json` |

Fixing one path leaves the other exposed. In particular, updating the browser-runtime Node pin alone does nothing for Path A.

Neither tree has a lockfile. The CI OSV job scans only `uv.lock` and `package-lock.json`, and `osv-scanner scan source -r` on either tree finds 0 packages. So no `osv-scanner.toml` entry applies, none was invented, and this document is the waiver record and the only place the 2026-12-26 expiry is recorded.

### Path A: Hermes PM npm 12.0.2 (standard MCP launches)

- **Launcher:**
  - Every stdio MCP server command goes through `_resolve_stdio_command` (`tools/mcp_tool_transport.py:128`, `tools/mcp_tool_config.py:366-387`).
  - Bare `npx`, `npm` and `node` map to PM's `npm` package (`_MANAGED_LAUNCHERS`, `tools/mcp_tool_config.py:260`).
  - `_managed_launcher` (`tools/mcp_tool_config.py:263-284`) runs `pm.ensure("npm")` and resolves the command only within PM's npm and Node dirs, never the user's copy. Those dirs are then moved to the front of the child's `PATH` (`:384-387`).
- **Which npm wins:** `compose_env` (`pm/package.py:25-53`) puts a package's dirs ahead of its dependencies' dirs. PM's npm 12.0.2 therefore shadows the npm 11.20.0 bundled in PM's Node 26.12.1. That bundled npm only runs the self-install of the verified npm tarball (`pm/packages.py:659-664`: `--offline --ignore-scripts`), which extracts no registry packages.
- **Archive checked 2026-12-12:**
  - The registry's `npm-12.0.2.tgz` hashes to `5dbb86c71d07a1957f2e90734092dd6a58bdcd9ebc2d8d41ca1c6e6a21d364e1`, matching `pm/lock.json`.
  - Its `package.json` declares `tar ^7.5.19`.
  - `node_modules/tar/package.json` is 7.5.19.
  - `pacote` loads that `tar` (`node_modules/pacote/lib/fetcher.js`, `lib/dir.js`).
- **Inventory:** every `node_modules/**/package.json` name and version in the unpacked tarball was posted to `https://api.osv.dev/v1/querybatch`.

| Package@version (in npm 12.0.2) | Matches | Severities | Examples |
|---|---|---|---|
| tar@7.5.19 | 20 | 19 High, 1 Moderate | GHSA-3wwj-8j6r-q339 (High, extraction escape, fixed only in 8.0.0), GHSA-343g-5v7x-x325, GHSA-4pf9-5fpx-xmr6 |
| undici@6.27.0 | 11 | 4 High, 6 Moderate, 1 Low | GHSA-2m5v-pch6-74hx, GHSA-3wwx-pv8p-q78v |
| ip-address@10.2.0 | 8 | 1 High, 7 Moderate | GHSA-mwp4-54f8-5fhr, GHSA-h3mg-xc3c-68pw |
| brace-expansion@5.0.7 | 5 | 4 High, 1 Moderate | GHSA-mh99-v99m-4gvg, GHSA-6j4f-fj2g-mc7p |
| glob@13.0.6 | 3 | 3 Moderate | GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g, GHSA-qxr8-q827-836c |
| minimatch@10.2.5 | 2 | 2 Moderate | GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 |
| postcss-selector-parser@7.1.4 | 1 | Moderate | GHSA-rj75-hqrm-r3gf |

### Path B: staged npm 10.9.4 in the app's Node 22.22.0 runtime

- **Where it comes from:** `apps/desktop/browser-runtime.json` pins `node-v22.22.0-darwin-arm64.tar.gz`. `apps/desktop/scripts/stage-bundled-runtime.mjs:435-449` copies that archive's `lib/node_modules/npm` and links `bin/npm` and `bin/npx`. They ship under `Contents/Resources/runtime/browser/node/lib/node_modules/npm/node_modules`.
- **How it is reached:** the runtime's `node/bin` is placed first on the assistant backend's `PATH` (`apps/desktop/electron/bundled-runtime.ts:363`). A bare `npx`/`npm` that does not go through the MCP launcher above, or a command that names this copy directly, runs npm 10.9.4.
- **Inventory:** taken from the installed `Atum Matrix Candidate.app` on 2026-12-12 by the same querybatch method (re-run during this revision with the same result). It found 193 packages and 85 package-version/advisory matches across 59 unique advisory IDs. Several advisories match more than one package version; for example, both `tar` copies match GHSA-23hp-3jrh-7fpw.

| Package@version (in npm 10.9.4) | Matches | Worst | Examples |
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

### Reachability and justification

The original approval assumed that "no reachable call path has been found". That is wrong for `tar` on both paths, and it is withdrawn for them.

- **`tar`, `pacote` and `sigstore`: reachable on both paths.**
  - npm and npx are there on purpose, so MCP servers and skills can run through `npx` (`stage-bundled-runtime.mjs:435-437`, and the PM launcher above).
  - An `npx <pkg>` or `npm install` run that has to install packages fetches registry tarballs and extracts them with that npm's `pacote` and `tar`. Runs that find everything in the npx cache or a local `node_modules/.bin` can skip extraction.
  - A malicious or compromised tarball could therefore trigger `tar`'s extraction bugs, such as the path-traversal and hardlink/symlink escapes in GHSA-3wwj-8j6r-q339. These could write files outside the cache as the user. Denial-of-service hangs and crashes are also possible.
- **Why a bridge waiver is acceptable:** the added risk is limited.
  - `npx <pkg>` already executes the fetched package's code, and its dependencies' install scripts, as the user. A malicious package does not need a `tar` bug to do harm.
  - The extra exposure is tarballs that npm extracts but whose code never runs, plus crashes of the `npx` call itself.
  - No new control was added. The practical mitigation is current behavior: only package specs that the user or the skill/MCP catalogue has chosen are run.
- **Path B, not reachable for these advisories** (traced in npm 10.9.4 only; not re-traced in npm 12.0.2):
  - **cross-spawn 7.0.6:** all three advisories concern `cmd.exe` and batch-file escaping on Windows. `lib/parse.js:28` returns the command unchanged when `process.platform !== 'win32'`, and the runtime ships only for `darwin`/`arm64` (`browser-runtime.json` `target`).
  - **glob 10.4.5:**
    - npm's glob callers are `lib/commands/help*.js`, `cacache/lib/{rm,verify,util/glob}.js` and `@npmcli/map-workspaces`. None passes an `AbortSignal` (GHSA-3g3m).
    - Only `map-workspaces` passes `ignore`, and those patterns are relative (`**/node_modules/**` plus the negated workspace globs). GHSA-c6wh needs absolute ones.
    - glob's own CLI (GHSA-5j98) isn't exposed: `runtime/browser/node/bin` contains only `node`, `npm` and `npx`.

### Fix path (separate follow-up lane)

The real fix is a separate follow-up lane targeting the first release after 0.20.76. It does two things:

1. Bump both bundled npm copies (PM's npm pin and the staged Node runtime) to releases with a patched `tar`.
2. Extend the OSV scan to cover the bundled npm's own `node_modules` for both trees, so these findings and their expiry become scanner-visible.

This waiver expires on 2026-12-26 whether or not that lane has landed. After that date the waiver is void, and shipping needs either the fix or a new owner decision.

**Path A (PM npm).** No npm release ships a fixed `tar` yet. Every advisory in the GHSA-3wwj-8j6r-q339 family is fixed only in tar 8.x, and npm still declares `tar ^7`. Checked against the registry on 2026-12-12:

| npm | Published | Declares | Tree (OSV) |
|---|---|---|---|
| 12.0.2 (current PM pin) | 2026-07-29 | `tar ^7.5.19` | 50 matches (tar@7.5.19 ×20) |
| 12.2.3 (`latest`) | 2026-11-18 | `tar ^7.5.22` | 28 matches (tar@7.5.22 ×23, glob@13.0.6 ×3, minimatch@10.2.5 ×2) |

- npm 12.2.3 clears the 14-day age rule. It removes the undici, ip-address, brace-expansion and postcss-selector-parser findings.
- It does not fix `tar`: tar@7.5.22 matches 23 advisories (22 High), including GHSA-3wwj-8j6r-q339.
- So repinning PM to 12.2.3 is an optional interim reduction, not the recommended `tar` fix. The pin change would be `pm/lock.json` `npm.version` `12.2.3`, `url` `https://registry.npmjs.org/npm/-/npm-12.2.3.tgz`, `sha256` `fa0711dd513fa1386bbad3962a292cb813461cb57dedf07d6eb7efe76dffe897`. That hash was computed from the downloaded tarball, whose SHA-1 matches the registry's `dist.shasum`.
- The recommended follow-up is to repin to the first npm release that declares `tar ^8`, once it is 14 days old.

**Path B (staged runtime npm).** Upgrade the bundled Node runtime and its npm. The npm builds in the current Node releases were inventoried the same way:

| Node release (2026-12-07, security) | Bundled npm | OSV matches in npm's tree |
|---|---|---|
| 22.22.0 (current pin) | 10.9.4 | 85 |
| 22.24.0 | 10.9.9 | 51 (tar@7.5.22 ×23, brace-expansion ×7, ip-address ×6, cross-spawn ×3, …) |
| 24.24.0 / 26.15.0 | 11.21.3 | 28 (tar@7.5.22 ×23, glob@13.0.6 ×3, minimatch@10.2.5 ×2) |

- No current Node release clears `tar`, for the same reason as Path A.
- Moving to Node 24 LTS (npm 11.21.3) cuts the count to 28.
- The bump requires editing the pinned version and checksums in `browser-runtime.json`, and the hard-coded `22.22.0` checks in `stage-bundled-runtime.mjs:82-83`.
- Under the 14-day release-age rule, the 2026-12-07 releases become eligible on 2026-12-21.

**Both paths.** If `tar` must be cleared before npm adopts tar 8, the remaining option is to override npm's bundled `tar` while staging or installing. That is a custom patch to a vendored tool and was not done here.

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

### Waiver 2 revision (2026-12-12, after cross-family review)

- Read the PM launcher code cited under Path A. Downloaded `npm-12.0.2.tgz` and `npm-12.2.3.tgz` from the registry: the 12.0.2 sha256 matches `pm/lock.json`, and the 12.2.3 SHA-1 matches the registry `dist.shasum`. Read both tarballs' `tar` manifests and ran each tree through OSV querybatch.
- Re-ran the npm 10.9.4 inventory against the installed candidate app. It again found 193 packages and 85 matches across 59 unique IDs.
- With this revision, `osv-scanner scan source --lockfile=uv.lock --lockfile=package-lock.json` (2.3.8, checksum-verified darwin-arm64) still reports "No issues found" and exits 0. The two bundled npm trees are outside its scope, as described above.
