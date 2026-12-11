# An edit takes no photo or file, in every chat (Desktop)

Date: 2026-12-12 · `BUG-EDIT-MODE-PHOTO-PICKER-NORMAL-CHATS` (next Desktop release). Branch
`t3/edit-mode-photo-picker-chats`, based on `origin/main` `334120dc`.

**Contract churn: none. Server churn: none. Copy churn: none.** Desktop renderer only
(`src/matrix/app.tsx`, `MatrixComposer`).

## Problem

Someone edits a message they already sent in an ordinary chat (a group, or a one-to-one chat with a
person). They open the `+` and pick an image from Photos and videos. The box stages the image, and
Save sends only the new words (`saveEdit` → `{ kind: 'edit', body }`). The image stays in the box and
goes out with the next message.

`REQ-MOON-PHOTOS-DESKTOP-01` had already closed this hole in Bot API app chats only
(`photosEditing = photosOnly && mode?.kind === 'edit'`). Ordinary chats still offered Photos, and
Files too, during an edit. The pickers' change handlers did not check for an edit, except the Photos
handler in a Bot API chat. Drop and paste were already safe, because `canAttach` excludes an edit.

## What changed

- **Neither picker during an edit, in any chat.** `editingMessage = mode?.kind === 'edit'` replaces
  `photosEditing`. The `+` drops Photos and Files while an edit is open: `photos: attachEligible &&
  !editingMessage`, `files: filesEligible && !editingMessage`. Both hidden `<input type="file">`s are
  disabled too. The `+` stays, and so do the routines and skills entries. A greyed Files entry with a
  reason still shows where one applied before (Team Space closure, app text-only, Bot API
  photos-only). No new copy.
- **A picker that returns into an edit stages nothing.** The native picker can still be open when
  the edit starts, for example when it was opened just before pressing Up, or from the message menu.
  `stageAttachment` and `stagePhotoOrVideo` now return early when `editingRef.current` is true.
  `beginEdit` sets that ref (and `canAttachRef`) synchronously, so a result that lands before the
  edit's render is also dropped. The Bot API guard (`photosOnly && !canAttachRef.current`) is
  unchanged. The new guard checks only for an edit, not for `canAttach`. As a result, a box that is
  only briefly `disabled`, with a send or a Drive task status check in flight, still keeps a file
  that was legitimately chosen. This preserves the existing "staged file with four Drive reads"
  behaviour.
- **Files staged before the edit stay, out of sight.** `sendableStaged` is `NO_STAGED` while an edit
  runs. Chips staged earlier wait unseen (as the draft's words do in `draftBeforeEdit`) and come back
  when the edit is saved or cancelled. They then go with the next message as before. The box never
  shows them beside an edit as if Save would send them. Save no longer waits on media preparation
  that is hidden during an edit (`preparingMedia && attachEligible && !editingMessage`). Enter,
  Send-file and Try again were already blocked during an edit.

Unchanged: normal photo and file sends, drop and paste gates, Bot API photo rules, and `saveEdit`.

## Tests

New `describe('an edit in an ordinary chat takes no photo or file (BUG-EDIT-MODE-PHOTO-PICKER-NORMAL-CHATS)')`
in `src/matrix/app.test.tsx`:

- For a group and for a one-to-one chat with a person: during an edit, both inputs are disabled and
  neither entry is in the `+` menu. Late results from both pickers are ignored. Save sends only
  `{ kind: 'edit', body }`. The next message sends words with no `attach`.
- The Photos picker opens before the edit and returns after it starts: nothing is staged and nothing
  is prepared.
- A photo staged before Up-to-edit is hidden during the edit and is not sent by Save. It comes back
  afterwards and goes as `attach` then `send` with the next message.

All four new tests fail on `origin/main` without the `app.tsx` change.

Verification (Node 24, `npm ci --workspace apps/desktop --ignore-scripts`, lockfile-exact, in this
checkout only):

- `vitest run --project ui src/matrix/app.test.tsx src/matrix/composer-plus.test.tsx
  src/matrix/composer-attachments.test.ts`: 3 files, 623 tests passed.
- `tsc -p . --noEmit`: clean.
- `eslint src/matrix/app.tsx src/matrix/app.test.tsx`: 0 errors. The warning count matches the
  baseline.

## Save completion after Cancel

The first review reproduced an edit request finishing after Cancel had restored a draft caption.
Save now checks whether the same edit still owns the composer before restoring text on failure
or ending edit mode on success. Starting another edit creates a distinct edit object even for
the same message. Cancel and switching to a reply transfer ownership immediately.

The regression cases hold both photo preparation and the edit request open. After Cancel, they
complete the request with success or failure and verify that the next Send submits the original
photo and caption exactly once.
