# REQ-LUNA-RETRY-01: Retry on an unanswered cloud-assistant message

| Requested outcome | State |
| --- | --- |
| Right-click **Retry** on an unanswered message in a cloud assistant's chat asks again instead of failing with "This assistant isn't available right now" | Implemented locally (branch `feat/luna-retry-cloud-assistant`). Not yet checked in an installed Desktop app against a live cloud agent. |

## Root cause

`MatrixMessageBubble` (`apps/desktop/src/matrix/app.tsx`) chooses between two Retry paths.
One runs the original event again on this Mac (`window.atumMatrix.invokeHermes`). The other
asks again with the same words through the message box (`composer.resend`, then `sendAssistant`).
The run-in-place condition did not look at `ConversationActions.cloud`. As a result, an
unanswered message in a cloud agent's chat went to `invokeHermes`. In main, that handler's
`refuseCloudAgent` saw the cloud agent's durable placement **stand-down** hold through
`isMovingAgent` and threw `matrix_agent_unavailable`. The user then saw "This assistant isn't
available right now".

## Changes

1. **Renderer, Retry path.** `runInPlace` now requires `!action.cloud`. A cloud assistant's
   Retry always goes through the message box. `sendAssistant` then posts the owner's message
   for the cloud inbox and starts no local turn. For a local assistant, nothing changes.
2. **Renderer, thread view.** `MatrixThreadDetail` now passes
   `cloud: Boolean(cloudRoomAgent(snapshot, room))` instead of a hard-coded `false`.
   Thread replies keep `assistantEligible: false`, so they still offer no own-message Retry.
3. **Renderer, readiness.** Both providers now pass `hermes: roomAgentHermes(snapshot, room,
   assistantUserId)` (new in `room-agent.ts`). This reads the readiness of the room's own agent
   from the roster, by principal or else by the chat's assistant user, and falls back to the
   single `snapshot.hermes`. Inside `Conversation` the snapshot has usually already been
   projected by `snapshotForRoom`. This helper also covers rooms that projection skips, such as
   the primary agent with a local enrollment, and the thread panel.
4. **Main, refusal code.** `refuseCloudAgent` (`electron/matrix/main.ts`) now runs three checks
   in order:
   - `isActivelyMovingAgent` throws `matrix_agent_unavailable`. A move in flight is temporary.
   - `isCloudOnlyAgent` throws `matrix_cloud_agent_unsupported`. The renderer maps this to the
     `cloud_only` copy.
   - `isMovingAgent` throws `matrix_agent_unavailable`. This keeps the stand-down writer fence
     for agents that are not cloud-only.

   The set of refused cases is exactly the same as before, because `isActivelyMovingAgent`
   implies `isMovingAgent`. Only the error code changes, and only for a cloud-only agent whose
   only hold is a stand-down.

## Decision: why main keeps the `isMovingAgent` check

The brief proposed replacing `isMovingAgent` with `isActivelyMovingAgent` in
`refuseCloudAgent`. Doing only that would let a stood-down agent that is **not** cloud-only pass
the refusal and run local writers (`invokeHermes`, `connectHermes`, document and download
routes). That breaks the placement fence that the existing test "keeps a stood-down local agent
fenced" protects. The ordered checks give the brief's error-code outcome without loosening any
gate.

## Verification (2026-12-05, local, Node 24.21.0)

| Check | Result |
| --- | --- |
| `npm run typecheck` (boundary + renderer + consumer-browser + electron) | pass |
| ESLint on touched files | 0 errors. No warnings on changed lines; the warnings that remain were already there. |
| `vitest run src/matrix/app.test.tsx src/matrix/room-agent.test.ts electron/matrix/main-cloud-assistant-send.test.ts src/matrix/chat-error.test.ts --maxWorkers=2` | 4 files, 574 tests pass |
| Same new tests with the fix reverted | fail as expected: the cloud Retry test and the cloud-only stand-down refusal test |
| `python3 scripts/public_guard.py --base b2b1efb2 --head HEAD` | PASS (no leaks; paths, ancestry, identifiers, secrets, metadata) |
| `git diff --check` | clean |

The thread-view test is a guard: thread replies never offer own-message Retry, so it also passes
on the old code. The `cloud` flag has no other visible effect there.

## Follow-ups

- Check in the installed Desktop app: right-click **Retry** on an unanswered message in a cloud
  agent's chat should post the message once and get an answer from the cloud.
