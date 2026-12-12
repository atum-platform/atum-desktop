# Bundled npm `tar`: native bumps and OSV scan coverage (2026-12-12)

The Platform MASTER ruled on 2026-12-12 (the owner delegated the decision): "Fix it; don't waive it on a false premise." This change is the native fix for the npm copies the app bundles, which carry vulnerable `tar`. It bumps the pinned npm and the pinned Node runtime to current releases, with no shim and no patch to a vendored tree. It also closes the gap that kept those trees out of the CI OSV scan.

Target release: the first one after 0.20.76. Bridge waiver: PR #350, which expires 2026-12-26.

## Bottom line

- **No npm release bundles a fully patched `tar` yet.** All 23 remaining `tar` advisories are fixed only in tar 8.x, except GHSA-ph3c-p786-j4rp, which is fixed in 7.5.24. The newest npm on every line (12.2.3, 11.21.3 and 10.9.11) still bundles `tar` 7.5.22. tar 8.0.0 came out on 2026-11-28, and npm has not adopted it.
- Even so, both paths are now on the best available release. Advisories in the bundled npm tree drop from **50 to 28** on the Hermes PM path, and from **85 to 45** on the browser runtime today (**28** once the dated commit is applied on or after 2026-12-21).
- **The CI scan now covers both bundled npm trees.** Every remaining advisory is printed in the job log with its reason. A dated waiver (`ignoreUntil = 2026-12-26`) lets the scan pass until then. After that date the scan fails again.

## The two bundled npm paths (both reachable through `npx`)

| Path | Pin | Who resolves it | Ships |
|---|---|---|---|
| **Hermes PM npm** | `pm/lock.json` → `packages.npm` | `tools/mcp_tool_config.py` `_managed_launcher` resolves a bare `npx`/`npm`/`node` for stdio MCP servers through PM. `pm.install.env_for("npm")` puts PM npm's `bin` ahead of PM node's `bin` (`pm/package.py` `compose_env`: "npm's pinned shim must shadow the npm bundled inside node") | Installed per machine by Hermes PM |
| **Browser runtime npm** | `apps/desktop/browser-runtime.json` → `node` (the npm inside the Node archive) | `apps/desktop/scripts/stage-bundled-runtime.mjs` `stageNodeRuntime` copies `lib/node_modules/npm` and links `bin/npm` and `bin/npx`. `apps/desktop/electron/bundled-runtime.ts` puts `layout.nodeBin` on the assistant backend's `PATH` | Inside the signed app: `Contents/Resources/runtime/browser/node` |

PM's own Node (26.12.1) also carries an npm (11.20.0). Bare `npx` never reaches it, because PM npm's `bin` comes first on `PATH`. It is not scanned, and is listed under follow-ups.

## Choosing the targets

Rule: the newest release with the fewest advisories in its bundled npm tree that also respects the repo's 14-day release-age rule (`.npmrc` `min-release-age=14`) and the runtime's Node needs.

