# Work runtime 0.1.32

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`f52f4bf2e3493b3fbc4beeca031ae8e4e4c71ed0`. On top of `0.1.31`, it includes:

- **Antigravity `cloudBrowserRelay` fix (`#55`, `25d3abdcd1`, `REQ-CLOUD-BROWSER-ANTIGRAVITY-STOP-01`)**:
  fixes Antigravity `cloudBrowserRelay` rejection so turns routed to Antigravity
  models (including Gemini 4 Neon) execute cleanly instead of dying silently.
- **Unified Chats floating-card panel layout (`#56`, `0620bfc32b`, `REQ-UNIFIED-PANEL-LAYOUT-01`)**:
  aligns Work's 3-panel surface with Chats' rounded-card layout and transparent
  desk canvas backdrop.
- **Settings & Work preferences streamlining (`#57`, `f52f4bf2e3`, `REQ-SETTINGS-STREAMLINE-01`)**:
  frames Work settings as Work preferences, wires host Back handoff and
  origin/local machine affordances, and aligns Settings › Work routing with
  Desktop (`#286`).

The hosted `Atum Work archive` workflow run `47780354647` (`macos-15`, Node
`26.13.1`, `pin=v0.1.11`, `version=v0.1.32`) built
`atum-work-0.1.32-darwin-arm64.tar.gz` (`155,285,231` bytes, SHA-256
`cdce77026a8976468dbc3dfdc50c35439db19ab3c5b33d1285a06083083aee32`).
Place `atum-work-0.1.32-darwin-arm64.tar.gz` in the release inputs directory
(staged and SHA-256 verified on the Mac mini at
`/Volumes/AtumRelease57/rel64-inputs/atum-work-0.1.32-darwin-arm64.tar.gz`) or
provide `ATUM_WORK_ARCHIVE` when assembling release inputs. The release resolver
verifies the checksum, attests the assembly copy, and passes that copy to
Desktop's pack hook.
