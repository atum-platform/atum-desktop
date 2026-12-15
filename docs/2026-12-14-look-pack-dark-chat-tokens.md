# Dark-mode chat tokens on a look pack

`atum.look-pack/1` gains an optional sibling of `chat.tokens`:
`chat.tokens_dark`, with the same shape (`colors`, `radii`, `fonts`,
`composer`). Older packs without it are unchanged.

## Decoding

`decodeLookPack` (`apps/desktop/shared/look-pack.ts`) reads `chat.tokens_dark`
with the same strict check as `chat.tokens`. A valid set becomes
`chat.tokens_dark`. An absent, `null` or malformed set leaves the property off
and keeps `chat.background` and `chat.tokens` as decoded. A legacy pack decodes
to the same object as before, with keys `background` and `tokens` only.

## Resolution

`appearanceChatTokens(pack, appearance)` in
`apps/desktop/src/matrix/look/resolve-look.ts` is the only place that reads a
pack's chat tokens:

- light: `chat.tokens`. It never reads `tokens_dark`.
- dark: `chat.tokens_dark`, or `chat.tokens` when there is none.

`resolveConversationLook` passes its result into everything that uses tokens:
bubble fills, ink and border, bubble radii, rich-text link, quote and code
colours, the typing-dot floor, composer chips (fill, ink and radius), and
`ResolvedConversationLook.tokens`, which the composer reads. A background picked
from another pack still carries no identity tokens in either appearance.

## Verification

- Vitest, `src/matrix/look` and `shared/look-pack*`: 7 files, 57 tests passed.
  The new cases cover decoding valid, malformed, `null` and legacy
  `tokens_dark`. They also cover light mode staying on `tokens`, dark mode
  using `tokens_dark` for every consumer, and dark mode falling back to
  `tokens`.
- `npm run typecheck`, covering the boundary check and the renderer,
  consumer-browser and electron tsconfigs, passed.
- ESLint on the touched files: 0 errors and no new warnings.
