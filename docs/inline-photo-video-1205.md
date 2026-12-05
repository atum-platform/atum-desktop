# Inline photos and videos in Matrix chats (REQ-MSG-PARITY-01, P0-Desktop-A)

Date: 2026-12-05

Desktop chats used to send every picture as a plain file card. Videos also showed up as filename text.
They now send and show photos and videos inline, the way other Matrix clients do.

## Step 1: preparation, IPC and SDK (commit `7a668659`)

- `src/matrix/media-prepare.ts` prepares a photo for upload. It re-encodes the image through a canvas
  (longest side 2560 px, EXIF/GPS removed), keeps GIF bytes as they are, and makes an 800 px JPEG
  thumbnail. For a video it reads the size, duration and a poster frame.
- The `attach` command takes an optional `media` field. The SDK sends `m.image` or `m.video` with
  `info.w`, `info.h`, `info.duration` and a thumbnail. Encrypted rooms get `file` and `thumbnail_file`;
  a plain `url` is used only in a room confirmed as unencrypted.
- `matrixAttachmentMsgtype()` still returns only `m.file` or `m.image`, so assistants never ingest videos.

## Step 2: UI and copy

- **Composer** (`app.tsx`): the Photos picker accepts `image/*,video/*`.
  - Outside Team Space, a photo or video is prepared while it sits staged. Send and Enter stay off
    until it is ready.
  - The staged chip shows a `data:` thumbnail. The window's CSP `img-src` has no `blob:`.
  - A picture that can't be read shows the localized `mediaUnreadable` notice (`role="status"`) and is
    never sent raw. A file that is too large shows the existing size alert.
  - SVG and video formats outside the allowlist are staged as ordinary files. Team Space always keeps
    its Company Drive file path and never runs preparation.
- **Transcript** (`rich-row.tsx`):
  - `MatrixPhotoBubble` reserves a frame sized from the event's own dimensions, so the page doesn't move
    when the picture arrives. It loads the thumbnail through the shared `readThumbnail` cache
    (`person-info-model.ts`); a photo without a thumbnail loads its full bytes instead. Clicking opens
    the shared `ImageLightbox`, which fetches the full picture as a `data:` URL.
  - `MatrixVideoBubble` shows the poster, or a plain surface when there is none, with a Play button. It
    downloads nothing until Play is pressed, then plays from an object URL (allowed by `media-src blob:`)
    that is revoked when it is replaced or the row unmounts.
  - When a photo, the full lightbox picture or a video fails, the row says so and offers Try again and
    Save. It never shows a blank box or a Play button that does nothing.
- **Lightbox** (`components/chat/zoomable-image.tsx`): `ImageLightbox` gains an optional visible Close
  button, an always-present screen-reader `DialogTitle`, and an optional loading or error-with-retry
  status for the full picture.
- **Copy** (`rich-content-copy.ts`): new strings in all five locales (en, vi, ja, zh, zh-hant). The photo
  strings come from `bot-api-copy.ts`, so a photo is described the same way everywhere.

## Verification

Focused Vitest suites:

- `rich-row.test.tsx`: photo, lightbox and video states, plus copy in all five locales.
- `app.test.tsx`: staging, the Send gate, the unreadable and too-large notices, and non-media files from
  the Photos picker.
- `vietnamese-copy-guard.test.tsx`, `media-prepare.test.ts`, `read-invocation.test.ts`.

Also run: desktop typecheck, ESLint on the touched files, `scripts/public_guard.py` and `git diff --check`.

## Known follow-ups (not blocking)

- A re-encoded photo keeps its original file name, so a `.png` converted to JPEG still ends in `.png`.
- No app-level test covers the Team Space fence for the Photos picker. The fence is the explicit
  `!teamSpaceBox` check in both staging and send.
