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
