# Desktop chat: drag-and-drop, paste and multi-file attachments

Branch `feat/desktop-chat-dnd-paste` (2026-12-06).

The Desktop Matrix composer now takes files three more ways besides the `+`
pickers. All of them end in one staging list in `MatrixComposer`
(`apps/desktop/src/matrix/app.tsx`):

- **Drag-and-drop from Finder** anywhere over the chat column, both the
  transcript and the box, and over an open thread panel, which stages into
  the thread's box.
- **Paste (`Cmd+V`)** of screenshots, browser *Copy Image* and files copied
  in Finder.
- **Several files at once**: up to 10 staged files. The `+` menu's
  **Photos and videos** and **Files** pickers accept `multiple`.

## Behaviour

| Rule | Where |
| --- | --- |
| Only an OS file drag counts (`Files` in `dataTransfer.types`). Room drags in the sidebar (`application/x-atum-team-space-room`, any `application/x-atum-*` type), text and links pass through. | `isExternalFileDrag` |
| The drop frame (`data-matrix-drop-overlay`, localized "Drop files to attach") appears only when the box takes files (`canAttach`). A depth counter keeps it from flickering over child elements. | `useComposerFileDrop`, `ComposerDropOverlay` |
| `Escape` during a file drag hides the frame and swallows the trailing drop (as `use-file-drop-zone.ts` does). The depth counter is not reset mid-gesture, so a nested `dragenter` cannot bring a cancelled frame back. A new gesture (depth 0) is accepted again. It registers on the top `ESCAPE_PRIORITY.drag` layer and stops the key in capture. | `useComposerFileDrop` |
| `canAttach` = not `disabled`, no app `recipient`, not `attachClosed` (Team Space without Company Files or the channel's attachment capability, or the private Chief of Staff chat), not a thread outside Company Files, not editing a message. This matches where the `+` offers attachments. | `MatrixComposer` |
| `sendMessage` checks the same eligibility again (`attachEligible`). While an app recipient is selected, or attachments are otherwise closed, staged files are hidden and never sent: a legacy app group no longer posts them to the whole room before routing the words to the app. They stay in state and reappear, ready to send, when Conversation is chosen again. | `sendMessage`, `sendableStaged` |
| When files are not allowed, an OS file `dragover`/`drop` is still `preventDefault`ed, so Electron never opens the file. No frame is shown and nothing is staged. | `useComposerFileDrop` |
| Dropped folders are counted, never staged. The box says "Folders can't be attached…". Detection uses `webkitGetAsEntry().isDirectory`. When entries are unavailable, it falls back to an empty, untyped, extensionless `File`. | `droppedFiles` |
| Paste takes `clipboardData.files` when it holds anything, and reads `items` (`kind === 'file'`) only when `files` is empty. Chromium 152 builds a separate `File` per read, and a screenshot's two copies can differ in `lastModified` by a few milliseconds, so deduplicating both lists staged one paste twice. | `clipboardFiles` |
| A nameless or Chromium-generic `image.png` gets a dated name such as `Pasted image 2026-12-06 at 14.03.09.png`. The extension comes from the MIME type. Real file names are kept. | `namePastedFile` |
| A paste with no files, or where `canAttach` is false, is left alone (no `preventDefault`), so text paste is unchanged. A Finder copy (file plus its name as `text/plain`) is consumed, so the name never lands in the box. Rich text (`text/html` + non-empty `text/plain`) whose only "files" are clipboard-invented images (Word/Pages also put a picture of the selection) stays a text paste. | `pastedAttachments` |
| Photos and videos from a drop, a paste or the Photos picker go through `prepareImageAttachment` / `prepareVideoAttachment` as inline media outside Team Space. Other files, and everything in Team Space (Company Drive path), stage as plain files. The Files picker keeps staging everything as files. | `stageFiles`, `stagedMediaKind` |
| Previews are prepared **one at a time** (queue), so a run of large pictures never decodes two at once. Each file has its own `AbortController`. Removing a file, switching rooms or closing the box aborts its preparation. | `prepareNext`, `unstage` |
| Limit: `MAX_STAGED_FILES` (10, the controller's `MATRIX_MAX_TURN_INPUTS`) minus the Drive files the turn reads. Files over 20 MB (`MATRIX_MAX_FILE_BYTES`) or past the limit stay out with a notice. The others still stage. | `planStagedFiles` |
| Send uploads staged files **sequentially** via `runMatrixCommand({ kind: 'attach' })`, then the words. Each sent file leaves the box immediately. If one fails, only the unsent files stay staged and the words go back in the box, so nothing is lost or sent twice. | `sendMessage` |
| Each staged file gets its own transaction ID at staging time (`atum-a-<uuid>`, `MATRIX_COMPOSER_ATTACH_TXN`) and sends as `matrixTransactionId` on every attempt. `ipc-policy.ts` accepts only that renderer prefix, never main's `atum-f-` or `atum-cf-`. After a failure before the event send (upload, trust), Send retries under the same ID. When the event send itself fails and the SDK keeps the message in its detached pending list, the SDK raises `matrix_send_failed_pending`. The file then leaves the box and its transcript bubble's Try now is its only retry, the same handoff as a failed text send (`docs/failed-send-retry-1129.md`). The files after it and the words stay in the box. A retry under the same ID resends the kept event (`sendWithTransaction`), so the file never uploads or posts twice. | `sendMessage`, `sdk.ts` `attach`, `turn.ts` |

The composer exposes `canAttach` and `attachDropped(files, directories)` on
`MatrixComposerActions`. The chat column and the thread panel use them
through `useComposerFileDrop`. The chat column's drop zone sits on its
`display: contents` wrapper, so a drop on the thread panel (a sibling) stays
the thread's. assistant-ui's built-in attachment paste
(`addAttachmentOnPaste`) is turned off: the Matrix composer owns paste.

Existing selectors are kept. Each staged file is a
`[data-matrix-staged-file]` row, and thumbnails keep
`[data-matrix-staged-preview]`. The list wrapper is
`[data-matrix-staged-files]`.

## Files

- `apps/desktop/src/matrix/composer-attachments.ts`: pure drag, paste and
  staging helpers, with unit tests in `composer-attachments.test.ts`.
- `apps/desktop/src/matrix/composer-drop-zone.tsx`: the drop hook and its
  overlay.
- `apps/desktop/src/matrix/app.tsx`: the staged-list state, the preparation
  queue, paste, `multiple` pickers, sequential send and the drop zones.
- `apps/desktop/src/matrix/copy.ts`: `dropFiles`, `tooManyFiles`,
  `folderNotSupported` in en, vi, ja, zh-Hans and zh-Hant.

## Decisions and known gaps

- Picker choices now **add** to the box instead of replacing the staged
  file, the same as drop and paste. The old "replace" test now covers the
  incremental, one-at-a-time preparation.
- Drops outside the chat column and thread panel (sidebar, settings) are
  not intercepted here. Whether the Electron window navigates on a stray
  file drop is still a window-level `will-navigate` concern, outside this
  change.
- Staged files hidden behind an app recipient keep their place in the
  ten-file limit. Choosing Conversation again shows them.
- Main-originated attachments (`atum-f-`, `atum-cf-`) keep their existing
  errors. Main is their retry owner, so the pending handoff applies only to
  the composer's `atum-a-` transactions.

## Review round 1 fixes (Sol R1)

- P1: one Chromium 152 screenshot paste staged two copies (`clipboardFiles`).
- P1: an attachment whose event send failed had two retry paths (the box
  and the SDK's failed bubble), and a box retry minted a new transaction.
- P1: a file staged under Conversation was posted to the whole room when an
  app recipient was selected before Send.
- P2: the composer drop zone had no Escape cancel or trailing-drop guard.

Regression tests: `composer-attachments.test.ts` (files and items copies
5 ms apart), `composer-drop-zone.test.tsx` (Escape, nested re-enter,
trailing drop), `app.test.tsx` (same-transaction retry, pending handoff to
the bubble, recipient switch), `sdk-plain-rooms.test.ts` (kept pending event
resent under its transaction, one upload) and `ipc-policy.test.ts`
(transaction prefix allowlist).

## Verification

From `apps/desktop`:

```sh
npx vitest run src/matrix/composer-attachments.test.ts src/matrix/composer-drop-zone.test.tsx
npx vitest run src/matrix/sdk-plain-rooms.test.ts electron/matrix/ipc-policy.test.ts
npx vitest run src/matrix/app.test.tsx -t "stage|staged|Photos|photo|attach|file|preparation|drop|paste|editing a message|attachments are closed"
npm run typecheck
npx eslint src/matrix/app.tsx src/matrix/composer-attachments.ts src/matrix/composer-attachments.test.ts src/matrix/composer-drop-zone.tsx src/matrix/copy.ts src/matrix/app.test.tsx
```
