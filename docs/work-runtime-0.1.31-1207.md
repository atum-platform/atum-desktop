# Work runtime 0.1.31

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`ecf571265e29f96a5cc43f3a6f87b93c513fc1a9`. On top of `0.1.30`, it includes:

- **Office Drive deliverable settlement (`#51`, `bb75ba02e4`)**: settles
  `.pptx` and `.xlsx` Work deliverables into Drive with hardened OOXML
  validation.
- **Subscription relay hardening (`#52`, `a587173363`, `REQ-SUBSCRIPTION-RELAY-10X-01` Slice 4)**:
  adds atomic model-checked send, inline wait, SQLite launch idempotency, and
  loopback bootstrap auth.
- **Work auto-titles, T3 sidebar rows, and Summary card (`#53`, `ecf571265e`)**:
  fixes starter Work threads staying `Untitled` (including OpenCode catalog
  fallback on Atum-only catalogs), restores T3's native sidebar panel and card
  rows in Work mode (hiding only code-only elements), and keeps the right-side
  Summary card visible in Work mode.

The hosted `Atum Work archive` workflow run `47690333014` (`macos-15`, Node
`26.13.1`, `version=v0.1.31`) built `atum-work-0.1.31-darwin-arm64.tar.gz`
(`154,897,758` bytes, SHA-256
`9499912987f7c6fe011b7180e4ff82695f8367407bbfae04bf8951305983fd28`).
Place `atum-work-0.1.31-darwin-arm64.tar.gz` in the release inputs directory
(staged on the Mac mini at
`/Volumes/AtumRelease57/rel63-inputs/atum-work-0.1.31-darwin-arm64.tar.gz`) or
provide `ATUM_WORK_ARCHIVE` when assembling release inputs. The release resolver
verifies the checksum, attests the assembly copy, and passes that copy to
Desktop's pack hook.

Hosted `smoke.mjs` verification passed against this exact archive:

- `Fresh packaged HOME resolves automatic B1 orientation exactly.`
- `Packaged startup reports: ws-connected, providers-ready, threads-painted.`
- `Packaged arm64 runtime paired on loopback, rendered its brand title, skipped Welcome, and kept Connect off.`
