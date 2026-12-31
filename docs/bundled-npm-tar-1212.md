# Bundled npm `tar`: native bumps and OSV scan coverage (2026-12-12)

The Platform MASTER ruled on 2026-12-12 (the owner delegated the decision): "Fix it; don't waive it on a false premise." This change is the native fix for the npm copies the app bundles, which carry vulnerable `tar`. It bumps the pinned npm and the pinned Node runtime to current releases, with no shim and no patch to a vendored tree. It also closes the gap that kept those trees out of the CI OSV scan, and makes that scan count toward a required check.

Target release: the first one after 0.20.76. Bridge waiver: PR #350, which expires 2026-12-26 (see [Waiver expiry](#waiver-expiry-2026-12-26-0000-utc)).

Revision 2 (after cross-family review R1) changes three things:

- The browser runtime stays on the **Node 22** line (22.23.5), not Node 26, because of the macOS floor.
- The bundled scan now **gates the required `hermes` check**.
- **PM Node's own npm** is part of the inventory.

## Semver follow-up (2026-12-16)

[GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) adds two findings to the December 12 inventory below. The bundled scan now has 61 dated advisory entries. The new entry expires with the others on December 26.

- `hermes-pm-node-npm` ships semver 7.8.5. PM Node 26.15.0 (eligible December 21) carries npm 11.21.3 with semver 7.8.6. After that upgrade, keep the entry for the browser runtime only.
- `browser-runtime-npm` ships semver 7.7.4. Node 22.24.0 still bundles npm 10.9.9. Remove the entry once both Node archives carry a fix. No Node 22 release yet includes npm 10.9.11.
- `hermes-pm-npm` already ships semver 7.8.6 in npm 12.2.3.

The repository lock uses semver 5.7.3, 6.3.2 and 7.8.6 without a waiver. The root, desktop and Hermes Ink pin 7.8.6. The root npm overrides point `app-builder-lib` and `electron-updater` at that pin for semver 7 because both declare `~7.7.3`. Remove each override when its upstream range accepts the fixed version.

## Bundled npm follow-up (2026-12-22)

Two new bundled-npm advisories ([GHSA-f27v-pv5m-c5g6](https://github.com/advisories/GHSA-f27v-pv5m-c5g6) in `http-cache-semantics@4.2.0` and [GHSA-fc4x-77cm-c82f](https://github.com/advisories/GHSA-fc4x-77cm-c82f) in `promzard@2.0.0 / 3.0.1 / 4.0.0`) published on 2026-12-22 are scoped to the existing `2026-12-26` bridge waiver cutoff in `osv-scanner-bundled-npm.toml`:

- `GHSA-f27v-pv5m-c5g6` (`http-cache-semantics@4.2.0`, fixed in `4.3.0`) affects `browser-runtime-npm` and `hermes-pm-node-npm` only (`hermes-pm-npm` npm 12.2.3 is unaffected); remove once the Node archive pins upgrade.
- `GHSA-fc4x-77cm-c82f` (`promzard`, `last_affected` 4.0.0) has no fixed upstream release yet and is reachable only via interactive `npm init` (`init-package-json`), not bare `npx` or `npm install`.

## Pre-Dec-26 remediation & pin upgrade (2026-12-23)

Executed before the `2026-12-26 00:00 UTC` (`07:00 ICT`) waiver cutoff so the required `hermes` / `bundled-npm-audit` check stays green without adding any undated waiver or patching vendored tools.

### Upstream release check (2026-12-23)

- **npm registry (`https://registry.npmjs.org/npm`):** `latest` / `next-12` is still `12.2.3` (`2026-11-18`), `next-11` is `11.21.3` (`2026-11-18`), and `next-10` is `10.9.11` (`2026-11-18`). All three still declare `dependencies.tar: "^7.5.22"` — no npm release bundles `tar >= 8` yet. Hermes PM npm remains pinned at `12.2.3`.
- **Node.js 26.x:** `v26.15.0` (`2026-12-07`, LTS Lithium, bundled npm `11.21.3`, `minos 13.5`) cleared the 14-day release-age rule on `2026-12-21`. (`v26.15.1`, released `2026-12-17`, is only 6 days old and bundles the same npm `11.21.3`.)
- **Node.js 22.x:** `v22.24.0` (`2026-12-07`, LTS Jod security release, bundled npm `10.9.9`, `minos 11.0`) cleared the 14-day rule on `2026-12-21`. No newer Node 22 release exists, and no Node 22 release bundles npm `10.9.11+` yet.

### Pin upgrades applied

| Path | Old pin | New pin | SHA-256 verification | `minos` | Findings before → after |
|---|---|---|---|---|---|
| `hermes-pm-npm` (`pm/lock.json` `packages.npm`) | `12.2.3` | `12.2.3` (unchanged, already `latest`) | Matched `pm/lock.json` pin | n/a (JS) | 28 → 29 (+1 new `GHSA-67xj-gfww-g738`, -1 withdrawn `GHSA-c6wh-w8c3-cv3g`, +1 Dec-22 `promzard`) |
| `hermes-pm-node-npm` (`pm/lock.json` `packages.node`) | `26.12.1` (npm `11.20.0`) | **`26.15.0`** (npm **`11.21.3`**) | All 8 official/musl targets verified against `nodejs.org/dist/v26.15.0/SHASUMS256.txt` & `unofficial-builds.nodejs.org/.../v26.15.0/SHASUMS256.txt` (`linux-arm64-bionic` retains Termux pool `26.4.0-1` since `26.15.0-1` is 404) | **`13.5`** (`<= 13.5`) | **47 → 29** (-19 cleared by npm `11.21.3` + withdrawn glob, +1 new `GHSA-67xj-gfww-g738`) |
| `browser-runtime-npm` (`apps/desktop/browser-runtime.json`) | `22.23.5` (npm `10.9.9`) | **`22.24.0`** (npm `10.9.9`) | Archive `3c50870c…14a75b5b` matched `SHASUMS256.txt`; `bin/node` `4f84c061…eca045ea92` | **`11.0`** (`<= 13.5`) | 53 → 54 (-1 withdrawn glob, +1 new `GHSA-67xj-gfww-g738`) |

- Browser-runtime stays on the tested Node 22 LTS line (`22.24.0`, `minos 11.0`) per the Dec 12 owner decision that a Node major upgrade requires its own runtime and packaging checks. `BUNDLED_NODE_VERSION` (`apps/desktop/scripts/stage-bundled-runtime.mjs`), `THIRD-PARTY.json`, and `apps/desktop/third-party/app-components.json` were updated in lockstep.

### Waiver delta (`63 → 54`, new expiry `2027-01-09 00:00 UTC`)

- **Deleted 10 cleared entries** from `osv-scanner-bundled-npm.toml`:
  - 8 `undici@6.28.0` advisories cleared by PM Node `26.15.0` (`npm 11.21.3`): `GHSA-2m5v-pch6-74hx`, `GHSA-3wwx-pv8p-q78v`, `GHSA-4qv8-2p9j-2685`, `GHSA-9fm3-97px-rjf6`, `GHSA-qrxm-fqhp-jwvm`, `GHSA-r53p-7pc4-xj5r`, `GHSA-rfgv-xxqx-mfg5`, `GHSA-xjj6-f33q-929c`.
  - 1 `ip-address@10.5.0` advisory cleared by PM Node `26.15.0` (`npm 11.21.3`): `GHSA-2vr4-cq9g-pvrc`.
  - 1 `glob` advisory no longer reported by OSV on any path: `GHSA-c6wh-w8c3-cv3g`.
- **Narrowed 10 shared entries** (`brace-expansion` ×3, `ip-address` ×4, `postcss-selector-parser` ×1, `semver` ×1, `http-cache-semantics` ×1) from `hermes-pm-node-npm + browser-runtime-npm` down to `browser-runtime-npm` only after PM Node `26.15.0` cleared them.
- **Added 1 newly published upstream-unfixed advisory**: [GHSA-67xj-gfww-g738](https://osv.dev/GHSA-67xj-gfww-g738) (`postcss-selector-parser` CVSS 5.9 Moderate, published `2026-12-22T18:42:51Z`, fixed in `6.1.6` / `7.1.8`; affects `7.1.1` in `browser-runtime-npm` and `7.1.6` in both PM paths — no npm release bundles `7.1.8` yet).
- **Rolled all 54 remaining dated waivers forward by 14 days** from `2026-12-26` to **`2027-01-09`** (`2027-01-09T00:00:00Z` / `07:00 Asia/Ho_Chi_Minh`). Zero undated entries; zero unused entries. Total filtered findings across all 3 paths: **112** (1 Critical, 82 High, 28 Moderate, 1 Low).

### Verification (2026-12-23, macOS arm64)

| Check | Result |
|---|---|
| `minos` (`otool -l bin/node`, `LC_BUILD_VERSION`): Node `22.24.0` / Node `26.15.0` | `11.0` / `13.5` (both `<= 13.5`) |
| `scripts/ci/bundled_npm_lock.py` against updated pins | pass (`hermes-pm-npm` 12.2.3 / 148 pkgs; `hermes-pm-node-npm` 11.21.3 / 144 pkgs; `browser-runtime-npm` 10.9.9 / 196 pkgs) |
| `osv-scanner` `v2.3.8` (`a8cd6507…dfc34216`) `--config=osv-scanner-bundled-npm.toml` | exit `0` ("Filtered 112 vulnerabilities from output", "No issues found", 54/54 waivers matched, 0 undated, 0 unused) |
| `pytest tests/scripts/test_bundled_npm_lock.py tests/pm/test_node_resolution.py tests/pm/test_npm_self_install.py tests/pm/test_setup_lock_format.py tests/test_engines_satisfiable.py` | 60 passed, 1 skipped |
| `ruff check .` (`ruff 0.15.10`) + `python3 scripts/check-windows-footguns.py --all` | pass (0 lint issues; 0 Windows footguns across 2,427 files) |
| Desktop Vitest (`scripts/stage-bundled-runtime.test.mjs`, `electron/bundled-runtime.test.ts`, `electron/matrix/runtime-selection.test.ts`, `scripts/audit-runtime-licenses.test.mjs`) | 4 test files, 53 passed |
| `python3 scripts/public_guard.py --base 78e54346e --head HEAD` | PASS |

## Bottom line (2026-12-12)

- **No npm release bundles a fully patched `tar` yet.** All 23 remaining `tar` advisories are fixed only in tar 8.x, except GHSA-ph3c-p786-j4rp, which is fixed in 7.5.24. The newest npm on every line (12.2.3, 11.21.3 and 10.9.11) still bundles `tar` 7.5.22. tar 8.0.0 came out on 2026-11-28, and npm has not adopted it.
- Every bundled npm is now on `tar` 7.5.22, with the same 23 `tar` advisories on each path.
  - Hermes PM npm: **50 → 28** total advisories.
  - Browser runtime npm: **85 → 51** total, and **52 → 23** for `tar`.
  - PM Node's npm is newly inventoried at **45**.
- **The CI scan now covers all three bundled npm trees, and it gates `hermes`, a required check.**
  - Every remaining advisory is printed in the job log with its reason.
  - A dated waiver (`ignoreUntil = 2026-12-26`) lets the scan pass until 2026-12-26 00:00 UTC.
  - From then on the scan fails, and so does `hermes` on every PR.

## The bundled npm paths

| Inventory name | Pin | Who runs it | Ships |
|---|---|---|---|
| `hermes-pm-npm` | `pm/lock.json` → `packages.npm` | `tools/mcp_tool_config.py` `_managed_launcher` resolves a bare `npx`/`npm`/`node` for stdio MCP servers through PM. `pm.install.env_for("npm")` puts PM npm's `bin` ahead of PM node's `bin` (`pm/package.py` `compose_env`) | Installed per machine by Hermes PM |
| `hermes-pm-node-npm` | `pm/lock.json` → `packages.node` (the npm inside the Node archive; the `darwin-arm64` artifact is scanned, because every platform's archive carries the same pure-JS npm) | `pm/packages.py` `Npm` runs `node <node>/lib/node_modules/npm/bin/npm-cli.js install --global --offline --ignore-scripts <pinned npm tarball>` to install the standalone npm above. Bare `npx` never reaches it, because PM npm's `bin` comes first on `PATH` | Installed per machine by Hermes PM, inside PM's Node |
| `browser-runtime-npm` | `apps/desktop/browser-runtime.json` → `node` (the npm inside the Node archive) | `apps/desktop/scripts/stage-bundled-runtime.mjs` `stageNodeRuntime` copies `lib/node_modules/npm` and links `bin/npm` and `bin/npx`. `apps/desktop/electron/matrix/hermes-runtime.ts` puts `bundled.nodeBin` on the assistant backend's `PATH`. `apps/desktop/electron/matrix/runtime-selection.ts` runs the packaged Local Brain on this `node` | Inside the signed app: `Contents/Resources/runtime/browser/node` |

`hermes-pm-node-npm` and `hermes-pm-npm` used to carry the same npm, so scanning one covered both. They stopped matching once PM npm moved to 12.2.3. A future bump of only one of PM's Node or PM's npm would also drop that coverage, so each is scanned separately now.

## Choosing the browser runtime Node: the macOS floor decides

The app declares macOS **13.0** (`apps/desktop/matrix-builder.json` and `matrix-release-builder.json` `mac.minimumSystemVersion`). The bundled `node` runs the assistant's `node`/`npx` and the packaged Local Brain, so its binary must load on 13.0.

Each candidate below was measured from the official `darwin-arm64` archive. Its sha256 matched `SHASUMS256.txt`. `minos` is from `otool -l bin/node` (`LC_BUILD_VERSION`). Advisory counts come from `osv-scanner` 2.3.8, run on a lockfile generated from the archive's npm tree by `scripts/ci/bundled_npm_lock.py`.

| Node | Released | Clears 14 days | `minos` | npm | `tar` advisories | All advisories |
|---|---|---|---|---|---|---|
| 22.22.0 (**old pin**) | n/a | yes | **11.0** | 10.9.4 (tar 6.2.1 + 7.4.3) | 52 | 85 |
| **22.23.5 (new pin)** | 2026-11-11 | **yes** | **11.0** | 10.9.9 (tar 7.5.22) | **23** | **51** |
| 22.24.0 | 2026-12-07 | on 2026-12-21 | 11.0 | 10.9.9 | 23 | 51 |
| 24.22.3 | 2026-11-10 | yes | 13.5 | 11.19.1 | 23 | 45 |
| 24.24.0 | 2026-12-07 | on 2026-12-21 | 13.5 | 11.21.3 | 23 | 28 |
| 26.13.1 (R1 pin) | 2026-11-10 | yes | 13.5 | 11.20.0 | 23 | 45 |
| 26.15.0 | 2026-12-07 | on 2026-12-21 | 13.5 | 11.21.3 | 23 | 28 |

Decision: **Node 22.23.5**, the newest Node 22 LTS ("Jod") release that clears the 14-day rule. It is a security release.

- **Same `tar` exposure as Node 24 or 26.** Every candidate's npm bundles tar 7.5.22, with the same 23 advisories. The difference is outside `tar`. Node 24.24.0 and 26.15.0 (npm 11.21.3) carry 5 more advisories (glob ×3, minimatch ×2). Node 22.23.5 (npm 10.9.9) carries 28 more, in npm 10's other dependencies:
  - brace-expansion ×7, ip-address ×6, cross-spawn ×3, glob ×2, minimatch ×2, picomatch ×2, postcss-selector-parser ×2;
  - pacote ×2, sigstore ×1, @sigstore/core ×1.

  The one Critical (cross-spawn GHSA-ghv9-86vm-4v8m) affects Windows batch files only. This runtime ships for macOS arm64 only.
- **Node 24 and 26 raise the floor to 13.5**, which 13.0–13.4 users could not run. Raising the product floor is an **owner decision**, recorded under [Owner decisions](#owner-decisions). Until the owner raises it, the runtime stays compatible.
- **ABI trade-off.** Node 22 is ABI 127 (`NODE_MODULE_VERSION`). Hermes PM's Node 26 is ABI 147.
  - A native addon built by the app's `npx` would not load under PM's Node, or the reverse.
  - This is the same split `main` already ships (22.22.0 next to PM's 26.12.1), so it is not a regression.
  - Hermes runs stdio MCP servers on its own Node only, and reports an ABI mismatch with a rebuild hint (`tests/tools/test_mcp_node_abi.py`).
- **Node 22.24.0** carries the 2026-12-07 Node core security fixes with the same npm. It becomes eligible on 2026-12-21 and is a follow-up. It does not change the advisory count.

`apps/desktop/scripts/stage-bundled-runtime.mjs` `BUNDLED_NODE_VERSION` pins the line. `validateBrowserRuntime` rejects any other version or URL.

The Hermes PM npm decision is unchanged from R1: **npm 12.0.2 → 12.2.3**.

- 12.2.3 is npm `latest` and is more than 14 days old.
- Its engines (`^22.22.2 || ^24.15.0 || >=26.0.0`) accept PM's Node 26.12.1.
- It was pinned with `python -m pm.cli lock --bump npm 12.2.3`.

Checksums:

- **npm 12.2.3 tarball:** the sha256 matches `pm/lock.json`, and the sha512 matched the registry `dist.integrity` (`fa0711dd…e897`).
- **Node 22.23.5 archive:**
  - sha256 `e7131995…f742f3d` matched `https://nodejs.org/dist/v22.23.5/SHASUMS256.txt`.
  - Its `.sig` verified (`Good signature`, key `5BE8A3F6C8A5C01D106C0AD820B1A390B168D356`, from `nodejs/release-keys`).
  - `bin/node` sha256 is `ff9365cc…22c53cd8`.
- **PM Node 26.12.1 `darwin-arm64` archive** (unchanged pin): sha256 `18830bf4…4a1bf660` matched `SHASUMS256.txt`.

## Before and after, per path

| Path | Before | After |
|---|---|---|
| Hermes PM npm | npm 12.0.2 / tar 7.5.19: **50** | npm 12.2.3 / tar 7.5.22: **28** (tar ×23, glob ×3, minimatch ×2) |
| Hermes PM Node's npm | Node 26.12.1, npm 11.20.0: not scanned | **45** (tar ×23, undici ×8, ip-address ×5, brace-expansion ×3, glob ×3, minimatch ×2, postcss-selector-parser ×1); pin unchanged |
| Browser runtime npm | Node 22.22.0, npm 10.9.4 / tar 6.2.1 + 7.4.3: **85** | Node 22.23.5, npm 10.9.9 / tar 7.5.22: **51** |

Across the three paths, `osv-scanner` reports 124 findings: 1 Critical, 84 High, 38 Medium and 1 Low. These come from 60 distinct advisory IDs.

### The 28 advisories no released npm fixes (27 of them on all three paths)

| Package | Advisory | Severity | Fixed in |
|---|---|---|---|
| tar@7.5.22 | GHSA-25mm-r35j-6hgm, GHSA-343g-5v7x-x325, GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6, GHSA-5qxq-cgm8-6j7r, GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945, GHSA-9239-v992-p74f, GHSA-98v3-7xjr-fg83, GHSA-9hmx-4f52-v64x, GHSA-ffhw-4r4q-5cwv, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg, GHSA-jmj2-9c5q-vw73, GHSA-mhqm-9wj8-w7r4, GHSA-mpg7-vg3p-wc3m, GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh, GHSA-xm6h-2993-3ch9 | High | tar 8.0.0 |
| tar@7.5.22 | GHSA-p96f-8xj2-g85p | Moderate | tar 8.0.0 |
| tar@7.5.22 | GHSA-7c32-79xj-j3jp | High | tar 8.0.2 |
| tar@7.5.22 | GHSA-ph3c-p786-j4rp | High | tar 7.5.24 |
| glob@13.0.6 (PM paths); glob@10.5.0 (browser runtime: the first two only) | GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g, GHSA-qxr8-q827-836c | Moderate | glob 13.0.7 / 14.0.2 / 14.0.6 |
| minimatch@10.2.5 (PM paths); minimatch@9.0.9 (browser runtime) | GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 | Moderate | minimatch 11.0.8 / 11.0.1 |

The other 32 IDs are fixed in a newer npm that these pins cannot take yet. Each one's reason in `osv-scanner-bundled-npm.toml` says which:

- **On PM Node's npm 11.20.0 (17):** cleared by npm 11.21.3, which ships with PM Node 26.14.0 and later. The follow-up is PM Node 26.15.0, eligible on 2026-12-21.
- **On the browser runtime's npm 10.9.9 (24, 9 of them also on PM Node's npm):** npm 11.21.3 and 12.2.3 carry the fix, but only Node 24 and 26 bundle those, and both need macOS 13.5. No Node 22 release does.

Exposure is as described in PR #350's `docs/osv-waiver-1212.md`.

- Each `npx <pkg>` or `npm install` extracts registry tarballs with this npm's `pacote`/`tar`, so a malicious tarball could exploit the remaining `tar` symlink, PAX and DoS bugs. Running `npx <pkg>` already executes that package's code as the user. The extra exposure is limited to tarballs that npm extracts but the user did not choose to run, plus crashes of the `npx` call itself.
- PM Node's npm extracts only PM's checksum-pinned npm tarball, offline and with `--ignore-scripts`. Its exposure is lower still.

## Scan coverage, and why it now blocks merge

Before this change, `.github/workflows/public-client.yml` `dependency-audit` scanned only `uv.lock` and `package-lock.json`. A bundled npm has no lockfile, so `osv-scanner` found 0 packages in it. `dependency-audit` is also not a required check: `main` branch protection requires only `client` and `hermes`.

Now a separate job, **`bundled-npm-audit` ("Bundled npm OSV scan")**, runs in two steps.

1. `python3 scripts/ci/bundled_npm_lock.py --out "$RUNNER_TEMP/bundled-npm"` reads the three pins (`pm/lock.json` npm and node, `apps/desktop/browser-runtime.json`) and downloads each archive.
   - It **fails on any sha256 mismatch with the pin**.
   - It reads every `node_modules/**/package.json` straight out of the archive. Nothing is extracted to disk, and nothing is vendored into the repo.
   - It **fails on an incomplete inventory** rather than writing a partial lock. That covers any unreadable manifest, any manifest without a string `name` and `version`, a root manifest that is not npm's, an npm that declares no bundled dependencies, and any of npm's `bundleDependencies` (or, failing that, `dependencies`) missing from the tree.
   - It writes one lockfileVersion 3 `package-lock.json` per path, with npm itself at `node_modules/npm`.
2. `osv-scanner scan source --config=osv-scanner-bundled-npm.toml` then runs with one `--lockfile=` per path.

The required aggregate job `hermes` now has `needs: [hermes-slice, bundled-npm-audit]`. It passes only when both results are `success`.

- **Why it now blocks merge:** a failing or skipped bundled scan fails `hermes`, which branch protection already requires. No branch-protection change is needed.
- **Why the repo-lock scan stays separate and advisory:** `dependency-audit` is red on `main` today (33 findings), until PR #350 merges. Gating only the bundled scan avoids blocking every PR on those findings. Making `dependency-audit` required is a separate decision for after #350 lands.
- **Reasoning without `act`:**
  - `hermes` runs `if: always()`, so it still runs when `bundled-npm-audit` fails.
  - Its second step, `test "${{ needs.bundled-npm-audit.result }}" = success`, then exits 1.
  - So the `hermes` status context is `failure`, and the PR is blocked.
  - Locally, the scan step's command exits 1 with an expired waiver (see Verification), which makes the job result `failure`.

How `osv-scanner-bundled-npm.toml` was built on December 12:

- It has one `[[IgnoredVulns]]` entry per advisory ID: 60 entries. There is no package override, so a **new** advisory against these packages fails immediately.
- Every entry has `ignoreUntil = 2026-12-26`.
- Each reason names every path with `package@version`, the severity, the fixed version and which pin change clears it.
- osv-scanner prints each filtered ID with its reason. The job log ends with "Filtered 124 vulnerabilities from output" and "No issues found".

## Waiver expiry: 2026-12-26 00:00 UTC

osv-scanner 2.3.8 reads the date-only TOML value `ignoreUntil = 2026-12-26` as `2026-12-26T00:00:00Z`. It ignores the entry only while the current time is before that instant. So the waivers stop at the **start** of 2026-12-26 UTC, which is 07:00 on 2026-12-26 in Asia/Ho_Chi_Minh, not at the end of that day.

Checked on 2026-12-12 at 02:10 UTC: `ignoreUntil = 2026-12-12` already failed the scan (exit 1, 124 findings), and `ignoreUntil = 2026-12-13` passed. From 2026-12-26 00:00 UTC, `hermes` fails on every PR until one of these happens:

1. **npm ships tar ≥ 8.** Check with:
   ```sh
   curl -s https://registry.npmjs.org/npm | jq -r '.["dist-tags"]'
   ```
   Then read `dependencies.tar` for that version. If it is 8 or later:
   - bump Hermes PM npm with `python -m pm.cli lock --bump npm <ver>`;
   - bump PM Node and the browser runtime's Node to the releases that carry it, keeping the browser runtime on a line whose `minos` fits the app's floor;
   - delete the waiver entries that no longer match.
2. **The owner renews a dated waiver** in `osv-scanner-bundled-npm.toml`. **Do not add an undated entry.**

Act before 2026-12-25 (Asia/Ho_Chi_Minh) so the cut-over does not block unrelated PRs.

## Owner decisions

- **macOS minimum approved December 12.** Both builder configurations will require Ventura 13.5 because PM Node 26.12.1 already requires it. This resolves the earlier compatibility constraint. The browser runtime stays at the reviewed 22.23.5 pin in this change. A later Node major upgrade requires its own runtime and packaging checks.

## Follow-ups (not in this change)

- **Browser runtime Node 22.23.5 → 22.24.0** (2026-12-07 security release, eligible on 2026-12-21). It has the same npm and the same 51 advisories.
- **Hermes PM Node 26.12.1 → 26.15.0** (eligible on 2026-12-21), with `python -m pm.cli lock --bump node 26.15.0`. Its npm 11.21.3 takes `hermes-pm-node-npm` from 45 to 28 advisories. Delete the 17 waiver entries it clears. The R1 branch's dated browser-runtime commit (`origin/wip/bundled-node-26.15.0-after-1221`) is superseded by the macOS-floor decision. Do not apply it unless the owner raises the floor.
- Overriding npm's bundled `tar` with tar 8 during staging would clear the `tar` advisories now. That is a patch to a vendored tool, which the ruling excludes, so it was not done.

## Verification (2026-12-12, macOS arm64)

| Check | Result |
|---|---|
| `minos` (`otool -l`, `LC_BUILD_VERSION`) of `bin/node`: 22.22.0 / **22.23.5** / 22.24.0 | 11.0 / **11.0** / 11.0 |
| `minos` of 24.22.3 / 24.24.0 / 26.12.1 (PM) / 26.13.1 | 13.5 for all four |
| Node 22.23.5 archive sha256 = `SHASUMS256.txt` = pin; `.sig` verified with the nodejs/release-keys key | pass |
| `bin/node` sha256 = `executableSha256` (22.23.5) | pass |
| npm 12.2.3 tarball and PM Node 26.12.1 `darwin-arm64` archive sha256 = `pm/lock.json` pins (checked by the generator) | pass |
| Real 22.23.5 archive staged with `stageNodeRuntime`, then `node`, `npm` and `npx --version`, and `command -v npx` | v22.23.5 / 10.9.9 / 10.9.9; `npx` resolves to the staged `browser/node/bin/npx`; the staged `node` has `minos 11.0`; `npx --yes semver@7.7.3 1.2.3` prints `1.2.3` |
| `vitest run scripts/stage-bundled-runtime.test.mjs electron/bundled-runtime.test.ts scripts/audit-runtime-licenses.test.mjs scripts/third-party-notices.test.mjs electron/matrix/runtime-selection.test.ts electron/matrix/hermes-runtime.test.ts` | 129 pass. 1 unrelated failure: the `third-party-notices` noVNC test reports `package_not_installed: apps/desktop/node_modules/react-router-dom`, because the shared-deps install is stale. Same as R1 |
| `pytest tests/scripts/test_bundled_npm_lock.py` | 21 pass, including the new fail-closed cases |
| `pytest` for npx and PM resolution: `tests/pm/test_node_resolution.py`, `test_npm_self_install.py`, `test_setup_lock_format.py`, `tests/test_engines_satisfiable.py`, `tests/tools/test_mcp_tool.py`, `test_mcp_tool_issue_948.py`, `test_mcp_node_abi.py`, `test_mcp_npx_cached_bin.py`, `test_mcp_lazy_start.py`, `test_browser_pm.py`, plus the above | 269 pass, 1 skip |
| CI `python-lint` commands: `ruff check .` (ruff 0.15.10) and `python scripts/check-windows-footguns.py --all`. Every `read_text` uses `encoding="utf-8-sig"` and every `write_text` uses `"utf-8"`, which fixes the hosted R1 `python-lint` failure | pass; `ruff format --check` on the new Python also passes |
| Generator on the real pins | `hermes-pm-npm` 12.2.3 (148 package entries), `hermes-pm-node-npm` 11.20.0 (144), `browser-runtime-npm` 10.9.9 (196) |
| Bundled scan with the waiver config | exit 0; "Filtered 124 vulnerabilities", each printed with its reason; "No issues found" |
| Bundled scan with an expired waiver (`ignoreUntil = 2026-12-01`, and `= 2026-12-12` at 02:10 UTC) | exit 1; "124 known vulnerabilities (1 Critical, 84 High, 38 Medium, 1 Low)" |
| Bundled scan with `ignoreUntil = 2026-12-13` | exit 0 (confirms the start-of-day UTC cut-over) |
| Workflow: YAML parses; `hermes.needs` = `[hermes-slice, bundled-npm-audit]`; the bundled scan is its own job; `dependency-audit` is unchanged from `main` | pass |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS (5 new commits) |

## 31 December 2026 · updated pins and two dated glob findings

The repository pins `js-yaml` 4.3.3 and `ws` 8.23.4 in npm and pnpm. The
pnpm age exception is specific to that ws patch. The regular scan still uses
`uv.lock` and `package-lock.json` with its existing configuration.

The owner approved [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq)
and [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3)
through the existing cutoff of **9 January 2027 at 00:00 UTC** for the bundled
npm scan. Directory and prefix matching can select unintended files or miss
an exclusion. The affected copies are glob 10.5.0 inside browser npm 10.9.9 and
glob 13.0.6 inside PM's Node npm 11.21.3 and standalone npm 12.2.3. Replace
the pinned upstream archives once both fixes are available, regenerate the
three inventories and remove the two entries. Keep the archive contents intact.

Reproduce with `scripts/ci/bundled_npm_lock.py --out` via Python and the two
OSV steps in `.github/workflows/public-client.yml`. On macOS arm64 OSV 2.3.8
passed both scans. Expiring just those two entries in a temporary copy made
the bundled scan exit 1 with three medium and three low findings across the
three archives. The generator passed 21 tests. A fresh `npm ci --ignore-scripts`
with Node 24.21.0 passed Desktop type checking, the boundary check and all
726 selected setup and account tests. The frozen pnpm lockfile check passed.
