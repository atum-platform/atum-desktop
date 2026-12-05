# Work runtime 0.1.29

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`c6452ca54e7556d78d9185ab90b48ae9bb397390`. On top of `0.1.28`, it includes:

- **Phase 2a `agent-learning` MCP (`#46`)**: registers the host-managed
  `agent-learning` account MCP server alongside `google` and `owner-chats`.
- **Unattended Launch Isolation (`#47`)**: enforces unattended launch isolation.
- **Wave 2 (`#48`)**: adds native `WorkToolkit` MCP, Work-mode curation, and
  Hermes HTTP MCP.
- **Wave 3 (`#49`)**: adds OpenDesign-grade HTML deck scaffold, deterministic
  `analyseDeckLayout` QA, active panel context completeness, slide
  quick-feedback, and deck slide sync.

The hosted `Atum Work archive` workflow run `47543285964` (`macos-15`, Node
`26.13.1`) built `atum-work-0.1.29-darwin-arm64.tar.gz` (`154,925,345` bytes,
SHA-256 `bb094cac3fd3cd6d83516a40a3aa04178e997dffdd2c50b687bad321a99b420a`).
Place `atum-work-0.1.29-darwin-arm64.tar.gz` in the release inputs directory
(staged on the Mac mini at
`/Volumes/AtumRelease57/rel61-inputs/atum-work-0.1.29-darwin-arm64.tar.gz`) or
provide `ATUM_WORK_ARCHIVE` when assembling release inputs. The release resolver
verifies the checksum, attests the assembly copy, and passes that copy to
Desktop's pack hook.

Hosted `smoke.mjs` verification passed against this exact archive:

- `Fresh packaged HOME resolves automatic B1 orientation exactly.`
- `Packaged startup reports: ws-connected, providers-ready, threads-painted.`
- `Packaged arm64 runtime paired on loopback, rendered its brand title, skipped Welcome, and kept Connect off.`
