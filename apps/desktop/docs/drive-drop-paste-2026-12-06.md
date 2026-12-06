# Drive: drag-and-drop and paste (2026-12-06)

Desktop Drive now takes files and folders dragged in from Finder, and images or files pasted with
`Cmd+V` / `Ctrl+V`, into the open Drive folder (or straight into a listed folder by dropping onto
its row). Drive's existing local scan and sync engine take the new files from there.

## Security boundary: no path from the window

The renderer never sends a filesystem path. A drop or paste crosses IPC as bytes plus plain
name segments, and main decides where they land:

```
window.atumMatrix.drive.uploadItems(items, targetFolderId?)
  items: { pathSegments: string[]; bytes: Uint8Array }[]
  targetFolderId?: opaque listed-row id (same UUID shape `enter` takes)
→ ipc { kind: 'uploadItems', items, targetFolderId? }
→ registerMatrixDriveIpc (requireUi, exact keys, parseDriveUploadItems)
→ MatrixDrive.uploadItems (parses again, resolves the folder, writes)
```

- `shared/matrix-drive.ts`: `MATRIX_DRIVE_UPLOAD_LIMITS` (100 files, 10 levels, 50 MiB per file,
  100 MiB per drop, 200-char segments) and `validDriveUploadSegment` (non-empty, NFC, ≤255 UTF-8
  bytes, no leading `.`, no `/` `\` `:`, no control characters or DEL, no surrounding spaces). The
  window and main share both, so they can't drift.
- `electron/matrix/drive.ts` `parseDriveUploadItems`: checks the whole batch before any write.
  Shape problems throw `matrix_drive_request_invalid`; too many items or bytes throw
  `matrix_drive_upload_too_large`. A path inside a dropped folder that is both a file and a folder
  is refused.
- `MatrixDrive.uploadItems`:
  - target: the open folder (`openFolderPath`) or a listed folder row (`resolve` + `recheck`:
    same inode, no symlink, inside the root, visible). Both need the same local-custody check
    (`requiredLocalBrowseRoot`) as the plus menu's Upload.
  - top-level files: written with `wx`; when the name is taken, the next free `name 2.ext`
    (`freeName`). Existing files are never overwritten, and a symlink at the name is never
    followed.
  - dropped folders: one fresh top folder per dropped root (`freeName` + non-recursive `mkdir`),
    subfolders created one level at a time, then `realpath(dir) === dir` so no link sits anywhere
    on the way. Files with the same name in the same batch get `name 2.ext`.
  - returns `read()`.

## Renderer

- `src/matrix/drive-drop.ts` (pure, tested): `hasDraggedFiles` (only `Files` drags, never
  internal UI drags), `readDroppedDriveItems` (`webkitGetAsEntry` recursion, taken before the first
  `await`; skips hidden files and names Drive can't hold; skips folders deeper than the limit; falls
  back to `dataTransfer.files`), `readPastedDriveItems` (Chromium's stand-in `image.png` and nameless
  clipboard images become the localized "Pasted image" plus the MIME type's extension), and
  `isEditableTarget`. Too many files, or too many bytes by `File.size`, are refused before any
  bytes are read.
- `src/matrix/drive-drop-zone.tsx` `useDriveDropZone`: a drag-depth counter (no flicker over
  child rows), Esc to cancel (copied from chat's `useFileDropZone`), the folder row under the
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
- Empty folders inside a dropped folder are not recreated, because only files cross.
- A Finder-copied file literally named `image.png` is renamed "Pasted image.png" (the same
  stand-in name Chromium gives screenshots).

## Verification

See the commit body / PR for the exact table. Focused suites: `electron/matrix/drive-ipc.test.ts`,
`electron/matrix/drive.test.ts` (real temp dirs: free names, fresh dropped folders, folder-row
target, symlink swap, withdrawn custody), `src/matrix/drive-drop.test.ts`,
`src/matrix/drive.test.tsx` and `src/matrix/drive-views.test.tsx`.
