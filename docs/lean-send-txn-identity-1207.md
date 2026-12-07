# Ordinary Matrix send: one transaction identity, one failure owner (REQ-LEAN-RELIABILITY-SPEED-01 L2a)

Date: 2026-12-07 (ICT). Base: Desktop 0.20.64 (`1f2afb0d`). Branch `t3/txn-id-send-contract`.

## Problem

The desktop held three optimistic copies of one outgoing message: the renderer's
`$outgoingEchoes`, matrix-js-sdk's pending event, and main's local turns. The renderer
matched its echo to the real row by *same words within 250 ms*, dropped it on a 15 s timer,
and kept its own "failed" state with its own Retry that sent the words again. Results:
ghost/duplicate bubbles for identical back-to-back messages, and "can't send" followed by
a duplicate when the host timed out (30 s) while the SDK still held and later delivered
the transaction.

## Change

- **Part 1 (IPC/SDK, `cf87c2b8`):** `MatrixCommand` `send` takes an optional
  `transactionId` (`atum-m-…`, `MATRIX_COMPOSER_SEND_TXN`), validated at IPC and SDK. The
  SDK sends with it, re-sends with the same id join the in-flight event or resend the
  NOT_SENT one, and every own `MatrixMessage` carries `transactionId`.
- **Part 2 (renderer):**
  - `src/matrix/outgoing-echo.ts` is now an instant-paint placeholder only, scoped to
    `(accountUserId, roomId, threadRootId?)` and identified by the send's
    `transactionId` (or, for the local-turn / cloud-assistant paths, the `turnId` /
    `eventId` main returns). It yields to the own row with the same identity, never by
    words or time. Deleted: the words-and-time matcher, `ECHO_SKEW_MS`,
    `SETTLED_ECHO_MS` and its timer, `failOutgoingEcho`, `retryOutgoingEcho`,
    `echo.failed` / `echo.retrying`, `isOutgoingEcho`. Another account's placeholders are
    dropped on account switch.
  - `src/matrix/app.tsx`: the composer generates `atum-m-${crypto.randomUUID()}` for each
    ordinary room/thread send and passes it in `send`. A failed ordinary message is only
    ever the SDK's NOT_SENT row: Try now = `resend`, Delete = `discard`. The renderer's
    "failed echo with its own Retry" branch and `MatrixComposerActions.send` are gone.
  - Thread replies now paint instantly too (same placeholder, thread-scoped).
  - Host timeout (`matrix_operation_timeout`, new `matrixSendTimedOut`) after the
    placeholder already yielded to the SDK pending row: not a failure verdict; the bubble
    follows the SDK's SENDING / NOT_SENT / sent status and the words stay out of the box.
  - Failure before any SDK pending event (trust/founder/notes/offline refusals, or a
    timeout whose placeholder never yielded): the placeholder is dropped, the error band
    shows, and the words go back in the box (before any words typed since, never over them).
  - Unchanged: local-turn (`sendTurn`), app-bot, task, attachment paths; the bubble
    visuals of pending / failed / retry states (same `MatrixMessage` flags feed the same
    components); 0.20.64 `REQ-CHAT-CANT-SEND-RETRY-01` tests untouched.

## Known follow-ups (deferred)

- A placeholder whose send times out *before* the SDK makes a pending event, and whose
  pre-send check later fails inside the SDK host, is treated as not sent (words back in the
  box). If the SDK instead delivers it later, the words are both delivered and in the box;
  no automatic second send happens.
- The cloud-assistant path (`sendAssistant`) still learns its event id only when main
  returns; giving main a renderer transaction is outside this slice (`electron/matrix/main.ts`).

## Verification

See the L2a Part 2 commit message for exact commands and counts.
