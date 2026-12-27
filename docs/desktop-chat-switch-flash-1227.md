# Chat switching without a flash

REQ-DESKTOP-CHAT-SWITCH-FLASH-01. Reported as "theres a flashing behavior when i switch between chats on desktop". The app remains at 0.20.98.

A switch should paint exactly two pictures: the old chat, then the new one, complete. Each cause below painted something in between.

## Causes and fixes

| What was visible | Cause | Fix |
| --- | --- | --- |
| The whole window emptied: four roster rows, "no chat open", and the system language and appearance | Main's control state and the SDK's display reach the window over two channels, a few milliseconds apart. `src/matrix/snapshot-subscription.ts` drew the gap as an empty account. | Keep the last agreed frame until both halves carry the same revisions. |
| The right panel vanished and slid back in | The panel belongs to one chat, and an effect reopened it after the new chat had painted. The frame then ran its opening motion. | `src/matrix/app.tsx` decides the panel while rendering. `src/app/atum/shell-frame.tsx` treats a new conversation like a new screen: no motion. The toggle still animates. |
| Long chats showed no messages, then landed short of the end and stepped down | The virtualizer started at the oldest message and learned of the scroll a frame later. | A native `initialOffset` near the end. While a chat opens, `ResizeObserver` pins it after layout and before paint. |
| Short chats jumped by the composer's height | `use-stick-to-bottom` follows growth one frame late. | The same pin. The 15-frame settling loop is gone. |
| The jump-to-bottom button blinked | Pinning first released the bottom lock, and the button read a shared atom one frame late. | The lock is never released, and the button reads its own transcript. |
| A saved draft appeared after an empty box | The draft was set in an effect. | The composer is created with it. |
| Personal chat and Team Space crossed through "no chat open" | Effects moved the screen after paint. | The same code in layout effects. |
| Photos, files and links blinked through placeholders | Each visit started from nothing. | The last pages shown are kept in memory for the signed-in account and read again. A first read shows its placeholder only after 300 ms. |
| The roster selection faded behind the chat | A row colour transition. | Only the pointer's hover fades. |

## What must stay true

- The held frame is never a way around an ending. A cleared chat, sign-out, revocation, another account or scope, another port generation and a lost port still empty the window at once. A display that never arrives fails closed after two seconds (`MATRIX_DISPLAY_HANDOFF_WAIT_MS`).
- The conversation is still keyed by room, so drafts, reply and edit targets, open threads and dialogs belong to one chat. The fix makes the first frame of the new chat complete instead of sharing state between chats.
- The opening pin stops at the reader's first wheel, touch, pointer or key in the transcript. After that only `use-stick-to-bottom` follows. Search reveals, edit holds and history paging never pin.
- Only the 48 most recently updated section previews survive a visit. Each holds at most six pictures or three files or links. “See all” pages and cursors stay with the visit. A failed opening read withdraws its preview and offers retry.

## Review fixes

The control state can deselect a room without clearing the account. The SDK can also report a departure before control catches up. The handoff now tracks the room actually drawn and checks the live selection, identity and joined roster before holding. A broken delta for a new decision clears the display and requests a full snapshot. Older revisions cannot restore it. Port replacement, page hide, revocation and disposal retire the outstanding timer. Normal matching offline snapshots still use the SDK’s existing same-device offline policy.

Account and membership changes purge previews, thumbnails and pending thumbnail lookups before the snapshot reaches React. Queued reads check ownership before starting. The room and thread jump buttons each scroll their own transcript. Direct timelines keep their measured opening offset.

Focused tests exercised both channel orders, a lost delta, a stalled channel, rapid switches, simultaneous room and thread views, revocation during queued reads, and eviction over 200 room visits.

## Known limits

- The first Team Space opening after launch still shows its loading state while the company directory loads.
- The first visit to a chat fills the shared photos, files and links when their read answers.

## Verification

The production renderer ran in headless Chromium with the real control-state, display-decision and snapshot codecs over a simulated two-channel transport (8 ms and 40 ms). A probe read the layout at the end of each `ResizeObserver` round, and a screencast captured the painted frames. Fixtures were synthetic: chats of 200, 150, 25 and 2 messages, an assistant, a group and Team Space channels.

| 24 switches, 90 ms apart | Before | After |
| --- | --- | --- |
| Frames with an empty window or no messages | 38 | 0 |
| Frames short of the newest message | 34 | 0 |
| Painted frames | 135 | 28 |

This does not measure native window compositing, or a real account's network and decryption latency. Regression tests cover both arrival orders and every ending of the hand-off, the first virtualized commit, late growth, the reader's hold, the panel and drafts across A, B, A, and the kept panel pages.
