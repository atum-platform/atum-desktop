# One agent panel, 2026-12-14

REQ-DESKTOP-UNIFY-AGENT-PANEL-01. The owner saw two agent views in an
agent's 1:1 chat. The first was the workbench's pinned agent tab
(`MatrixAgentDesk`). It held an address bar, Now, Files and a Controls group,
and its "More" fold bounced to the full card. The second was a separate
`MatrixAssistantInfoPanel` surface for the chat's panel toggle, the agent's
name or face, roster Info and Settings › its row. That surface had no tab
strip, so the `+` new tab button was missing.

## What changed

- There is now one view. The workbench's pinned agent tab renders
  `MatrixAgentPanel` (`apps/desktop/src/matrix/assistant-info-panel.tsx`).
  That is the full `AssistantCard` (`placement="panel"`) with the desk's live
  parts folded in:
  - Lead: `MatrixAgentDeskNowSection` with the persistent Open computer row
    (#380) and Now (Working / Waiting / On device / Stop), shown only while
    active.
  - Trail: `MatrixAgentDeskFiles`.
  - Controls: `useAssistantCardControls` supplies Notifications, Your devices,
    Pause and the Paused notice.

  Model, Skills, Guests & introductions, Bot-to-bot chats, Contacts Reach,
  Privacy and management come from the card. Each section appears once.
- `app.tsx` no longer mounts a second surface for an assistant. An "info"
  request opens the workbench and brings the agent tab to the front via
  `deskRequest`. This covers the panel toggle, the default open per
  conversation and the name, face, roster or Settings request. The workbench
  stays visible; only a person's or group's info is a panel of its own.
  Requests with a focus (rename, routines) reach the card through the new
  `agentFocus` workbench prop. Closing the panel opened as the chat's panel
  still records the closed right-panel preference and clears the focus.
- The agent panel stays mounted across tab switches while the workbench
  shows. It unmounts when the workbench hides, as the old Info surface did,
  so card reads stop once the panel is closed.
- The titlebar is always the workbench tab strip, so `+` (and Cmd/Ctrl+T)
  sits beside the agent tab. `+` opens the new tab, which carries the web
  address bar. The agent tab no longer duplicates that address bar.
- Removed dead code from `agent-desk.tsx`:
  - `MatrixAgentDesk`
  - its `Controls` group and the "More › All settings" bounce
  - the desk-only `Routines` list
  - `AddressBar`
  - the desk-only `FilesSection`

  The card's own routines row (`RoutinesRow`, the native routines bridge) and
  Pause row remain the controls.
- While a device is in use, Now lists every device under it. The card's
  folded "Your devices" row now appears only at rest, so devices never show
  twice.
- The workbench's Stop signal now reads `roomAgentActivity`, as the former
  Info panel did. A secondary Mac-run agent's work therefore shows and stops
  correctly. The card reads `snapshotForRoom(snapshot)`, as before.

No new user-facing strings. Existing localized copy is reused
(`matrix-agent-desk-copy`, `matrix-agent-screen-copy`, assistant-card copy,
i18n workspace labels). The panel keeps a `region` landmark named by the
existing `desk(name)` label, plus the `data-matrix-assistant-info` hook.

## Verification

- `agent-desk.test.tsx` is ported to the unified panel. It covers a single
  view, no fold or bounce, every control once, `+` in the strip beside the
  agent tab, opening the new tab and returning to the same mounted panel,
  card Files, Pause via the card row, schedule focus re-read and Open
  computer.
- `app.test.tsx` asserts that the panel toggle shows the agent tab with `+`
  in the strip.
- Also run: workbench, assistant-card and agent-screen suites, typecheck,
  ESLint on touched files and public guard.

## Follow-ups

- The desk's per-routine host-schedule list was dropped with the More fold.
  The card's native `RoutinesRow` is the routines surface. Host schedule
  routine switches (`useMatrixAgentSchedule().routine`) remain available if
  the card should show them later.
- Installed-app acceptance of the unified panel remains a release check.
