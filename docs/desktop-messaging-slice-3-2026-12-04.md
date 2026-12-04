# Desktop messaging slice 3

| Requested outcome | State |
| --- | --- |
| Personal Requests inbox, Decline & Block, silent invites, and a faster cold launch | Implemented locally. Installed Desktop and live homeserver verification are pending. |

Personal invites now appear in a counted Requests disclosure. Joined rooms flow through the existing assistant, founder, notes, app, and chat projections. The invitation screen still uses the existing join and leave commands. Decline & Block takes the expected inviter, validates it against the current invite, merges the standard Matrix ignored-user account data, then declines. If the block write fails, the invite remains available to retry. Once the block succeeds, a subsequent leave failure still leaves the sender blocked. Team Space keeps its existing room ownership and command checks.

The human Desktop SDK uses a 20-event initial window and native lazy membership. Agent and app-bot intake keep their existing startup profile. A selected chat hydrates its member list, receipts and typing projection. Small roster pairs with incomplete sync membership hydrate in the background, with up to four reads at once. Exact audience and identity operations hydrate at their existing command boundaries. Notes to Self checks its own room before using it, saved-room sender-name search loads members only for named filters, and search fetches four room lists at a time. Group typing and roster previews use available state while the selected-room member load runs.

Electron main keeps up to 100 display rows in the existing safeStorage-backed encrypted store. The cache belongs to one Matrix user and homeserver and clears on logout or scope change. It preserves display names, MXC avatar references, snippets and activity counts. Before live sync, rows are read-only and can reuse avatar images already loaded in the window. Cached rows never enter `snapshot.rooms` or become a source for navigation or commands. A healthy ready snapshot replaces the saved view. An offline, denied or degraded state preserves the last good copy. Linux basic-text storage disables the cache.

## Adopt and reuse

| Need | Existing behavior reused |
| --- | --- |
| Request discovery | Element X's counted invites pattern and Atum's existing roster rows and invite actions. [Element X release notes](https://github.com/element-hq/element-x-ios/releases) |
| Decline & Block | Matrix leave and the existing `m.ignored_user_list` account-data merge. |
| Member loading | Matrix JS SDK sync options, member summaries and `Room.loadMembersIfNeeded()`. [Matrix JS SDK options](https://github.com/matrix-org/matrix-js-sdk/blob/develop/src/client.ts) |
| Cold-start rows | Atum's existing encrypted store, Matrix room preview projection and roster badges. |

## Local verification

Node 24 matches the Desktop workflow and is supported by the project engines. Verification reused the shared dependencies and linked the locked workspace-local streamdown package. The task stays in its isolated worktree. A signed-in Electron run against a live homeserver remains the acceptance step for cold-start layout and membership timing.

Focused Vitest passed 943 tests in 27 suites, including 849 renderer and SDK tests and 94 Electron tests. Focused ESLint returned zero errors and the same nine whitespace warnings as `origin/main`.

The full Desktop typecheck passed at an earlier implementation checkpoint. Host paging stalled the final full rerun in its first compiler stage. Final verification passed using the repository's renderer and Electron compiler options with all changed TypeScript files as roots, including both app entry points, and the full consumer-browser project.

## Changed files

```text
apps/desktop/electron/matrix/company-room-guard.ts
apps/desktop/electron/matrix/ipc-policy.test.ts
apps/desktop/electron/matrix/ipc-policy.ts
apps/desktop/electron/matrix/main.ts
apps/desktop/electron/matrix/roster-snapshot-cache.test.ts
apps/desktop/electron/matrix/roster-snapshot-cache.ts
apps/desktop/shared/matrix-assistant-room.ts
apps/desktop/shared/matrix.ts
apps/desktop/src/matrix/app-bot-dm.ts
apps/desktop/src/matrix/app.tsx
apps/desktop/src/matrix/assistant-room.ts
apps/desktop/src/matrix/cached-roster.tsx
apps/desktop/src/matrix/company-ai-sdk.ts
apps/desktop/src/matrix/company-message-search.ts
apps/desktop/src/matrix/conversation-controls.test.tsx
apps/desktop/src/matrix/conversation-controls.tsx
apps/desktop/src/matrix/conversation-copy.ts
apps/desktop/src/matrix/conversations.ts
apps/desktop/src/matrix/founder/sdk-founder-chat.ts
apps/desktop/src/matrix/ignore.test.ts
apps/desktop/src/matrix/ignore.ts
apps/desktop/src/matrix/notes-self.ts
apps/desktop/src/matrix/notifications.test.ts
apps/desktop/src/matrix/peer-identity.ts
apps/desktop/src/matrix/people.ts
apps/desktop/src/matrix/publish-result.ts
apps/desktop/src/matrix/room-members.test.ts
apps/desktop/src/matrix/room-members.ts
apps/desktop/src/matrix/roster-conversations.test.tsx
apps/desktop/src/matrix/roster-conversations.tsx
apps/desktop/src/matrix/roster-copy.ts
apps/desktop/src/matrix/roster-filter.ts
apps/desktop/src/matrix/roster-model.test.ts
apps/desktop/src/matrix/roster-model.ts
apps/desktop/src/matrix/roster-preview.ts
apps/desktop/src/matrix/sdk-app-bot-dm.test.ts
apps/desktop/src/matrix/sdk-conversations.test.ts
apps/desktop/src/matrix/sdk.ts
apps/desktop/src/matrix/startup-screen.test.tsx
apps/desktop/src/matrix/startup-screen.tsx
apps/desktop/src/matrix/work-history.ts
docs/desktop-messaging-slice-3-2026-12-04.md
```
