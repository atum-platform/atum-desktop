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

## R2-B: UI fixes after the first cross-family review

- **Bounded memory:**
  - A timeline row never downloads a photo's original. A photo with no thumbnail, or a thumbnail that
    failed, shows a frame with **Open photo** that loads the original in the lightbox.
  - The lightbox lets the original go when it closes.
  - Thumbnails and posters are read only once a row is within about a screen of view
    (`IntersectionObserver`), still four at a time.
  - The shared thumbnail cache (`person-info-model.ts`) now caps both entry count (96) and total
    `data:` URL size (48 MiB), dropping the oldest entries first.
- **Composer aborts:** each preparation gets an `AbortController` signal. Replacing or removing the
  file, switching rooms or unmounting aborts it, and an abort unstages the file silently.
- **Codec fallback:** a readable video that comes back with `prepared.fallbackFile` is staged as an
  ordinary file (`m.file`).
- **Lightbox resilience:** a new picture is decoded off screen and swapped in only after it loads. If
  it doesn't decode, the picture already on screen stays, and a *Photo unavailable* notice with
  *Try again* appears (retrying the same bytes decodes them again). If the thumbnail fails, the row
  shows *Preview unavailable* with *Try again* and still opens the original.
- **P2 fixes:**
  - The lightbox has its own round Close button at the corner, with Download beside it at `right-12`.
    The two targets no longer overlap.
  - `mediaFrame` keeps both sides within 320 px, so a 100 × 1000 portrait is 32 × 320.
  - Forward is hidden on `m.video` rows, because `forward-content.ts` refuses them.

## Verification

Focused Vitest suites:

- `rich-row.test.tsx`: photo, lightbox and video states, plus copy in all five locales.
- `app.test.tsx`: staging, the Send gate, the unreadable and too-large notices, and non-media files from
  the Photos picker.
- `vietnamese-copy-guard.test.tsx`, `media-prepare.test.ts`, `read-invocation.test.ts`.

Also run: desktop typecheck, ESLint on the touched files, `scripts/public_guard.py` and `git diff --check`.

## Known follow-ups (not blocking)

- No app-level test covers the Team Space fence for the Photos picker. The fence is the explicit
  `!teamSpaceBox` check in both staging and send.
