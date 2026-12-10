# App look: composer chips, typing bubble, direct bot-row open (2026-12-10)

Owner report 2026-12-10 on Desktop 0.20.72, in a chat with an integrated app on its navy look.
Branch `fix/app-look-chips-typing-direct-open`. Standing rule: Atum stays plug-and-play; nothing
in the client names an app or slug. Every change below is driven only by the look the app declares
(`atum.look-pack/1`) and by catalog data.

## 1. Composer chips follow the look (`REQ-MOON-LOOK-CHIPS-01`)

**Before.** `app-bots/chat-chips.css` drew `.atum-chat-chip` with Kit shell tokens
(`--ak-surface`, `--ak-line-2`, `--ak-ink-2`), so on a navy look it was a dark pill on navy while
the composer right below followed the look.

**Mechanism reused.** The look already reaches the chat as CSS custom properties set from the
declared pack by `src/matrix/look/resolve-look.ts` `resolveConversationLook` (inline `style` on the
`[data-atum-chat][data-atum-look='pack']` section in `app.tsx`). The chips now get their colours
the same way: `chatChipLook` resolves the tone mapping once and `resolveConversationLook` emits
`--look-chip-radius` and `--look-chip-{neutral,subtle,accent}-{fill,ink,line}`. `chat-chips.css`
reads them under `.atum-shell [data-atum-look='pack'] .atum-chat-chip`. No second token pipeline,
no app selectors. The ground's derived inks fallback was factored into `groundInks` so the chips
and `groundStyle` share one source.

**Tone mapping as implemented** (agreed with platform and iOS; platform
`packages/protocol/src/look-pack.ts:131-203`, iOS `LookPresentation.swift` `62c8b3fb`):

| Tone | Fill | Text and icon | Border |
| --- | --- | --- | --- |
| `neutral` | `chat.tokens.composer.fill` | `composer.ink` | `derived.line` when `contrast(composer.fill, ground.base) < 3` (strict), otherwise none |
| `subtle` | none | `derived.ink_soft` | `derived.line` |
| `accent` | `accent` for the active appearance (`dark ?? light` in dark) | `#000000` or `#FFFFFF`, whichever has the higher contrast against the accent; a tie goes to black | none |
| `accent`, look has no `accent` | the `neutral` row | | |
| any tone, `chat.tokens` or `composer` null | none | `derived.ink` (`subtle`: `derived.ink_soft`) | `derived.line` |

- Radius: `radii.composer` (Kit radius mapping shared with bubbles; `pill` is `--ak-r-full`),
  applied to every tone when `chat.tokens.composer` is present; otherwise the Kit pill.
- Dismiss ×: the tone's text colour (`color: inherit`); hover is a 14% tint of that colour.
- Hover on a chip: a 10% mix of the tone's ink into its fill.
- `derived.*` is the active appearance's derived ground of the pack that draws the ground; when a
  pack has no derived block the tone defaults already used by `groundStyle` apply.
- Contrast: `src/matrix/look/contrast.ts`. WCAG 2.x relative luminance
  `0.2126 R + 0.7152 G + 0.0722 B` on sRGB linearised with threshold **0.04045**, ratio
  `(L_high + 0.05) / (L_low + 0.05)`. `#RRGGBBAA` is measured as its opaque RGB (alpha ignored).
  The ground is `ground.base` of the active appearance, never the art layers. Reference:
  `#D8612F` gives black 5.67:1, white 3.70:1, so black.
- Not reused: `src/themes/color.ts` `contrastRatio`. It linearises at 0.03928 and rejects 8-digit
  hex, so it would disagree with iOS on the boundary cases (no 8-bit channel actually falls between
  the two thresholds, but the helper is kept identical to the agreed formula).
- A colour pair that cannot be measured (not hex) keeps the hairline, the visible failure mode.
- Scope: the chip look applies only when a ground is drawn (`data-atum-look='pack'`), like the
  composer glass. With no look, or a person who chose no background, the Kit chips are unchanged.

All fields in the mapping are already exposed to the Desktop renderer (`shared/look-pack.ts`
`LookPackChatTokens.composer`, `radii.composer`, `LookPackDerivedGround.ink_soft/line`,
`LookPackPublished.accent`, `LookPackGround.base`). Nothing was substituted.

**Verified.** `src/matrix/look/chat-chip-look.test.ts`: each tone on a dark and a light look,
null-token and null-composer fallback, no-accent fallback, the hairline either side of 3:1 against
the ground base, exactly 3.0 giving none, the 0.04045 branch, a tie going to black, `#RRGGBBAA`
measured opaque, per-appearance ground base and accent, no chip properties without a look, and the
CSS reading only the look properties.

## 2. Typing bubble visible on a look (`REQ-MOON-LOOK-TYPING-01`)

