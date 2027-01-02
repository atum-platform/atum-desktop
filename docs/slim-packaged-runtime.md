# Lean packaged macOS runtime pruning (2027-01-02)

## Change

Extended the existing `NON_RUNTIME_SOURCE_PATHS`, `NON_RUNTIME_KEEP`, and
`isPreviewDiscoveryDocument` rules in `apps/desktop/scripts/slim-runtime.mjs`
(and companion tests in `apps/desktop/scripts/slim-runtime.test.mjs`) without
adding new staging machinery or altering application TypeScript/UI, code
signing, release manifests, or license/notice files:

1. **Google Discovery preview documents (`isPreviewDiscoveryDocument`):**
   - Extended the version-segment match from `/(?:alpha|beta)/u` to
     `/(?:alpha|beta|preview)/u` so `compute.preview.json` and other preview
     version documents are pruned from `googleapiclient/discovery_cache/documents`.
   - Continues to judge only `<version>` in `<api>.<version>.json`, keeping
     stable GA schemas (`compute.v1.json`, `gmail.v1.json`, `drive.v3.json`,
     etc.) and any API whose name contains `preview`, `alpha`, or `beta`.
2. **Unbuilt `ui-tui` and `web` project sources (with runtime keeps):**
   - Added `ui-tui` and `web` to `NON_RUNTIME_SOURCE_PATHS`.
   - Added `ui-tui/scripts/clipboard_image.py`,
     `ui-tui/scripts/gateway_bootstrap.py`, and `web/public` (font fallback
     read by `hermes_cli/web_server_static_assets.py`) to `NON_RUNTIME_KEEP`.
3. **Inert CI, lint, and test harnesses under `scripts/`:**
   - Added `scripts/ci`, `scripts/code_health`, `scripts/desktop_rig`,
     `scripts/s1-acceptance`, `scripts/sandbox`, `scripts/tests`,
     `scripts/test_public_guard.py`, `scripts/update-test`,
     `scripts/upstream-watch`, and `scripts/__pycache__` to
     `NON_RUNTIME_SOURCE_PATHS`.
   - Explicitly preserved `scripts/whatsapp-bridge`, `scripts/build`,
     `scripts/desktop-update`, `scripts/run_tests`, and top-level helper
     scripts (`install.sh`, `run_tests.sh`, `hermes-gateway`, etc.).
4. **Dev-only container, Nix, and release-contract inputs:**
   - Added `.env.example`, `.dockerignore`, `.hadolint.yaml`, `Dockerfile`,
     `docker`, `docker-compose.yml`, `docker-compose.windows.yml`, `flake.lock`,
     `flake.nix`, `nix`, `package-lock.json`, and `release` to
     `NON_RUNTIME_SOURCE_PATHS`.
   - Preserved `LICENSE`, `LICENSES/`, `NOTICE`, `THIRD-PARTY.json`,
     `pyproject.toml`, `pnpm-lock.yaml`, `uv.lock`, and all Python runtime
     packages, browser/Matrix/permission/rollback assets.

## Verification

Run from `apps/desktop` using Node 24 and local dependencies only (note:
`scripts/slim-runtime.test.mjs` imports `{ afterEach, test } from 'vitest'`,
so Vitest executes the suite; direct `node --test` fails with Vitest's suite
guard):

```sh
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  scripts/slim-runtime.test.mjs \
  scripts/stage-bundled-runtime.test.mjs \
  scripts/audit-runtime-licenses.test.mjs
```

- **Vitest:** 59 passed, 1 skipped across 3 files (`scripts/slim-runtime.test.mjs`:
  23 passed, 1 skipped opt-in `ATUM_SLIM_RUNTIME_PYTHON` whole-repo archive probe;
  `scripts/stage-bundled-runtime.test.mjs`: 25 passed;
  `scripts/audit-runtime-licenses.test.mjs`: 11 passed).
- **Lint & diff hygiene:** ESLint (`node ../../node_modules/.bin/eslint
  scripts/slim-runtime.mjs scripts/slim-runtime.test.mjs`) and `git diff --check`
  passed with 0 errors and 0 warnings.
- **Public boundary:** `python3 -Bs scripts/public_guard.py --base main --head HEAD`
  passed cleanly.