Counts come from OSV via `osv-scanner` 2.3.8 (checksum-verified against the release's `SHA256SUMS`). It scanned a lockfile generated from each archive's `node_modules/**/package.json`, using the same generator CI uses.

| npm | bundled `tar` | OSV advisories | Released | Clears 14 days | Where it comes from |
|---|---|---|---|---|---|
| 10.9.4 | 6.2.1, 7.4.3 | 85 | n/a | yes | Node 22.22.0 (**old browser runtime pin**) |
| 10.9.9 / 10.9.11 | 7.5.22 | 51 | n/a | yes | Node 22.23.x / 22.24.0; npm 10 latest |
| 11.19.1 / 11.20.0 | 7.5.22 | 45 | n/a | yes | Node 24.22.3 / **26.13.1** (2026-11-10) |
| 11.21.3 | 7.5.22 | 28 | 2026-11-18 | yes (as npm) | Node 24.23.0 / 26.14.0 (2026-11-30, eligible 2026-12-14); Node 24.24.0 / **26.15.0** (2026-12-07 security release, eligible **2026-12-21**) |
| 12.0.2 | 7.5.19 | 50 | n/a | yes | **old Hermes PM pin** |
| **12.2.3** | 7.5.22 | 28 | 2026-11-18 | yes | npm `latest`; **new Hermes PM pin** |

Decisions:

1. **Hermes PM npm 12.0.2 → 12.2.3.** This is npm `latest`, it is 24 days old, and its engines (`^22.22.2 || ^24.15.0 || >=26.0.0`) accept PM's Node 26.12.1. It is already eligible, so there is no dated gate. It was pinned with the repo's native `python -m pm.cli lock --bump npm 12.2.3`.
2. **Browser runtime Node 22.22.0 → Node 26 LTS ("Lithium").**
   - Node 26 is the line Hermes PM already runs stdio MCP servers on. Putting the app's PATH `node`/`npx` on the same major means a native addon built by `npx` under one Node loads under the other: no `NODE_MODULE_VERSION` split (see `tests/tools/test_mcp_node_abi.py`).
   - Node 22 would only reach 51 (npm 10.9.x).
   - Node 24.24.0 has the same npm as 26.15.0, but it would introduce a second Node major next to PM's.
   - The browser runtime's other payloads, agent-browser (a Rust binary) and Chromium, do not run on this Node.
   - **Now: 26.13.1** (npm 11.20.0, 45 advisories). It is the newest release on any line that already clears the 14-day rule, and it is a security release.
   - **On or after 2026-12-21: 26.15.0** (npm 11.21.3, 28 advisories). This is the 2026-12-07 security release. It is prepared as the **last commit on this branch**, titled `[apply on/after 2026-12-21]`. The repo's dated-exception style (`.npmrc` `min-release-age-exclude[]` with a date) only covers npm registry packages and cannot express a Node archive pin, so a dated commit is the honest form. If the release is cut before 2026-12-21, ship without that commit. Otherwise keep it.

Checksums:

- **npm tarballs:** sha256 computed locally. The sha512 matched the registry `dist.integrity` for 12.2.3 (`fa0711dd…e897`). PM's `lock --bump` hashed the same bytes independently.
- **Node archives:** sha256 matched `https://nodejs.org/dist/v<ver>/SHASUMS256.txt`, whose `.sig` verified (`Good signature`, key `5BE8A3F6C8A5C01D106C0AD820B1A390B168D356`) against the `nodejs/release-keys` keyring.
  - 26.13.1: archive `aec2514e…9735`, `bin/node` `266dec4d…51ec`.
  - 26.15.0: archive `6de622de…e406`, `bin/node` `01664f31…2e8b`.

## Before and after, per path

| Path | Before | After (now) | After the dated commit (on or after 2026-12-21) |
|---|---|---|---|
| Hermes PM npm | npm 12.0.2 / tar 7.5.19: **50** (tar ×20, undici ×11, ip-address ×8, brace-expansion ×5, glob ×3, minimatch ×2, postcss-selector-parser ×1) | npm 12.2.3 / tar 7.5.22: **28** | 28 |
| Browser runtime npm | Node 22.22.0, npm 10.9.4 / tar 6.2.1 + 7.4.3: **85** | Node 26.13.1, npm 11.20.0: **45** | Node 26.15.0, npm 11.21.3: **28** |

### Remaining advisories (28; the same IDs on both paths at the final pins)

No released npm fixes these.

| Package | Advisory | Severity | Fixed in |
|---|---|---|---|
| tar@7.5.22 | GHSA-25mm-r35j-6hgm, GHSA-343g-5v7x-x325, GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6, GHSA-5qxq-cgm8-6j7r, GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945, GHSA-9239-v992-p74f, GHSA-98v3-7xjr-fg83, GHSA-9hmx-4f52-v64x, GHSA-ffhw-4r4q-5cwv, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg, GHSA-jmj2-9c5q-vw73, GHSA-mhqm-9wj8-w7r4, GHSA-mpg7-vg3p-wc3m, GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh, GHSA-xm6h-2993-3ch9 | High | tar 8.0.0 |
| tar@7.5.22 | GHSA-p96f-8xj2-g85p | Moderate | tar 8.0.0 |
| tar@7.5.22 | GHSA-7c32-79xj-j3jp | High | tar 8.0.2 |
| tar@7.5.22 | GHSA-ph3c-p786-j4rp | High | tar 7.5.24 |
| glob@13.0.6 | GHSA-3g3m-2fjr-6pw4 | Moderate | glob 13.0.7 / 14.0.2 |
| glob@13.0.6 | GHSA-c6wh-w8c3-cv3g, GHSA-qxr8-q827-836c | Moderate | glob 14.0.6 |
| minimatch@10.2.5 | GHSA-c859-jr93-m5j4 | Moderate | minimatch 11.0.8 |
| minimatch@10.2.5 | GHSA-g3hv-75wg-m249 | Moderate | minimatch 11.0.1 |

These are additionally open on the browser runtime until the dated commit lands. npm 11.21.3 clears all of them:

- undici@6.28.0 ×8: GHSA-2m5v-pch6-74hx, GHSA-3wwx-pv8p-q78v, GHSA-4qv8-2p9j-2685, GHSA-9fm3-97px-rjf6, GHSA-qrxm-fqhp-jwvm, GHSA-r53p-7pc4-xj5r, GHSA-rfgv-xxqx-mfg5, GHSA-xjj6-f33q-929c
- ip-address@10.5.0 ×5: GHSA-2vr4-cq9g-pvrc, GHSA-h3mg-xc3c-68pw, GHSA-j6r3-76f7-8jcv, GHSA-rpw4-54j3-4h4q, GHSA-rxp7-6hxx-x8q5
- brace-expansion@5.0.9 ×3: GHSA-6j4f-fj2g-mc7p, GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7
- postcss-selector-parser@7.1.4 ×1: GHSA-rj75-hqrm-r3gf

Exposure is as described in PR #350's `docs/osv-waiver-1212.md`. Each `npx <pkg>` or `npm install` extracts registry tarballs with this npm's `pacote`/`tar`, so a malicious tarball could exploit the remaining `tar` symlink, PAX and DoS bugs. Running `npx <pkg>` already executes that package's code as the user, so the extra exposure is limited to tarballs that npm extracts but the user did not choose to run, plus crashes of the npx call itself.

## Scan coverage (the gap this closes)

Before this change, `.github/workflows/public-client.yml` `dependency-audit` scanned only `uv.lock` and `package-lock.json`. A bundled npm has no lockfile, so `osv-scanner` found 0 packages in it.

Now a second step, `Scan npm bundled in pinned runtime archives`, does the following:

1. `python3 scripts/ci/bundled_npm_lock.py --out "$RUNNER_TEMP/bundled-npm"` reads both pins (`pm/lock.json`, `apps/desktop/browser-runtime.json`) and downloads each archive.
   - It **fails on any sha256 mismatch with the pin**.
   - It reads every `node_modules/**/package.json` straight out of the archive, with nothing extracted to disk and nothing vendored into the repo.
   - It writes one lockfileVersion 3 `package-lock.json` per path, with npm itself at `node_modules/npm`.
2. `osv-scanner scan source --config=osv-scanner-bundled-npm.toml --lockfile=…hermes-pm-npm… --lockfile=…browser-runtime-npm…`

The step runs `if: ${{ !cancelled() }}`, so it still reports when the lock scan before it fails.

How `osv-scanner-bundled-npm.toml` is built:

- It has one `[[IgnoredVulns]]` entry per advisory ID, not a package override, so a **new** advisory against these packages fails immediately.
- Every entry has `ignoreUntil = 2026-12-26`, the PR #350 bridge expiry.
- Each reason names the path, `package@version`, the fixed version, and whether the dated Node 26.15.0 commit clears it.
- osv-scanner prints each filtered ID with its reason. The job log reads "Filtered 73 vulnerabilities" (45 browser runtime + 28 Hermes PM), and after the dated commit it will read "Filtered 56" (28 + 28).
- After the dated commit, the 17 entries it clears no longer match. osv-scanner reports them as unused; they are harmless and can be deleted then.

Checked: with the same config and a past `ignoreUntil`, the step exits 1 and prints "73 known vulnerabilities (0 Critical, 50 High, 22 Medium, 1 Low)".

## Revisit: 2026-12-26 (the bridge waiver expiry)

On or before 2026-12-26:

1. Apply the dated Node 26.15.0 commit (it becomes eligible 2026-12-21) if a release has not already taken it.
2. Check whether npm has shipped a release with `tar` ≥ 8:
   ```sh
   curl -s https://registry.npmjs.org/npm | jq -r '.["dist-tags"].latest'
   ```
   Then read `dependencies.tar` for that version.
   - If npm ships tar 8: bump Hermes PM (`python -m pm.cli lock --bump npm <ver>`) and the browser runtime's Node to the release that carries it, and delete the waiver entries that no longer match.
   - If not: the scan goes red on 2026-12-27. The owner then decides whether to renew a dated waiver in `osv-scanner-bundled-npm.toml`. **Do not add an undated entry.**

## Follow-ups (not in this change)

- **Hermes PM Node 26.12.1 → 26.15.0** (Node core security fixes from 2026-12-07; eligible 2026-12-21): `python -m pm.cli lock --bump node 26.15.0`. That Node's own npm is shadowed by PM npm on `PATH`, so it does not change `npx`.
- Overriding npm's bundled `tar` with tar 8 during staging would clear the tar advisories now. That is a patch to a vendored tool, which the ruling excludes, so it was not done.

## Verification (2026-12-12, macOS arm64)

| Check | Result |
|---|---|
| npm 12.2.3 tarball sha256 = `pm/lock.json` pin; sha512 = registry `dist.integrity` | pass |
| Node 26.13.1 / 26.15.0 archive sha256 = `SHASUMS256.txt`; `.sig` verified with nodejs/release-keys | pass (both) |
| `bin/node` sha256 = `executableSha256` (26.13.1 and 26.15.0) | pass |
| Real archive staged with `stageNodeRuntime`; `node --version`, `npm --version`, `npx --version`; `command -v npx` resolves to the staged `browser/node/bin/npx` | 26.13.1: v26.13.1 / 11.20.0 / 11.20.0, pass. 26.15.0: v26.15.0 / 11.21.3 / 11.21.3, pass, and `npx --yes semver@7.7.3 1.2.3` downloads, extracts and prints `1.2.3` |
| `vitest run scripts/stage-bundled-runtime.test.mjs electron/bundled-runtime.test.ts scripts/audit-runtime-licenses.test.mjs scripts/third-party-notices.test.mjs` | 78 pass; 1 unrelated failure: `third-party-notices` noVNC test reports `package_not_installed: apps/desktop/node_modules/react-router-dom`, because the shared-deps install is stale (the lockfile has that entry, the install does not) |
| `pytest tests/scripts/test_bundled_npm_lock.py` | 13 pass |
| `ruff check` (repo and pre-commit configs) on the new Python | pass |
| Bundled scan with the waiver config | exit 0; 73 filtered, each printed with its reason |
| Bundled scan with an expired waiver | exit 1; 73 findings |
| Bundled scan at the dated 26.15.0 pin (28 waivers) | exit 0; 56 filtered (28 + 28), no unused entries |
| `pytest` npx/PM resolution: `tests/pm/test_node_resolution.py`, `tests/pm/test_npm_self_install.py`, `tests/pm/test_setup_lock_format.py`, `tests/test_engines_satisfiable.py`, `tests/tools/test_mcp_tool.py`, `test_mcp_tool_issue_948.py`, `test_mcp_node_abi.py`, `test_mcp_npx_cached_bin.py`, `test_mcp_lazy_start.py`, `test_browser_pm.py` | 248 pass, 1 skip; bare-`npx` resolution through PM is unchanged (only the pin moved) |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS |
