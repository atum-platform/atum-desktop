# Phone export, wave 4k: where the agent works (#182)

Desktop #182 (`c013e691`, train 11-29) draws a small icon beside an assistant's name. It shows the
cloud, or the Mac the assistant's turns relay through. It appears in the roster row, in the chat's
title bar and on the assistant card. This wave gives the phone that icon's words, and records the
states, glyphs, tokens and placement rules a phone UI lane needs to port it as rendered.

Branch `feat/mobile-export-agent-place`, from desktop main `c013e691`, which already carries waves
4i + 4j + the dark own bubble (#184). Producer inputs are on atum-app `chore/mobile-export-wave4k-keys`,
which starts from wave 4ij's `b7802ebc`. The record is in `wave4k/README.md` there.

Desktop sources: `apps/desktop/src/matrix/agent-place.ts` (the rule), `agent-place-copy.ts` (the words),
`agent-place-icon.tsx` (the glyph, tooltip and hidden label), `roster-conversations.tsx` (roster row),
`agent-home-control.tsx` `MatrixAgentTitlePlace` and `app.tsx` (title bar),
`assistant-card/assistant-card.tsx` (card). Fixtures: `src/matrix/playground/agent-place-fixtures.ts`.
Shots: `apps/desktop/scripts/agent-place-shots.mjs` (roster, headers and tooltip, light and dark) and
`agent-place-titlebar-shots.mjs`.

## States

`AgentPlace` has three outcomes. Unknown is not a state that gets drawn. It means nothing is drawn.

| State | When (agent-place.ts, first match wins) | Glyph | Label key |
|---|---|---|---|
| **Mac, on** | 1. The assistant's home is a Mac (`home.lives.kind == mac`) and its `placement.reachability` is neither `asleep` nor `offline`. 4. A cloud assistant on a Mac plan, where exactly one Mac serving the selected model is on. | the Mac's kind (below) | `COPY.mac(name)` |
| **Mac, off** | 1. As above, with `reachability` `asleep` or `offline`. 4. A cloud assistant on a Mac plan, where no serving Mac is on and exactly one Mac serves the model. | the Mac's kind, at 40% opacity | `COPY.macOff(name)` |
| **Cloud** | 3. A cloud assistant whose plan read has settled with no plan selection (an Atum or connected model). | cloud | `COPY.cloud` |
| *Unknown, nothing drawn* | 2. The assistant isn't on the cloud route (this Mac answers for it, or a retired local path). The plan read hasn't settled yet, or it failed. 4. Two or more serving Macs are on (the cloud picks one per turn and doesn't say which), or no Mac serves the model. | none | none |

"Serving" means the plan's machines (`plans.machines[selection.plan]`), filtered to those whose `models`
list is missing or includes `selection.model`. The selection is the one the pickers show: a pick still in
flight comes first, then the server's.

The rule never guesses. If the phone can't read an input, the place is unknown and it draws nothing. It
must not fall back to "cloud".

**Name.** The Mac's name is `home.lives.name` (rule 1) or the serving machine's `name` (rule 4). An empty
name reads `COPY.aMac` ("a Mac") in its place.

**Mac kind.** In rule 4 the kind is the machine's own `kind` from the plan read. In rule 1 it comes from the
name (`workRelayMachineKind`, `shared/matrix-work-relay.ts`): `MacBook` gives laptop, `Mac mini` or
`Macmini` gives mac-mini, `Mac Studio` or `Mac Pro` gives mac-studio, and anything else (or no name) gives
desktop. The match ignores case and needs whole words.

## Copy

All four keys are under `src.matrix.agent-place-copy.COPY.`. Desktop writes them in all five export
locales, and none falls back to English. The phone reads `Localizable.xcstrings` (development language vi).

| Key | Args | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|---|
| `cloud` | none | Working in the cloud | Đang làm việc trên đám mây | クラウドで作業中 | 正在云端工作 | 正在雲端工作 |
| `mac` | `%1$@` Mac name | Working on %1$@ | Đang làm việc trên %1$@ | %1$@ で作業中 | 正在 %1$@ 上工作 | 正在 %1$@ 上工作 |
| `macOff` | `%1$@` Mac name | Works on %1$@, which is off | Làm việc trên %1$@, máy đang tắt | %1$@ で作業（現在オフ） | 在 %1$@ 上工作（已关闭） | 在 %1$@ 上工作（已關閉） |
| `aMac` | none | a Mac | một máy Mac | Mac | 一台 Mac | 一台 Mac |

`copy-contract.json` gives `mac` and `macOff` one non-null string argument each, and the other two none.
Neither has exact-value selectors. The Mac name is the owner's own device name, shown as given and never
translated.

## Accessibility

One label serves both purposes. It is the tooltip and also what VoiceOver hears (`agentPlaceLabel`).
The glyph itself is hidden (`aria-hidden`).

- **Roster row.** The row's button is named by the assistant's name (`aria-label`). The place label is
  added to the end of its `aria-describedby` list, after status, working, preview and badge. VoiceOver
  reads "Mai, …, Working on Mac mini". On the phone, add the label as the last part of the row's
  `accessibilityValue` (or its combined label), and hide the glyph.
- **Title bar.** The name's button (it opens the assistant card) is described by the place label
  (`aria-describedby="matrix-header-agent-place"`). The icon isn't a separate control, so it isn't a
  separate VoiceOver stop. On the phone, add the label to the title's `accessibilityHint` or value, and
  hide the glyph.
- **Move-era exception (desktop only).** When the assistant's home is a Mac, or a move is under way,
  desktop makes the title-bar icon the trigger for the D1 home popover. That trigger is its own button,
  labelled with existing agent-home words (`agent-home-copy.words.livesOn` "Lives on: …", or `finding`),
  and the name's button is then no longer described by the place label. The phone has no D1 move
  popover (cloud-only S0), so the phone always draws the plain icon.
- **Unknown.** Nothing is drawn and nothing is read. No placeholder word is used.

## Glyphs and tokens

The desktop icon uses lucide's `CloudIcon`, plus `machine-icon.tsx` (the picker's machine icons, adapted
from T3 Code) for Macs. These are the phone equivalents:

| Place | Desktop drawing | Phone SF Symbol | Export source |
|---|---|---|---|
| cloud | lucide `Cloud` | `cloud` | `glyphs.json` `Cloud` (already public) |
| laptop | lucide `Laptop` | `laptopcomputer` | `glyphs.json` `Laptop` (**new in this wave**) |
| desktop (any other Mac) | lucide `Monitor` | `desktopcomputer` | `glyphs.json` `Monitor` (already public) |
| mac-mini | custom SVG (`MacMiniIcon`) | `macmini` | none. This isn't a desktop alias, so `glyphs.json` can't carry it. |
| mac-studio (also Mac Pro) | custom SVG (`MacStudioIcon`) | `macstudio` | none, as above |

`Laptop` had been unmapped since wave 4e (it ran as a throwaway entry). It now maps for real in the
producer's `glyph-map.json`, and it is the only glyph spliced into the public `glyphs.json`. The other
eleven unmapped aliases still get run-only entries, and none of them ship.

| Property | Desktop | Phone token |
|---|---|---|
| Size | 14 px (`size-3.5`) | 14 pt symbol. Use the same point size beside the name in both the roster and the title bar. |
| Stroke | 1.75 | SF default weight at that size. Don't pass a weight heavier than `.regular`. |
| Colour | `--atum-ink-muted` (light `#5F646D`, dark `#9DA2AB`) | `phone-design.json` `muted`, which is the same as `atum-kit-tokens.json` `ink-3` |
| Mac off | the identity at `opacity: 0.4`. The colour stays the same. | `.opacity(0.4)` on the glyph only |
| Unknown | not rendered, and its wrapper collapses (`empty:hidden`) | no view and no reserved space |

## Placement

- **Roster row** (`RosterLines` `adornment`). Order on the top line: the name, then the icon, then
  (trailing) the working atom. Desktop draws no time. The icon sits right after the name, with a 4 px
  gap (`gap-1`), centred on the line (`self-center`). It never shrinks, and the name is truncated first,
  so the icon always stays visible after an ellipsised name. Only assistant rows get the icon. People,
  rooms and bots don't. It works the same way for an assistant whose chat was never opened (the row
  starts its own plan read).
