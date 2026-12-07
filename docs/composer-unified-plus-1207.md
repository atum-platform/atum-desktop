# One "+" in every chat composer (REQ-COMPOSER-UNIFIED-PLUS-01)

Date: 2026-12-07 (ICT). Base: `origin/main` `5cb18300` (post L1 + L2a). Branch `t3/composer-unified-plus`.

## Owner request (2026-12-07 20:11 ICT)

Skinexa's chat had no `+` and desktop chats used a paperclip. The owner wants a standard
"more functions" `+` in every chat composer, with each chat type, and each app, declaring
its own entries inside the menu.

## Before

`MatrixComposer` (`apps/desktop/src/matrix/app.tsx`) chose one of four leading controls:

1. App DM with declared composer actions → a separate `+` ("App actions") holding the
   app's screens and, only without a recipient, an Attach entry.
2. Otherwise, when any built-in entry applied → `ComposerPlusMenu`, drawn with a
   **paperclip** ("Add").
3. Otherwise → a permanently disabled paperclip whose tooltip gave the Team Space reason.
   An official Bot API app with no declared actions, such as Skinexa, fell here because
   its implicit recipient turns attach off. That is the reported "no plus" case.
4. A thread outside Company Files → nothing at all.

## After

- One component, `ComposerPlusMenu` (`apps/desktop/src/matrix/composer-plus.tsx`), is
  drawn in **every** composer: assistant/cloud agents, people's DMs, groups, Team Space
  channels and conversations, threads, and app/bot chats. It uses the `Plus` icon with
  the accessible name `composerAdd` ("More actions", in all five locales).
- Composable menu model, in this order:
  1. **App-declared screens** (`appActions: ComposerPlusAppAction[]`). The renderer gets
     labels, icons and route ids from `useAppBotComposerActions`, and main still
     launches them by `{app, route_id}`. Not shown in cloud assistant rooms, as before.
  2. **Attach**: Photos and videos, Files. Polls and places are added where the chat
     takes them (unchanged `richAvailable`).
  3. **The assistant's entries**: routines and skills (unchanged availability).
  4. A footer line: the drop/paste hint, or, when the chat takes no files, the reason.
- **Closed attachments stay visible.** When `attachEligible` is false, the menu shows a
  greyed **Files** item, with `aria-describedby` pointing at the reason line, and the
  trigger carries `data-attach-closed`. The reasons, in priority order:
  - Team Space closed (existing strings): conversation/private CoS, private channel, or
    channel.
  - App recipient: `attachTextOnly(name)`, e.g. "Skinexa can only read text messages
    for now." (`attachTextOnlyApps` when no name resolves.)
  - Thread outside Company Files: `attachThreadClosed`.
- `attachEligible` moved up next to `plusAvailability` and is now the single gate for
  the menu's attach entries, both hidden `<input type="file">` pickers (`disabled ||
  !attachEligible`), drop/paste (`canAttach`) and `sendMessage`. Its formula is unchanged.

## Skinexa / app-bot behaviour

Official app bots are text-only by contract: `appBotGroupMessageError` returns
`unsupported_content` for any attachment, and a Bot API room's message is an ordinary
Matrix message that the app's host reads as text. This change therefore **does not**
open uploads to app chats. Skinexa now gets the `+`, which holds the app's declared
screens (when its menu declares any) plus a greyed Files entry with the text-only reason.
The `+` itself is never greyed by the implicit bot recipient, only by the box's own
`disabled` state (archived channel, unknown channel, not joined, and so on).

## Not changed

- The L2a `transactionId` send/timeout/retry path, `sendMessage` gating, and the hidden
  input labels that drop/paste and tests rely on (`Attach file (up to 20 MB)`,
  `Photos and videos`).
- The pet chat box has no attach control, so it was not touched. `scripts/matrix-pet-composition.mjs` passes.
- Drive task files are still chosen from Drive and shown as chips above the box. No
  separate composer button existed for them, so there was nothing to fold in.
- The Team Space "Aa" formatting toggle, voice dictation, the model picker and the
  schedule-send button keep their own places (they are not "add to message" functions).

## Verification

- `npm run typecheck`: pass.
- `npx eslint` on the changed files: 0 errors, and 0 warnings on changed lines.
- `git diff --check`: clean. `public_guard.py --base 5cb18300 --head HEAD`: 0 new.
- Vitest: `app.test.tsx`, `composer-plus.test.tsx`, `conversation-controls.test.tsx`,
  `drive.test.tsx`, `src/matrix/pet/**`: 16 files, 753 tests passed. New coverage
  includes the `+` (not a paperclip) in an assistant chat, a person's DM, a group, a
  Team Space channel (closed reason), a Skinexa-style Bot API chat (text-only reason,
  pickers off) and a Team Space thread. Also new: the app-declared screens leading the
  menu, the greyed-trigger state, and Escape closing the menu.

## Follow-ups (not in scope)

- If the Bot API gains inbound file/photo updates, enable attach for those apps by adding
  a declared capability to the app descriptor rather than relaxing `attachEligible`.
- A "From Drive" entry in assistant chats could open Drive's picker from the `+`.