**Cause.** `styles.css` `.atum-typing-bubble` paints `--atum-user-bubble` (the *owner's* bubble)
with `--atum-ink-muted` dots. On a look, `resolve-look.ts` sets those to the pack's owner bubble
(`#F7F6F2` on the navy look) and the ground's derived ink (`#FFFFFFE6`), so the dots were white
on a near-white bubble (about 1.1:1 at their faintest).

**Fix, same mechanism.** `look/look.css` now gives the typing bubble the incoming bubble's look
material exactly as `.matrix-chat-bubble` already gets it: background
`var(--look-app-bubble, var(--ak-sunk))`, ink `var(--look-bubble-ink, var(--ak-ink))`, and the
pack's `--look-bubble-border` hairline when chat tokens are declared (also added to the
forced-colors bubble rule). A borrowed ground without tokens gets the Kit's tone-matched sunk
material and ink, as message bubbles do. On a look the dots pulse between 0.6 and 1 of that ink
(`atum-look-typing-dot`) instead of 0.34 to 0.95, keeping them at least 3:1 against the bubble at
their faintest for a text-grade ink/bubble pair. Bubble against ground relies on the declared
`app_bubble` plus its `border`, the same as message bubbles. No look: `styles.css` is untouched.

**Verified.** `src/matrix/look/typing-look.test.ts`: the look rules read the look properties,
dots at the CSS floor are at least 3:1 on the published navy look's white bubble and on a dark
bubble with light ink, the old pairing is shown under 1.5:1, and the no-look bubble rule is unchanged
with every look rule scoped under a look attribute.

**Lingering indicator (not changed here).** `src/matrix/sdk.ts` `appBotTyping` calls
`client.sendTyping(roomId, typing, 30_000)`, but only when the SDK runs in `mode: 'app-bot'`
(the bot-side host); nothing in this repository dispatches `appBotTyping` (its only references are
the command type in `shared/matrix.ts` and the SDK case). So the person's Desktop does not send the
app bot's 30 s typing, and does not send a stop for it either: the bot's typing (and any stop) comes
from the platform's bot host. The person's own typing is separate: `MatrixTypingSignal` in
`app.tsx` sends `typing: true` (renewed every 20 s) and an explicit `typing: false` when the box
empties, after a 6 s pause, or on leaving the chat (`sendMatrixTyping`, `message-commands.ts`).

## 3. App bot row opens its existing chat directly (`REQ-APP-BOT-ROW-DIRECT-OPEN-01`)

**Before.** Every click on an app bot's roster row went `onOpenApp` -> `useOpenApp` ->
`openAppBotChat` -> main `appChat` -> `startAppChat` -> SDK `openAppBotDm`, with the row showing
"Opening chat…" for the round trip, even when the DM was already in the snapshot.

**Now.** `roster-conversations.tsx` `appBotDirectRoom` decides, from the snapshot alone, whether
the row's room is exactly the one the bot's open would reuse (`chooseAppBotDm`'s `reused` answer in
`app-bot-dm.ts`). If so, the row calls the same `selectRoom` every chat row uses (Matrix `select`):
no pending state, no main round trip. Conditions, all required:

- the app is openable (`!appDisabled`: catalog ready, app available, bot `active` with a device);
- the bot's consent is `accepted`;
- the row's room is the account pointer's room (`appBot.current`) for this app and bot, not
  deleted (`hidden`), joined, plain (`encrypted === false`, encryption not pending);
