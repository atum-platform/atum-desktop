# Desktop 0.20.78 cut (2026-12-14)

Desktop `0.20.78` ships with proven, license-audited **Work `0.1.42`** (`atum-work-0.1.42-darwin-arm64.tar.gz`, Node `26.14.0`, commit `db6c7e0588f115790466f983d2ad92cdc168f2a0`, SHA-256 `823e77249f2756a7765399af00a191886e8f4fd340f6987d9a56bee982205be5`).

*(Note: Work `0.1.43` at `be2cbe971e` is built and smoke-tested off-band, held back from `0.20.78` while duplicate `@betteroffice` WASM/font bundling and `BO-7` size budget are resolved ahead of `0.20.79`.)*

## Desktop changes since live 0.20.77
- **Inline Voice-Bubble Transcripts (`REQ-VOICE-CAPTURE-STREAMLINE-01`, `atum.voice-transcript/1`):** Renders assistant voice transcripts cleanly inline inside the sender's own voice bubble, suppresses raw echo carrier events from timelines/unread badges/edits/agent intake, and handles late E2EE decryption without room reselection.
- **Agent Browser & Computer Tab Reliability (`REQ-AGENT-BROWSER-TAKEOVER-01`, #380):** 0ms in-place Hand Back (no disappearing tab), latched Screen availability, persistent Agent Card "Open computer" action, Browser-first default whenever transport exists, lazy/auto-reconnecting Terminal, always-visible Release Control button when holding lease, lease-gated `SetDesktopSize` + Expand/Collapse, and `@atum/browser-client` `4401` bounded retry conformance.
- **Mac Connectivity & Auto-Recovery (`REQ-MAC-CONNECTIVITY-RELIABILITY-01`, #380):** Fixes S2 `thisMac` (`here`) connectivity, other-Mac `'ready'` projection without false `'older'` state, `30s` clock-skew tolerance, verified `30s` `ssh_heartbeat` matching live Platform `0647`, and bounded `[2s, 5s, 12s]` auto-recovery across Agent Card panels.
- **Unified Agent Panel & Sidebar Chrome (`REQ-DESKTOP-UNIFY-AGENT-PANEL-01`, `REQ-DESKTOP-SIDEBAR-CHROME-LAYOUT-01`, #380):** Unifies Agent Desk + Agent Card into one cohesive panel with `+` New Tab always in the side-panel titlebar; unclutters top search rows across Chats, Drive, Team Space, and Store with a standardized bottom toolbar (`atum-panel-foot`).
- **Chat UX & Markdown Fixes (#377, #378):** Replaces the chat hover popover pill with a clean clickable 3-dot (`···`) menu beside each bubble; preserves fenced `text`/plain/ASCII-diagram code blocks without demoting them to prose.
- **Security Backport (#379, `GHSA-rfch-f32v-386j`):** Keys the Hermes dashboard plugin enable-gate on canonical install directory ID and fails closed on symlinked or malformed plugin directories.

## Rollout gates
- Stable promotion requires green CI on this exact cut, signed & notarized `arm64` DMG/ZIP from `nms-mac-mini`, clean runtime license audit, and post-publish download SHA-256 verification.
