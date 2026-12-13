# Per-chat memory checks in Desktop

The renderer store and Electron bridge implement `atum.chat-memory/1`.
Composer integration must bind the account on sign-in, reset it on sign-out,
and keep each held message with its original account, room and intended
generation. For a message queued during pause, use the generation returned
by that pause request. A later pause requires the owner's confirmation.

Each protected send needs its own uncached room read. A newer observation
or an intervening toggle can invalidate a delayed result. The composer
hook also invalidates checks when the room changes or the composer unmounts.
Keep the message on hold until the check releases it for the same account
and room. A retry needs a new check.

Failed checks remove the badge even if the server supplied no replacement
room. Dismissing an error cannot restore the badge. An uncertain toggle
keeps its request ID and expected generation for explicit retry. The
account client only retries reads after refreshing an expired grant.

Run `npx vitest run chat-memory electron/matrix/ui-preload.test.ts` from
`apps/desktop` to exercise delayed replies, account and room changes,
overlapping checks, error envelopes and strict mutation inputs.

## Desktop UI (C1b)

`src/matrix/chat-memory-ui.tsx` is a thin view over the store; all words come
from `chat-memory-copy.ts`.

- **Account binding.** `MatrixApp` calls `useChatMemoryAccount(identity)`.
  Signing out or switching accounts resets the cache.
- **Header control.** `ConversationHeaderActions` shows
  `ChatMemoryHeaderControl` only in the owner's personal assistant rooms
  (`room.assistant && isAssistantRoom`). It reads the room when the chat
  opens, and every 3 s while the server is applying, resuming or removing the
  knowledge-base copy. Without a bridge, or before the server has ever
  described the room (for example a 404 on an older Shell), it renders
  nothing. The "Memory paused" pill needs `showProtectedBadge`. Applying,
  resuming, unenforced capability and unknown each get their own pill. The
  one dialog holds the status, the knowledge-base line, the turn-on and
  turn-off disclosures and "How this works".
- **Threads.** A thread's composer shows the parent room's pill through
  `ChatMemoryThreadStatus`, because threads share the room id.
- **Composer.** `useChatMemorySendGuard(room.id)` runs before every text
  send, edit and voice note. It holds the box while this device's toggle is
  in flight, while turning on still waits for confirmation, and while a send
  is being checked. Resuming does not hold the box, because protection ended
  when turning off began. A protected send goes out only after the store's
  fresh GET matches. If the GET does not match, the words go back in the box
  and `ChatMemorySendGuardBanner` explains why. It then offers only explicit
  choices: retry the check, send with memory paused at the newly observed
  generation, pause again, send with memory on, or cancel. A choice applies
  to one resubmission and is then forgotten. A room or account change clears
  the banner, and a check that finishes after such a change is dropped.

## Send attempts and retries

Each staged attachment, caption, edit and follow-up question is a separate
message. The composer checks after file preparation or Drive readiness and
before dispatch. A protected batch keeps its intended generation. One
explicit unprotected choice covers only the next event. If an attachment
was sent before the next check failed, it leaves the box and the unsent
remainder stays. A pending toggle stops submission without scheduling an
automatic send. Retrying an uncertain pause with no known generation
refreshes status only.

The held banner consumes its choice synchronously and passes it to that
invocation. A second Enter cannot use a changed display state to bypass
the banner. Changing the draft, target, staged files, recording or account
invalidates stale actions. A discarded recording and a cancelled edit
cannot be released by a late check. Header disclosures are scoped to the
account and room.

SDK pending events and interrupted turns retain their own retry identity.
A transcript retry cannot substitute the current draft or attach staged
files. The first-run greeting also checks the room at dispatch if protection
is displayed.

Verify from `apps/desktop` with `npx vitest run chat-memory
src/components/overlay-inventory.test.ts src/matrix/app.test.tsx
src/matrix/voice-note/`. The focused app cases use `-t "per-chat memory pause"`
and cover delayed reads, file and caption boundaries, thread status,
cancellation, retries and duplicate submission.