- its members (join or invite) are the person and the bot only, with the bot present
  (`appBotDmUsable`, read from the snapshot's `participants`);
- no other plain joined or invited room with this bot exists (otherwise which room is the chat is
  the open's decision).

Anything else keeps `openAppBotChat`: no room yet (first open), deleted chat, encrypted legacy
chat, unknown encryption, consent required, bot left, extra members, an invitation, or a rival
chat. While the bot cannot be opened, the existing read-only select of its chat is unchanged.

**What `openAppBotChat` does, and the direct path.**

| Side effect of the open | Needed for an existing reused room? |
| --- | --- |
| Main readiness gate and one open per app (`openingAppChats`) | No: the select is the ordinary chat-row command, gated by the SDK's own `select` checks. |
| Bot open refusal (paused, starting, no device) | Kept: the direct path requires `!appDisabled`, which checks the same state. |
| Platform `bot/start` (legacy transport) naming the canonical room | Not called. The account pointer (`io.atum.app_bot.dm.*`, synced account data) already names the room. Risk below. |
| `chooseAppBotDm` choosing the room | Mirrored by the conditions above for the `reused` case. |
| Join an invitation from the bot | Not applicable: invitations go through the open. |
| Create a room, move out of an encrypted one, leave a raced empty room | Not applicable: only when no usable plain room exists. |
| Pointer repair and `m.direct` (`rememberDirect`) | Not needed: only written when the pointer does not already name the room, and the direct path requires that it does. |
| Unhide a deleted chat (`showAppBotDm`) | Not applicable: deleted chats go through the open. |
| Wait for the room to sync, then select it and write the selection | The room is already in the snapshot; `select` sets the same selection and clears the destination. |
| `main.log` `app bot open … outcome=reused` line | Replaced by main's existing `app bot chat selected` line for a bot room select. |
| Renderer "Opening chat…" and the failure band with Retry | Dropped: the point of the change. A failed select reports through the roster's ordinary `fail`. |

Per-screen selection (PR #330, `screen-selection.ts`) reads the selected room from snapshots, so a
`select` from the bot row is remembered the same way as from any chat row. Deep links, the start
menu, Discover, notices and `use-open-app.ts` are unchanged and still open through main.

**Verified.** `src/matrix/roster-conversations.test.tsx`: an existing plain chat is selected with
no `onOpenApp` call and no busy or "Opening chat…" state; no room still calls `onOpenApp`; deleted,
encrypted, encryption pending, consent required, bot left, an extra member, an invitation and a
rival chat all still call `onOpenApp`; plus unit cases for `appBotDirectRoom`. The direct-select
tests fail against the previous row code.

## Known gaps and risks

- Chips: the look mapping applies only while a ground is drawn. A person who set their background
  to none keeps the Kit chips even when the app declares chat tokens.
- Chips: the radius applies to every tone only when `chat.tokens.composer` is present; with null
  composer tokens the Kit pill stays, as the agreed mapping lists no radius for that row.
- Typing: the 0.6 dot floor guarantees 3:1 only for an ink/bubble pair that is itself text-grade
  (about 4.5:1); a pack with a weaker declared pair would be dimmer.
- Direct open, legacy transport: skipping `bot/start` means a platform-canonical room that differs
  from the synced pointer is not reconciled on a row click; the next open through main (any other
  entry point, or recovery) still reconciles it. Signed `bot_api` apps never used `bot/start`.
- Not verified in the running app on this machine; the checks are unit and component tests.

## Round 2 (review of PR #334)

- **P1, direct open could select the wrong DM.** `appBot.current` is the roster's choice, which can
  be a recovered room; it did not prove the synced pointer names it. Reproduced: an empty joined DM
  plus the pointer-named history room Moon invited the person back to, with no `m.direct` entry
  (`appBotDmInvites` only finds invitations through `m.direct`, so the roster chose the empty room
  while the SDK open joins the pointed one). Fix: the roster projection (`app-bot-dm.ts`
  `appBotDmRooms`) now also marks `appBot.pointer` when `appBotDmPointer` (the same pointer the SDK
  open reads) names the room (`shared/matrix.ts` `MatrixRoomAppBot.pointer`). `appBotDirectRoom`
  requires `current && pointer` on a joined room, which is exactly `chooseAppBotDm`'s `reused`
  answer (no pointer or `m.direct` write in that case), and falls through to the open when there is
  any invitation with the bot, whatever its encryption. Tests: `sdk-app-bot-dm.test.ts` reproduces
  the case end to end (row: no direct room; open: joins the history room) and the positive case
  (pointer names the plain joined chat: direct, and the open reuses it with `pointer: 'kept'`);
  `roster-conversations.test.tsx` adds the unpointed, pointed-history-invite and pending-invite
  cases. The new tests fail against the round 1 row code.
- **P2, typing dots on a weak ink.** `resolve-look.ts` `typingDotFloor` computes once per look
  whether the declared `bubble_foreground` at 0.6 over `app_bubble` stays at least 3:1
  (`lookPaintedOver` + `lookContrast`), and emits `--look-typing-dot-floor` (0.6, or 1 when it
  would not). `look.css` uses it as the dot's resting opacity and in the keyframes; the scale and
  translate motion stays. `#767676` on `#FFFFFF` (4.54:1 solid, 2.24:1 at 0.6) now stays at full ink.
  This closes the round 1 gap about weaker ink/bubble pairs.
- **P2, one contrast helper.** `app-bots/panel-look.ts` `hexTone` now uses `look/contrast.ts`
  `inkOnFill` (light when black wins, ties to black). Same formula, threshold and tie rule as
  before, so no visible change for the decoded `#RRGGBB` page bases it receives; the only
  difference is for an undecodable value (never passed: the decoder validates hex), which would now
  read as light instead of dark. Chip results are unchanged.

## Round 2 review follow-up (coordinator, 2026-12-10)

Review found a variant of the wrong-chat case: the pointer names the empty joined chat while the bot has invited the person back to another room that shows the bot only as its inviter (no member list, no `m.direct` entry). The direct-open guard now also counts an invitation whose `inviterId` is the bot as a rival, so the click goes through the full open. Regression case added in `roster-conversations.test.tsx`; it fails without the guard change.
