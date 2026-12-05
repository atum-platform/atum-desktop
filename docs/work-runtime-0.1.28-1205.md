# Work runtime 0.1.28

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`d138f4b6ff260815d516d6ae45e2dee637ffaec3`. It includes Wave 1 Track A (`#43`),
Track B2 (`#44`), and Phase 1 Stop-Bleed (`#45`), which removes manual-draft
learning interception and runs follow-ups in pre-existing `work-learning-*`
threads cleanly via `aroundStandalone` so local standalone text and attachment
follow-ups succeed without bouncing through Matrix DM.

The hosted `Atum Work archive` workflow run `47486938993` (`macos-15`, Node
`26.13.1`) built `atum-work-0.1.28-darwin-arm64.tar.gz` (`154,895,730` bytes,
SHA-256 `99267cdbd7d7cc4a73d35e908273565f5f9b908cf3c534fe7bcbcd8f6f3c9035`).
Place `atum-work-0.1.28-darwin-arm64.tar.gz` in the release inputs directory
(staged on the Mac mini at
`/Volumes/AtumRelease57/rel61-inputs/atum-work-0.1.28-darwin-arm64.tar.gz`) or
provide `ATUM_WORK_ARCHIVE` when assembling release inputs. The release resolver
verifies the checksum, attests the assembly copy, and passes that copy to
Desktop's pack hook.

Hosted `smoke.mjs` verification passed against this exact archive:

- `Fresh packaged HOME resolves automatic B1 orientation exactly`
- `Packaged startup reports: ws-connected, providers-ready, threads-painted`
- `Packaged arm64 runtime paired on loopback, rendered its brand title, skipped Welcome, and kept Connect off`
