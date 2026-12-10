# Photos in Bot API app chats (Desktop)

Date: 2026-12-10 · `REQ-MOON-PHOTOS-DESKTOP-01` (owner-approved). Branch `feat/app-chat-photos`.

**Contract churn: none. Server churn: none.** Desktop only. Photos go out on the existing composer
`m.image` path. There is no new uploader, no new staging state and no new send route.

## Problem

In an app's direct chat the composer's recipient is always the app's bot. The single
`attachEligible = !recipient && …` gate in `src/matrix/app.tsx` therefore turned off Photos and
Files for every app. The `+` menu then showed "Moon can only read text messages for now." That is
out of date for Bot API apps: their host forwards a person's `m.image` to the app as
`kind: 'photo'`.

## What changed

- **Two gates instead of one** (`MatrixComposer`, `app.tsx`):
  - `filesEligible` covers files. It is unchanged from the old gate: no app recipient, no Team
    Space closure, and no thread outside Company Files.
  - `photosOnly` is new. It applies in a Bot API app's **direct** chat (`botApiRoom`, the room is
    direct and the recipient is that bot), under the same `attachClosed` and thread rules.
  - `attachEligible = filesEligible || photosOnly` still drives `canAttach`, so the drop and paste
    entry points follow it.
  - A legacy-turn app keeps both gates off and keeps the `attachTextOnly*` reason. This includes a
    legacy app's own chat and a legacy app picked as recipient in a group.
- **One staging gate for every entry point.** The Photos picker, the Files picker, drag and drop
  and paste all end in `stageFiles`. When `photosOnly` is true, `stageFiles` keeps only JPEG, PNG
  and WebP files (`isBotApiPhotoFile`) and caps the box at four (`planStagedFiles(…, { max })`).
  It stages accepted files as inline images (`stagedMediaKind`), so they take the existing
  `prepareImageAttachment` path.
- **Send path.** `sendableStaged` and `sendMessage` send `botApiSendablePhotos(staged)` in a
  photos-only chat. That is only readable, prepared inline images, at most four. Files staged
  earlier, while the chat still took files, wait unsent. Each photo goes through the existing
  `runMatrixCommand({ kind: 'attach', media })`, then the words go through the room's ordinary
  Bot API Matrix send.
- **`+` menu** (`composer-plus.tsx`). When Photos is available and Files isn't, Photos stays
  enabled. A greyed Files entry follows it, with the reason `attachPhotosOnly(app)` /
  `attachPhotosOnlyApps`. When neither is available, the old standalone greyed Files entry is
  unchanged.
- **Notices.** The existing attach notice line (`data-matrix-attach-notice`, same as
  `tooManyFiles`) adds `photo-limit` → `attachPhotoLimit(4)` and `photo-type` →
  `attachPhotoType`. The Photos picker's `accept` narrows to `image/jpeg,image/png,image/webp` in
  a photos-only chat.
- **Copy.** The four locked strings went into all five locale blocks of `src/matrix/copy.ts`
  verbatim. No other copy changed.

## Limits and their source

| Limit | Value | Source |
| --- | --- | --- |
| Photo types | JPEG, PNG, WebP | `BOT_API_PHOTO_MIME_TYPES` (new runtime constant in `shared/bot-api-protocol.ts`, which already declared the same `BotApiPhotoMimeType` union; `electron/matrix/bot-api-media.ts` enforces the same three on inbound bot photos). It mirrors the cloud controller's Bot API ingress schema. That schema lives in `packages/cloud-controller`, which is **not vendored in this repo**, so the coordinator reported it and it was not checked here. |
| Photos per message | 4 | `BOT_API_MAX_PHOTOS` in `shared/bot-api-protocol.ts`. Same source and caveat as the photo types. |
| Bytes per photo | 20 MB | The existing `MATRIX_MAX_FILE_BYTES`, enforced by `planStagedFiles`, `prepareImageAttachment`, the IPC policy and the SDK. No new size limit. |

`prepareImageAttachment` re-encodes every non-GIF image to JPEG or PNG. Sent bytes therefore stay
inside the accepted types, and a GIF is refused before staging.

## Verification

Commands ran from `apps/desktop` unless noted. Dependencies came from symlinks to the shared
dependency store; nothing was installed.

- `composer-attachments.test.ts`: new tests for the type check, the `max` cap with the 20 MB rule,
  and `botApiSendablePhotos`.
