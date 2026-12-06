# Drive: drag-and-drop and paste (2026-12-06)

Desktop Drive now takes files and folders dragged in from Finder, and images or files pasted with
`Cmd+V` / `Ctrl+V`, into the open Drive folder (or straight into a listed folder by dropping onto
its row). Drive's existing local scan and sync engine take the new files from there.

## Security boundary: no path from the window

The renderer never sends a filesystem path. A drop or paste crosses IPC as bytes plus plain
name segments, and main decides where they land:

```
window.atumMatrix.drive.uploadItems(items, destination)
  items: { pathSegments: string[]; bytes: Uint8Array }[]
  destination: { openFolderId } (the view's opaque `folderId` captured at the drop/paste)
             | { targetFolderId } (opaque listed-row id, same UUID shape `enter` takes)
→ ipc { kind: 'uploadItems', items, openFolderId | targetFolderId }   (exactly one)
→ registerMatrixDriveIpc (requireUi, exact keys, strict UUID, parseDriveUploadItems)
→ MatrixDrive.uploadItems (parses again, pins the folder by identity)
→ drive-import-native `drop-place` (fd-relative writes from the bound root)
```

- `shared/matrix-drive.ts`: `MATRIX_DRIVE_UPLOAD_LIMITS` (100 files, 10 levels, 50 MiB per file,
  100 MiB per drop, 200-char segments) and `validDriveUploadSegment` (non-empty, NFC, ≤255 UTF-8
  bytes, no leading `.`, no `/` `\` `:`, no control characters or DEL, no surrounding spaces). The
  window and main share both, so they can't drift.
- `electron/matrix/drive.ts` `parseDriveUploadItems`: checks the whole batch before any write,
  with indexed loops so a hole in a sparse `items` or `pathSegments` array is refused, never
  skipped. Shape problems throw `matrix_drive_request_invalid`; too many items or bytes throw
  `matrix_drive_upload_too_large`. A path inside a dropped folder that is both a file and a folder
  is refused.
- `MatrixDrive.uploadItems` (main):
  - needs the import target (`importTarget()`: binding, owner, ready/syncing, verified local root)
    and the owned stdlib Python (`options.python`, wired in `main.ts` to the Hermes runtime);
    without either it refuses before anything is written.
  - destination, pinned by identity: the open folder only while `openFolderId` still equals the
    current `folderToken` (a fresh random UUID whenever the open folder changes, published as
    `view.folderId`), else `matrix_drive_folder_changed`; or a listed folder row (`resolve` +
    `recheck`: same inode, no symlink, inside the root, visible). Main sends the helper the
    folder's plain names under the root plus its `[dev, ino]`.
  - the helper's answer `changed` becomes `matrix_drive_folder_changed`; anything else that is not
    `completed` becomes `matrix_drive_file_unavailable`, after the folder is listed again.
- `electron/matrix/drive-import-native.ts` mode `drop-place` (the same isolated helper as the
  native import and Work placement): the bytes follow the JSON line on stdin. The helper opens the
  bound root by identity (`bound_target`), walks the destination name by name with
  `O_DIRECTORY|O_NOFOLLOW` and checks it is still the `[dev, ino]` main pinned. Every write after
  that is relative to a held directory descriptor:
  - top-level files: `O_CREAT|O_EXCL|O_NOFOLLOW`; a taken name (or a link there) moves to the next
    free `name 2.ext`. Nothing is overwritten or written through.
  - dropped folders: one fresh top folder per dropped root (`mkdirat`, next free name on `EEXIST`),
    held open; nested folders are `mkdirat` and then opened with `O_DIRECTORY|O_NOFOLLOW`, so an
    existing entry counts only when it is a real folder reached without a link. A parent renamed
    or swapped for a link mid-drop changes nothing: writes stay in the pinned real folder.
  - before each item the helper asks main to recheck the account and root (`checkTarget`, as an
    import's placement does); a no stops before the next write.
  - a file that fails part-way is removed again, only if it is still the one just created.

## Renderer

- `src/matrix/drive-drop.ts` (pure, tested): `hasDraggedFiles` (only `Files` drags, never
  internal UI drags), `readDroppedDriveItems` (`webkitGetAsEntry` recursion, taken before the first
  `await`; skips hidden files and names Drive can't hold; skips folders deeper than the limit; falls
  back to `dataTransfer.files`), `readPastedDriveItems` (Chromium's stand-in `image.png` and nameless
  clipboard images become the localized "Pasted image" plus the MIME type's extension), and
  `isEditableTarget`. Too many files, or too many bytes by `File.size`, are refused before any
  bytes are read.
- `src/matrix/drive-drop-zone.tsx` `useDriveDropZone`: a drag-depth counter (no flicker over
  child rows), Esc to cancel (copied from chat's `useFileDropZone`; it hides the overlay and keeps
  the depth, so a nested `dragenter` later in the same drag can't bring it back), the open folder's
  `view.folderId` captured at the drop or paste (if another folder is open once the bytes are read,
  nothing is sent and it says so; main checks the same id), the folder row under the
  pointer found through the views' shared `data-matrix-drive-item` / `data-matrix-drive-kind`
  attributes, a dashed frame plus a glass pill ("Drop files or folders to add to Drive" / "Drop to
  add to “X”"), an "Adding to Drive…" status, and plain alerts for too much, too many, skipped
  items, or a failed write (after a failure it lists the folder again). Paste is a `document`
  listener. It acts only while Drive is mounted and browsable, when the paste target is inside
  Drive or the page body, never in an input, textarea or contentEditable, and only when the
  clipboard holds files. A text paste is left alone.
- File drags over Drive always `preventDefault`, so Electron never opens the file itself, even
  when Drive can't take the drop (no local custody, or the hero screens). In that case no overlay
  shows and nothing is read.
- Views (`drive-browser.tsx` list and icons, `drive-column-view.tsx` with only the live column's
  rows, `drive-gallery-view.tsx`) take `dropTargetId` and draw the target folder with
  `DRIVE_DROP_TARGET_CLASS` and `data-matrix-drive-drop-target`.
- Copy: `drive-copy.ts` `drop.*` in en, vi, ja, zh and zh-hant.

## Decisions and known limits

- Bytes go over IPC rather than via Electron's `webUtils.getPathForFile`. Accepting paths from
  the window would break Drive's "no path from the window" invariant. The cost is memory: up to
  100 MiB of structured-clone copies per drop. That is acceptable for a bounded drop, and larger
  imports still go through the plus menu's main-owned picker or the native import.
- The folder-row target works only for rows main issued in the current listing (or search). In
  the column view, rows in earlier columns carry no id, so a drop there goes to the open folder.
- A write that fails part-way leaves the files already written. The UI says the drop failed
  and lists the folder again.
- Drops need the bundled Python runtime, as the native import does. Without it a drop shows the
  plain failure message.
- Main holds a drop's bytes in memory twice for a moment (the IPC copy and the helper's stdin
  buffer). That is bounded by the 100 MiB limit.
- Empty folders inside a dropped folder are not recreated, because only files cross.
- A Finder-copied file literally named `image.png` is renamed "Pasted image.png" (the same
  stand-in name Chromium gives screenshots).

## Verification

See the commit body / PR for the exact table. Focused suites: `electron/matrix/drive-ipc.test.ts`,
`electron/matrix/drive.test.ts` (real temp dirs: free names, fresh dropped folders, folder-row
target, symlink swap, withdrawn custody, open-folder id refused after navigation, and the native
helper with nested-folder, parent and file-name link swaps mid-drop plus a pinned destination
swapped for a link or another folder), `src/matrix/drive-drop.test.ts`,
`src/matrix/drive.test.tsx` (navigation during a drop or paste read, main's folder-changed answer,
Esc then a nested `dragenter`) and `src/matrix/drive-views.test.tsx`.

## Review round 1 fixes (2026-12-06)

Sol R1: P1 pathname TOCTOU on writes → fd-pinned `drop-place` helper; P1 open folder changing
during an async read → `view.folderId` captured and checked in the window and in main; P2 strict
UUID regex and sparse-array refusal; P2 Esc keeps the drag depth.
