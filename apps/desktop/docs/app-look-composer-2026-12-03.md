# An app chat on its ground follows the phone (2026-12-03)

Owner, 12-03: "I think the light composer for moon on iphone looks better than the dark theme composer on
desktop." An app chat that has a declared look now draws its composer and day pills the way the iPhone does.
Everything comes from the declared look fields. No app is named in code.

## The phone's rule (atum-mobile-client, origin/main `c38ef94f`)

- **Ground:** the declared base and layers fill the chat edge to edge (`ios/App/Chat/Views/ChatLookViews.swift`
  `ChatLookBackdrop`, `LookGroundView`).
- **Column tone:** the chat column takes the Kit scheme of the ground's tone
  (`ChatLookViews.swift` `ChatLookScope`). This matches desktop `app.tsx` (`ak-dark`/`ak-light` on `[data-atum-chat]`).
- **Bubbles:** the pack's own fills, ink, border and corners; with no identity bubbles, the Kit own-bubble and
  sunk colours in the ground's tone (`ChatBubbleLook`). Desktop already did the same (`look.css`, `identityStyle`).
- **Composer:** system glass over the ground (`ios/App/Chat/Views/Composer.swift` `composerSurface` →
  `.modifier(LiveGlass…)`, `ios/App/LiveDesign.swift` `LiveGlass`: `.glassEffect(.regular)`). On a dark ground that
  glass is a light veil the art shows through, so it reads as a blue tint of the ground. With Reduce Transparency or
  Increase Contrast it becomes the opaque `glassOpaque`.
- **Day pills:** Atum's own `ground` colour in the column's scheme, a Kit `line` border and hairline, and soft
  semibold caption words (`ios/App/Chat/Views/DayDividerRow.swift`). On Moon's navy this gives the dark pills.
- **App side panel:** the panel takes the ground's tone, and an open page's host takes the declared page base in its
  own tone (`AppPanelLookScope`, `AppPanelPageHost`). Desktop `panel.tsx` already does this, so the panel is unchanged.

## What changed on desktop

- `src/matrix/look/resolve-look.ts`: `chatGlassStyle(tone)` adds `--look-glass` and `--look-glass-edge` to a
  conversation look that has a ground. On a dark ground the glass is `rgba(255,255,255,.12)` with a light edge. On a
  light ground it is the Kit's light glass.
- `src/matrix/look/look.css`:
  - the composer surface on a ground paints `--look-glass` with the Kit blur, rim and shadow, replacing the Kit's
    grey dark glass (`rgba(42,43,49,.64)`);
  - its words keep the column's Kit tone, so the input and placeholder are light on a dark ground;
  - day pills use `--ak-ground`, `--ak-line` and `--ak-ink-2` in the column's tone, replacing the pack's ground,
    which showed a navy pill with a bright rim;
  - with reduced transparency the composer drops its blur and keeps the opaque `--ak-raised` plate, as before.
- `panel.tsx` and `panel-look.ts` are unchanged. The coordinator's brief named `panel.tsx:240` as the cause. In fact
  the composer sits in the chat column (`app.tsx`) and was styled by `look.css`. The side panel holds no composer, and
  its tone rule already matches the phone.

## Evidence

Playground `chat-moon-app`, 1280×860, measured with `scripts/app-look-composer-shots.mjs`:

| | before | after |
|---|---|---|
| composer plate (both modes) | `rgba(42,43,49,.64)` grey | `rgba(255,255,255,.12)` over navy |
| day pill | `#0E1D60`, rim `rgba(255,255,255,.65)` | `#17181C`, rim `rgba(255,255,255,.08)`, ink `#C9CCD2` |
| bubbles | pack fills `#FFFFFF` / `#F7F6F2`, ink `#151515` | unchanged |

Screenshots: `docs/app-look-composer-1203/{before,after}-{light,dark}.png` (repo root). The playground serves no
`atum-look://` art in a plain browser, so the wave layer is not in the shots; the installed app draws it.

Tests: `src/matrix/look/resolve-look.test.tsx` covers the glass token on dark and light grounds, and its absence
without a ground.
