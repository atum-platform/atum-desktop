# REQ-LUNA-BG-TASK-01 Slice C: Composer Stop for a cloud agent's own chat

| Requested outcome | State |
| --- | --- |
| The Composer's typing state and Stop follow the agent that answers the chat (for example Luna), not this Mac's singular assistant | Implemented locally (branch `fix/luna-bg-task-desktop-stop-ux`). Not yet checked in an installed Desktop app against a live cloud agent. |
| A Stop that did not stop a still-working turn can be pressed again | Implemented locally (same branch). Not yet checked in an installed app. |

## Root causes

1. **Typing followed the wrong agent.** `MatrixComposer` and `Conversation`
   (`apps/desktop/src/matrix/app.tsx`) called `matrixAgentTyping` with
   `agentId: snapshot.assistant?.userId`. Inside `Conversation`, the snapshot is usually already
   projected by `snapshotForRoom`, which swaps in a *non-primary* agent's user. That projection
   skips some rooms: for example, the default (`isDefault`) cloud agent's chat when this Mac's
   singular assistant is another, locally enrolled agent. In those rooms the agent's own `m.typing`
   was ignored, so `working` stayed false. For a non-Hermes cloud agent, Stop was then never
   offered. The singular assistant's typing could also show Stop in a chat it does not answer.
2. **Stop locked after an unconfirmed attempt.** In `use-cloud-stop.ts`, the settle timer moved
   every non-scheduled `stopping` attempt to `settled` after `MATRIX_STOP_SETTLE_MS` (15 s).
   `requested` then stayed true and `ready` false until the target cleared, even while the turn
   kept working.

## Changes

1. `roomAgentUserId(snapshot, room)` (new, `room-agent.ts`) returns the roster user of the room's
   own agent, looked up by `agentPrincipal` (the same lookup `use-cloud-stop.ts` uses), and falls
   back to `snapshot.assistant?.userId`. Both `matrixAgentTyping` call sites in `app.tsx` now use
   it. When the projection has already run, the result is the same, so nothing else changes.
2. The settle timer reads `working` at the moment it fires, through a ref that an effect keeps in
   sync. If the turn is still working, the status clears to `null`, so Stop re-arms (`ready`) and a
   second press sends a new stop request. If the turn is not working, it settles quietly as before.
   Scheduled runs re-arm as before. The existing `current === status` guard keeps a stale timer
   from overwriting a newer attempt or a different turn.

3. Typing label (review round 2, P1). `Conversation` still added `snapshot.assistant?.userId`
   to the typing list whenever `agentTyping` was true. The typing resolver also treated that user
   as the chat's assistant. Luna typing therefore read "Luna and Atum are typing…". A new helper,
   `roomRosterAgent(snapshot, room)` (in `room-agent.ts`), now supplies the room's own agent for
   the typing user (`agentTyping` and the `workingLine` fallback), for its name, and as
   `conversationAgent` in `resolveMatrixTypingParticipants`. The resolver now matches
   `snapshot.assistant` only when no roster row is known. The thread panel resolves its typing
   agent the same way.

Not changed: `matrixWorkingLine` and the agent desk's `screenWorking`. Both already use the
resolved room agent (`matrixAgentDeskAgent`).

## Verification

- New tests: `use-cloud-stop.test.tsx` (re-arm while working, working read when the timer fires,
  stale timer vs newer turn; the old "settles quietly" case now runs with `working: false`),
  `room-agent.test.ts` (`roomAgentUserId` resolution and fallback), and `app.test.tsx` (Luna's chat:
  Stop appears for Luna's typing, not for the singular assistant's, and stops `$luna-ask`; the
  label reads "Luna is typing…" alone, and "Atum is typing…" for the Mac assistant's own typing).
  The round-2 label assertions fail against the round-1 `app.tsx`.
- The new app test and the two new re-arm hook tests fail against the `origin/main` sources and
  pass with the fix.
- Focused Vitest, desktop typecheck, ESLint on the touched files, public guard and
  `git diff --check` were run. Results are in the commit's handoff report.
