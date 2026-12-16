# Desktop: no false "waiting for you" on an idle agent (1216)

REQ-DESKTOP-SCREEN-WAITING-FALSE-POSITIVE-01. This was a live P1 on Desktop 0.20.80.

## Symptom

An idle assistant (for example Luna, with zero active handbacks) showed three things it shouldn't have:

- a persistent composer banner, "Luna is waiting for you [Take control]";
- an amber dot on the agent panel's "Open computer" row;
- "Luna is waiting for you" and "Hand back & continue" inside a Computer pane the owner opened by hand.

## Root cause

- `agentScreenAskEvent` (`apps/desktop/src/matrix/agent-screen/use-status.ts`) matched any non-notice agent message after the owner's last message, so a completed reply from hours earlier counted as an ask. Health notices were skipped on the way back to it.
- The shell fed that ask into `screenWaiting`. It also showed the banner and the amber dot whenever `display.status.running` was true. Platform's `OwnerScreenStatusSchema` has no waiting field, and `running` stays true for a warm, idle container.

## Fix (no new wire fields, no new copy)

- `agentScreenAskEvent` now returns the agent's live working line (via the shared `matrixWorkingLine`) only when its phase is `waiting`, it has a real `$` event ID, and no newer own message follows it. An ordinary reply or a notice is never an ask. Plain Hand back (`release`) therefore never posts a continuation to an idle agent. The same tightening applies to the Computer pane's `askEventId` (`workbench.tsx`).
- `useAgentScreenStatus` also returns `humanHolder` (`holder === "human"`).
- `app.tsx` derives `screenActive = screenWaiting || humanHolder || native browser step || (running && busy)`. The workbench's `screenRunning` prop (the amber dot) now receives `screenActive`. The raw warm `running` still drives Watch availability and Open computer's Browser preference.
- The composer banner renders only when `screenWaiting` is true. The old "using its computer · Open" variant is gone from the composer: Open computer is always in the panel.

## Review fixes

- The composer and pane now use the same `agentScreenWorkingLine` selection. A delivered owner continuation retires the previous wait even before its redaction arrives. Synthetic IDs cannot prompt takeover.
- The shared timeline normally treats later same-agent notices as turn outcomes. The screen selector ignores the health publisher's plain notice with the known English opening “Something is keeping me from working normally” before calling `matrixWorkingLine`. It still respects actual replies and outcome notices. The health alert has no dedicated marker in this projection, so a wording change would need a matching update.
- An idle Computer tab tracks its own lease. Returning to the desk refreshes the holder even when plain release sent no chat event. The existing poller follows a human lease through temporary errors until release, refusal or a room change.

## Verification

- `use-status.test.tsx` covers replies, health notices, waiting, settled, owner-follow-up, redacted and synthetic IDs, plus `humanHolder`.
- `app.test.tsx` reproduces the owner's warm-idle screenshot: no banner, no dot, and a calm Computer pane without `Hand back & continue`. It also checks the dot while the agent is busy and while a person holds control. The existing Take control test now uses an explicit `waiting` progress line.
- The warm-idle regression test fails on the pre-fix code.
- Review reproduced the masked ask, the banner after a continuation and the stuck human-holder dot on the builder revision. Regression tests cover the original waiting ID through a health alert, manual takeover and plain release, and lease refresh after transient failure or refusal.
