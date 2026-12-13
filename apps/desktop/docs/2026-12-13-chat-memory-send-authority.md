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