- `composer-plus.test.tsx`: Photos open with Files greyed and the reason; Files never fires.
- `app.test.tsx`:
  - Bot API Moon chat: Photos on and Files greyed with the new reason; the Photos picker `accept`
    is narrowed.
  - Legacy Moon chat: both pickers off with `attachTextOnly`; drop and paste stage nothing.
  - A drop of jpeg, gif, pdf and webp stages only the jpeg and webp and shows the type notice.
  - A paste of four photos is accepted, and a fifth is refused with the limit notice.
  - The Photos picker refuses a video with the type notice.
  - Send carries the prepared `m.image` (`attach` with `media`) and then the words to the Moon
    room.
  - The existing Skinexa Bot API test was updated to the new behaviour.
- Normal chats: the existing group and person attach, drop, paste and send suites still pass
  unchanged.

## Round 2 (review HOLD: two P1s and one P2)

- **P1-1: hidden items could use up the four photo slots.** A draft staged before the chat was
  known as a Bot API chat was hidden but still counted. Examples: four PDFs staged while the
  catalog was loading, or six photos.
  - Now, when photo-only mode turns on (catalog arrives, recipient changes), an effect rebuilds the
    box through the same `stageFiles` gate. Readable inline photos stay, up to four. Every other
    entry is unstaged, and its file goes back through `stageFiles`. A JPEG/PNG/WebP staged as a
    plain file comes back as a prepared photo. Anything else is refused with `attachPhotoType`, and
    photos past four with `attachPhotoLimit`.
  - **Option chosen: remove with the notice.** The alternative was keeping excluded items visible
    but unsendable. That would show the person something Send silently skips, and would keep
    holding it. Removing it with the existing notice line means nothing is lost without a word and
    nothing is held out of view. What the box shows, counts and sends is always the same list.
  - The four-photo capacity now counts only eligible photos (`botApiSendablePhotos`). This is a
    safety net; after the rebuild it equals the staged list.
- **P1-2: the Photos picker worked during an edit.** In a Bot API chat in edit mode, the Photos
  entry is withdrawn from the `+` menu and the picker input is disabled. When the native picker
  returns, `stagePhotoOrVideo` checks `canAttachRef` again, because the box can go into an edit
  while the picker is open. Saving an edit therefore never leaves a photo queued.
- **P2: photo eligibility is bound to the selected bot.** `photosOnly` now requires
  `isDirectAppBotRoom(recipientApp)` and `isBotApiRoomForApp(messages, recipientApp)` from
  `shared/bot-api-room.ts`, instead of the room-wide `botApiRoom` plus `room.direct`. Another
  catalog bot's Bot API message in a shared room that still carries a direct marker no longer
  turns photos on for the recipient.
- **Tests added** (`app.test.tsx`, "REQ-MOON-PHOTOS-DESKTOP-01"). All five fail against the
  Round 1 code and pass now:
  1. Four PDFs staged before the catalog: the box empties with the type notice, and a new JPEG
     stages.
  2. Six photos staged before the catalog: four stay with the limit notice, and Send sends exactly
     those four.
  3. Edit in a Bot API chat: the Photos entry is gone, the picker is disabled, a late picker result
     is ignored, and Save sends only the edit with nothing queued.
  4. The box goes into an edit while the picker is open: the returned photo is ignored.
  5. A room shared with a second Bot API bot, with a stale direct marker: photos stay off for the
     selected legacy bot.
- **R3:** The rebuild waits while a send is running, keyed on the composer's existing `sending`
  state, then rebuilds whatever is left once the send settles. A file still uploading is never
  requeued under a new id, and a failed one stays once and is rebuilt to the photo-only rules.
- **R3:** Photo eligibility now also requires the app's declared `transport_mode === 'bot_api'`, so
  a legacy app with Bot API history in the room gets no Photos. The shared helper is unchanged.
- **Not fixed (reported only): ordinary chats have the same hole on `main`.** In a normal chat,
  the Photos picker stays enabled during an edit, a picked photo stages, and it remains queued
  after Save. This was checked with a throwaway probe test, not committed. It is outside this
  request and needs its own fix.

## Known gaps

- The server-side acceptance (the host forwards `m.image` as `kind: 'photo'`; the ingress
  schema's jpeg/png/webp types and four-photo limit) is reported by the requesting team. This
  repo doesn't contain it. A live check against a Bot API app (for example Moon) is still needed
  before calling this live.
- Each photo goes as its own `m.image` event. Whether the host groups up to four consecutive
  photos into one update, or sends one update per photo, is decided server-side.
- Group Bot API rooms are unchanged: there the bot is addressed by mention, not as recipient, and
  ordinary group attach rules apply.
