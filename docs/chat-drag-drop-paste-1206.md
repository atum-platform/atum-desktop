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
| `canAttach` = not `disabled`, no app `recipient`, not `attachClosed` (Team Space without Company Files or the channel's attachment capability, or the private Chief of Staff chat), not a thread outside Company Files, not editing a message. This matches where the `+` offers attachments. | `MatrixComposer` |
| When files are not allowed, an OS file `dragover`/`drop` is still `preventDefault`ed, so Electron never opens the file. No frame is shown and nothing is staged. | `useComposerFileDrop` |
| Dropped folders are counted, never staged. The box says "Folders can't be attached…". Detection uses `webkitGetAsEntry().isDirectory`. When entries are unavailable, it falls back to an empty, untyped, extensionless `File`. | `droppedFiles` |
| Paste takes files from `clipboardData.files` and `items`, deduplicated. Chromium exposes the same blob through both. | `clipboardFiles` |
| A nameless or Chromium-generic `image.png` gets a dated name such as `Pasted image 2026-12-06 at 14.03.09.png`. The extension comes from the MIME type. Real file names are kept. | `namePastedFile` |
| A paste with no files, or where `canAttach` is false, is left alone (no `preventDefault`), so text paste is unchanged. A Finder copy (file plus its name as `text/plain`) is consumed, so the name never lands in the box. Rich text (`text/html` + non-empty `text/plain`) whose only "files" are clipboard-invented images (Word/Pages also put a picture of the selection) stays a text paste. | `pastedAttachments` |
| Photos and videos from a drop, a paste or the Photos picker go through `prepareImageAttachment` / `prepareVideoAttachment` as inline media outside Team Space. Other files, and everything in Team Space (Company Drive path), stage as plain files. The Files picker keeps staging everything as files. | `stageFiles`, `stagedMediaKind` |
| Previews are prepared **one at a time** (queue), so a run of large pictures never decodes two at once. Each file has its own `AbortController`. Removing a file, switching rooms or closing the box aborts its preparation. | `prepareNext`, `unstage` |
| Limit: `MAX_STAGED_FILES` (10, the controller's `MATRIX_MAX_TURN_INPUTS`) minus the Drive files the turn reads. Files over 20 MB (`MATRIX_MAX_FILE_BYTES`) or past the limit stay out with a notice. The others still stage. | `planStagedFiles` |
| Send uploads staged files **sequentially** via `runMatrixCommand({ kind: 'attach' })`, then the words. Each sent file leaves the box immediately. If one fails, only the unsent files stay staged and the words go back in the box, so nothing is lost or sent twice. | `sendMessage` |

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
- The app-recipient gate (`recipient`) shares the `canAttach` expression
  with the tested `edit` and `attachClosed` gates. It has no dedicated
  integration test.

## Verification

From `apps/desktop`:

```sh
npx vitest run src/matrix/composer-attachments.test.ts
npx vitest run src/matrix/app.test.tsx -t "stage|staged|Photos|photo|attach|file|preparation|drop|paste|editing a message|attachments are closed"
npm run typecheck
npx eslint src/matrix/app.tsx src/matrix/composer-attachments.ts src/matrix/composer-attachments.test.ts src/matrix/composer-drop-zone.tsx src/matrix/copy.ts src/matrix/app.test.tsx
```
