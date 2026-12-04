# Desktop messaging slice 3

| Requested outcome | State |
| --- | --- |
| Personal Requests inbox, Decline & block, silent invites, and cold-launch roster cache | Implemented locally. Installed Desktop and live homeserver verification are pending. |

Personal invites appear in a counted **Requests (N)** disclosure that starts expanded when non-empty with a semantic pending accent and hides under incompatible filters (such as `Favourites`). Human invitations surface the sender's name and `@handle`/MXID for triage; only known local registered assistants and app bots on the account's own homeserver receive the `From an assistant` badge (preserving any verified/official mark alongside it). Joined rooms flow through the existing assistant, founder, notes, app, and chat projections. Invitations stay silent (no chime unless the room is joined).

Decline & block requires an explicit destructive confirmation dialog, validates the inviter against the current invite, refuses self, own assistants, app bots, official accounts, founder, and assistant-typed rooms in both UI and main/SDK, merges the standard Matrix `m.ignored_user_list` account data, and then leaves. If the block write fails, the invite remains available to retry. If blocking succeeds while leaving fails, the sender stays blocked (`ignoredInvitation` hides their invites in Atum) and specific error guidance is surfaced. `declineAndBlock` shares `leave` parity in `main.ts` (preview close, one-conversation guard) and `company-room-dispatch.ts` / `company-room-guard.ts`.

Electron main stores up to 100 renderer-projected display rows in the existing `safeStorage`-backed encrypted store under `roster-v2` (cleaning up `roster-v1`) with debounced disk writes (flushed on quit) and runtime shape validation on load/IPC. Encrypted (`E2EE`) rooms omit decrypted preview text and sender strings at rest. The cache belongs to one Matrix user and homeserver and clears only on explicit sign-out, session-ended, or account mismatch—never on cold-launch `signed_out` frames before `connecting`. Before live sync, `MatrixRosterConversations` projects cached rows into the same read-only `MatrixRoomRow` layout (no layout jump), and cached rows never enter `snapshot.rooms` or drive navigation/commands. Linux `basic_text` storage disables the cache.

## Adopt and reuse

| Need | Existing behavior reused |
| --- | --- |
| Request discovery | Element X's counted invites pattern and Atum's existing `MatrixRoomRow`, verification marks, and invite actions. |
| Decline & block | Matrix leave, `ConfirmDialog`, and the existing `m.ignored_user_list` account-data merge (`changeIgnoredUser`). |
| Cold-start rows | Atum's existing `EncryptedStore`, `MatrixRosterConversations`, `matrixRosterPreview`, and `RosterBadge`. |
