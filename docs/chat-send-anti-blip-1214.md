# Desktop chat send without blips, 2026-12-14

Sending a message in any Matrix room (people, agents, Bot API apps) changed
the screen more than once. All three fixes are generic, with nothing per app.

## 1. One row from Send to the server

An outgoing message changes ID twice: the optimistic echo (`echo-…`), then
matrix-js-sdk's pending event (`~…`), then the synced event (`$…`). All three
share one transaction ID. `ThreadMessageList` keyed each turn group by its
first message ID, so React unmounted and remounted the whole turn twice per
send.

- `matrixMessageRenderKey` (`src/matrix/outgoing-echo.ts`) gives your own
  message a render identity. It uses the composer transaction (`atum-m-…`),
  then the local turn, then any other own transaction. Other people's
  messages, and messages with none of these, keep their event ID.
- Both transcript projections (the main room and the thread panel) carry it
  as `metadata.custom.renderKey`. `message.id` stays the Matrix event ID for
  every command, receipt, reply, search reveal and `data-*` attribute.
- `ThreadMessageList` carries the key through its signature.
  `MessageGroup.id` is still the message ID (reveal budget, anchors, history
  paging). React uses the new `MessageGroup.key`. A duplicate render key (a
  retried transaction, or a raw ID that spells one) falls back to the
  message's own ID, so keys stay unique.
- Messages inside a turn stay keyed by thread index. `MessageByIndex` must
  not be reused across an index change: assistant-ui's index-keyed resources
  then throw (`useClientLookup` out of bounds, a double unmount). An echo,
  its pending event and its synced event keep the same index on an ordinary
  send.

## 2. A reserved Seen line

The Seen line was missing until a read receipt arrived, then appeared and
pushed the transcript up. Your newest message in bubble layout now reserves
the line from Send. It is an empty `h-4` slot, hidden from screen readers
(`data-matrix-seen-slot`), and the reader avatars render inside it.

- Older messages stay compact.
- Team Space's flat layout is unchanged.
- `data-matrix-seen` appears only once there is a reader.
- The slot is matched by render identity (`latestOwnKey`), not by event ID.
  The runtime's message store commits one render after the context, so an ID
  match dropped the slot for one frame on every ID change.

## 3. Chip strip stays through a send

Every send flipped the composer's `disabled` state (through `closedForRoom`)
and `sending`, which unmounted the chip strip and changed
`--atum-dock-height`. The strip now uses `disabledWhen(false)`: closed for
any reason except a send in flight. A chip tap during an in-flight send does
nothing, so it cannot race the send. The visible case is a send with an empty
box, such as a bot's inline reply button or Try again. An Enter send already
hid the strip through the not-yet-cleared draft.

## Verification

- `list.anti-blip.test.tsx` uses a real DOM. It checks for the same DOM node
  through echo → `~` → `$`, and that keys are never duplicated. It fails when
  the old `group.id` key is restored.
- `app.test.tsx` sends from the real composer: echo → pending → synced →
  read receipt. It checks the same row and the same Seen slot node, and that
  older messages stay compact.
- The chip strip test drives a send from a bot inline reply. It checks the
  same strip node while the send is in flight and after it settles, and that
  a tap mid-send does nothing. It fails with the old gate.
- Also covered: unit tests for `buildGroups` render keys and
  `matrixMessageRenderKey`.

Installed-app acceptance is still a release check.
