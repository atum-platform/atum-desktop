# Desktop failed-send recovery

The desktop used the Matrix SDK's chronological timeline for local echoes. A limited sync could replace the live timeline, leaving Try now with an event ID it could no longer find. Chronological echoes also had no pending list to restore on restart. The retry line always claimed the device was offline.

The desktop's human SDK host now uses the native detached pending-event list. It projects that list into the room and thread views and uses the same SDK event and transaction for resend or discard. Acknowledged entries stay visible while sync catches up and are removed from pending storage. Failed edits, reactions, and redactions use their existing action errors, so they cannot block the message queue with entries that have no retry button.

When the SDK retains a failed text send, the composer hands off to that bubble. Try now shows sending or an inline explanation, using the offline copy only when the app or attempt reports a connection failure. The overflow menu still provides Delete.

The SDK stores pending events in the account's existing desktop partition and keeps its encrypted-room rule of persisting ciphertext. A pending write rejected by local storage leaves an in-memory event that can still be retried in the running session. Restart recovery requires a successful pending write. The earlier chronological implementation cannot recover messages it never persisted.

The regression tests reproduced failed lookups after a timeline reset and a restart before the fix. The new tests use the real Matrix room, pending serializer and resend operation with a stubbed send response. They also cover an unavailable retry target, a failed retry returning to the bubble, and a composer send that hands off to the SDK.

Verification passed for the nine focused regressions, the broader chat suites, the Matrix IPC and SDK error suites, and the renderer, Electron and consumer-browser TypeScript projects. Lint completed with zero errors.
