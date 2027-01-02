# Lean removal of orphaned local-Mac group-answering modules (2027-01-02)

## Change

Removed the proven-unused local-Mac group-answering modules, their exclusive
tests/proof script, and the corresponding proof test block after verifying zero
production entrypoints, dynamic imports, or downstream consumers remained:

- Removed `apps/desktop/electron/matrix/groups/floor.ts`, `chain.ts`,
  `correction.ts`, `floor.test.ts`, and `floor-proof.mjs`.
- Removed `apps/desktop/shared/room-participation/relevance.ts` and
  `relevance.test.ts` (not exported from `shared/room-participation/index.ts`;
  its former desktop routing caller was already removed in Wave C4A).
- Removed only the first test block (`floor-proof.mjs`) in
  `apps/desktop/electron/matrix/desktop-proofs.test.ts`, preserving the hiring
  descriptor seam proof.

Preserved `lease`, `local-authority`, `invocation`, `groups/budget.ts`,
`groups/policy-read.ts`, `groups/recent.ts`, `groups/paused-notice.ts`,
`shared/room-participation/index.ts` and all vendored contract fixtures, Teams,
and runtime packaging scripts/docs.

## Verification

Run from `apps/desktop` using Node 24 and local dependencies only:

```sh
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  electron/matrix/desktop-proofs.test.ts \
  electron/matrix/groups/paused-notice.test.ts \
  electron/matrix/groups/policy-read.test.ts \
  electron/matrix/groups/recent.test.ts \
  electron/matrix/invocation.test.ts \
  electron/matrix/local-authority.test.ts \
  shared/room-participation/conformance.test.ts \
  shared/room-participation/core.test.ts \
  shared/room-participation/conformance/conformance.test.ts \
  src/matrix/group-chain-publish.test.ts \
  src/matrix/group-settled.test.ts \
  src/matrix/room-policy.test.ts
```

- **Vitest:** 12 test files passed, 260 tests passed.
- **Typecheck & lint:** `tsc -p tsconfig.electron.json --noEmit`, ESLint on
  `electron/matrix/desktop-proofs.test.ts` (0 errors; 1 pre-existing spacing
  warning on the untouched second test block), and `git diff --check` exited 0.
- **References & public boundary:** zero dangling code/workflow/script
  references across `apps/`, `scripts/`, and `.github/`; `public_guard.py`
  passed against `main`.