- **Title bar** (assistant's own chat only). Order: the name button (avatar and name, opens the card),
  then the icon, then the assistant's title (role, 13 px, `--atum-ink-faint`) if it has one. The icon
  sits outside the name's button, pulled in 10 px (`-ms-2.5`) to read as part of the name. It is shown
  only when the open room is an assistant's chat in the conversation shell. It is not shown in Work,
  Drive, an app destination, Notes-to-self or a bot room. When the place is unknown, it collapses and
  takes no space.
- **Assistant card.** After the name and the Main badge (if shown), inside the heading, at the same size
  and colour. When the name is being edited, it sits in the inline field's adornment after the badge.
- **One icon.** Each surface shows exactly one place icon. The title bar's older move-era icon in the
  actions area was removed in #182.

## Refresh

The icon reads the same plan entry the model pickers use (`agent-plans-store.ts`). A read happens once
per agent for each signed-in session and each change of Work's plan facts (`planStatusRevision`, view).
Changing account empties the store, so the new session reads again.

**#182's model-picker focus refresh needs no phone copy.** It re-reads the plan selection when the window
gains focus, so the chip catches a selection saved on another device (for example Raymond Sol vs Astra
across Macs). That is behaviour only, with no new words, states or glyphs. The phone equivalent is to
re-read on `scenePhase == .active`. The place icon follows whatever that read returns.

## Export

- Catalog 4225 → 4229 (+4 added, 0 refreshed, 0 removed). `copy-contract.json` gains 4 parameter entries.
- Inventory: one new row, `apps/desktop/src/matrix/agent-place-copy.ts` (`COPY`).
- Glyphs 246 → 247 (`Laptop` → `laptopcomputer`). Copy map unchanged.
- `atum-kit-tokens.json` unchanged (`71aaba38…`). `schemaVersion` 1, 44 members, and all hashes match.

### For the phone repin

- **Manifest SHA-256: `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37`** (main, after
  #184, is `9cad63984f16550400f3477ec99399f4f581b2b695f4d46f53d0216ffc275c3e`).
- `Localizable.xcstrings`: `3c42523aa6310063522a515438969179454be0e639c177e2854007b32bd3e4ef`
- `copy-contract.json`: `dd03dab5c410a8415c263f094e1ee47ab6405c0a94ffd0aefcee2ec9c64ef4ec`
- `copy-inventory.json`: `1ac981d471093a72f53f0a8726ce20226cf62019dbcce71e2154bc4920cf83d1`
- `glyphs.json`: `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702`
- Rekeys and removals: none. The phone gains 4 keys and one glyph alias. The revision to pin is this
  PR's merge commit on main.

## Producer run (reproduction)

1. Scratch root: `git archive HEAD apps/desktop packages/atum-kit` from this branch, plus atum-app
   `chore/mobile-export-wave4k-keys`'s `packages/mobile-design-exports` (without `dist`).
2. Run dependencies, at desktop's lockfile versions: typescript 6.0.3, esbuild 0.28.1,
   @phosphor-icons/core 2.1.1, zod 4.6.6, nanostores 1.3.0, @nanostores/react 1.1.0 and react 19.2.7
   (Node 22.23.1).
3. Producer input changes (committed on the producer branch):
   - `phone-export-keys.json`: +4 keys, `src.matrix.agent-place-copy.COPY.{cloud,mac,macOff,aMac}`.
   - `glyph-map.json`: `Laptop` → `laptopcomputer`.
   - `test/phone-export-keys.test.mjs`: a wave 4k test. It pins the four keys in all five locales against
     desktop's source, along with their argument kinds, the inventory row and the `Laptop` mapping. It
     fails if any other `agent-place-copy` key is exported.
   - `wave4k/spec.json` (4 added, no refresh, no removal) and `wave4k/README.md`.

   For this run only, the scratch copy's `glyph-map.json` gave the eleven aliases that are still
   unmapped (CalendarCheck, Camera, Checks, CircleArrowDown, Forward, LayoutGallery, LayoutGroups,
   Paperclip, PenNib, PuzzlePiece, UserPlus) throwaway `circle` entries.
4. `node scripts/export.mjs` 0, `node scripts/export.mjs --check` 0, `node --test test/*.test.mjs` 50/50.
5. `node wave4/splice4.mjs <root> <this dist> wave4k/spec.json` printed
   `{"added":4,"refreshed":0,"removed":0,"strings":4229}`. Its staleness guard passed, so every entry the
   public catalog shares with the producer is unchanged by #182. Then `node wave4i/splice-glyphs.mjs
   <root> <this dist> Laptop` printed `{"added":["Laptop -> laptopcomputer"],"aliases":247}`. A trial run
   of both into a copy came out byte-identical to this dist.

## Checks

The checks and their exit codes are recorded in `docs/ports/mobile-export-wave4-copy.md` ("Wave 4k").
