# Agent Screen opens on demand only

REQ-BOT-SCREEN-ON-DEMAND-01. Owner, 2026-12-07 15:40 ICT: "drop the behavior of
auto opening agent's screen when it works - go back to your original
recommendation of the watch/ takeover etc. button, open on demand etc."

## What changed

- `src/matrix/app.tsx`: the effect that opened the side panel's Screen tab once
  per run (on a positive cloud `display.status` or a native `browser_*` /
  `computer_use` step) is deleted, with its per-scope `lastOpened` map. Watch
  (`watchDesk`) is now the only way in.
- Watch is offered whenever the agent's Screen is available and running during
  a turn, at compact and wide widths alike. It no longer hides while the side
  panel is open on another tab, so a Screen the owner closed can be reopened
  without closing the whole panel.
- `src/matrix/agent-screen/auto-open.ts` became `native-running.ts`;
  `agentScreenAutoOpen` and its test are deleted. `agentScreenTool` and
  `agentScreenNativeRunning` stay: they decide when Watch is offered.
- Fix found on the way (`src/matrix/workbench.tsx`): the side panel mounts
  lazily on first open, and the old `screenRequest` ref started at the current
  value, so the first Watch of a session showed only the agent's tab. The
  workbench now applies a pending request on mount and reports it consumed
  (`onScreenRequestConsumed`, the same pattern as `appRouteRequest`); the shell
  clears it so a later remount never reopens the Screen.

## Verification

- `app.test.tsx`: while a cloud agent works with its Screen running, Watch
  appears and the panel stays unmounted with no Screen tab and no `open`
  request; Watch opens the Screen tab; closing it, then a new busy turn, leaves
  it closed with Watch on offer again; Watch reopens it.
- `agent-screen/workbench-tab.test.tsx`: a request pending at mount opens the
  tab and is reported consumed; a fresh mount without one stays closed.
- Desktop typecheck, ESLint on touched files (0 errors, no new warnings),
  focused Vitest: `agent-screen/`, `agent-desk`, `workbench`, full `app.test.tsx`.

`packages/browser-client` already attaches the stream only after its own Watch
button (`AgentScreenController.watch()`); only a stale comment there claiming
desktop auto-opens was corrected. No phone change.
