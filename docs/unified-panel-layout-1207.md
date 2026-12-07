# One standard panel layout on every screen, Chats as the reference (2026-12-07)

Owner request `REQ-UNIFIED-PANEL-LAYOUT-01`, 2026-12-07 12:20 ICT (Minh), about the Work screen: there is "a little
desk background between the 2 supposedly separate panels between left and main", and the "right panel is directly
attached to main panel instead of the separate rounded card like Chats. I like how we do the panel layout and
design on Chats — let's make every screen consistent with that. We should have a standard panel layout and all
screens follow that generally (as far as it fits the functionality of course)."

This is Slice A, the desktop side. Track B (atum-work, branch `feat/unified-panel-layout` in
`atum-work-worktrees/unified-panel-layout`) aligns the three cards the Work view paints itself.

## The standard panel layout

Up to three separate cards on the frame, `--atum-panel-gap` (8 px) apart, each `--atum-r-panel` (14 px) round
with its own edge. The contract lives in `apps/desktop/src/styles.css`, section "Standard panel layout", and
`apps/desktop/src/app/atum/panel-layout.ts`.

| Role | How it is drawn | Shade and edge |
|---|---|---|
| Left | The roster card (`.atum-sidebar::before`). A screen whose left panel lives inside the main column takes the same card: Team space's sidebar (`[data-atum-team-roster]`) and Work's thread list (painted by the Work view). | `--atum-roster-bg` (`--atum-roster-tint` over vibrancy), `--atum-roster-rim` |
| Main | `[data-atum-main]::before` | `--atum-main-bg` (`--atum-main-tint`), `--atum-main-edge` |
| Right, split | Chats' side panel (info panels, workbench): the workspace column paints its own card (`[data-atum-workspace]::after`) and the chat's card stops half a gap short. | main shade and edge |
| Right, in a screen | A right panel inside a screen's main column spreads `ATUM_RIGHT_CARD` (`data-atum-right-card`). The stylesheet makes it a card `--atum-right-panel-w` wide (`clamp(16rem, 30vw, 26rem)`) with the gap before it, and pulls the main card's right edge in by `--atum-right-reserve-w` (card + gap) through `:has()`. | main shade and edge |

Two helpers keep content out of the gap when a right card is laid over content (absolute):

- `ATUM_RIGHT_CARD_RESERVE` / `ATUM_RIGHT_CARD_RESERVE_END`: the chat body, its composer dock and drop frame pad
  themselves beside an open thread or pins (they used a fixed `26rem`).
- `ATUM_RIGHT_HOST` (`data-atum-right-host`): a container that pads itself by the reserve while a right card is its
  direct child (Team space's workspace section, the board, the marketplace).

One right panel at a time, as in Chats: while the workspace split shows, a screen's neutral card steps aside (its
toggle state is kept, so closing the workspace brings it back). A thread, pins or a detail card stays.

## Screen-by-screen audit

| Screen / panel | Before | After |
|---|---|---|
| Chats (reference) | Roster card 52–312, main card from 320, side panel as a split card 8 px away | Unchanged |
| Assistant info panel, person info panel, workbench | Workspace split card (Chats' own) | Unchanged |
| Drive: folder info | Flat column joined to the main card (`border-inline-start`), 22rem | Separate right card, 8 px gap |
| Discover / Store: Your Store | Same joined column | Separate right card |
| Team space: channel overview | Same joined column | Separate right card |
| Team space: thread, pins | Absolute 26rem pane on the main card with a seam; chat padded 26rem | Separate right card; chat, dock and drop frame reserve card + gap |
| Team space: search, members, channel members, task (board), wallet, project brief | Absolute overlays on the main card with a seam and `shadow-nous`, 26–30rem; content ran underneath | Separate right card; the host gives up the card's width, so content stops at the main card |
| Team space: left card | 268 px card + 8 px margin, so the main card started at 328 (Chats: 320) | Default width 260 (`ATUM_ROSTER_WIDTH - ATUM_PANEL_GAP`); main card starts at 320 as in Chats. A width the person already set is kept. |
| Drive / Discover / Team space with the workspace split open | Neutral column squeezed beside the split | Neutral card steps aside while the split shows |
| Work host (`[data-atum-work-host]`) | 14 px clip, no paint while ready; the joined main card is off under Work | Unchanged. Verified with a stand-in guest painting three cards on a transparent ground: they land at exactly Chats' coordinates (52–312 / 320–1008 / 1016–1432) with frame in the gaps, corners not clipped. |
| Work view (atum-work) | Owner screenshot: the gap between list and thread is the guest's own near-white ground, not the frame; the right panel is joined to the thread with a seam | Track B. The host already exposes the frame; see "Handoff to Track B" |
| Apps, Discover home, Drive without a panel | Left + main card | Unchanged (already standard) |
| Settings | Modal sheet over the window | Unchanged: a sheet fits its function |
| Compact (drawer roster) | — | Right cards keep the contract (min 16rem); the thread and pins become the full view at phone width and are not cards |
| Light, dark, vibrancy on/off | — | Checked in the playground; the card reads `--atum-main-tint` over vibrancy like the main card |

## Handoff to Track B (atum-work)

The desktop host lays the Work view over `52..1432 × 48..892` at 1440 × 900 (the main column below the title band,
inside the 8 px frame inset), clips it at 14 px and paints nothing behind it. To match Chats the view should:

1. keep its ground transparent everywhere outside the cards (the gap between list and thread currently paints a
   near-white ground);
2. draw the list as a 260 px card, then the thread card 8 px to its right;
3. draw the right panel as its own card 8 px from the thread card, `clamp(16rem, 30vw, 26rem)` wide to match the
   desktop's right cards, with the main shade and edge, and no seam.

## Adopt-and-reuse inventory

| Need | Reused | Custom |
|---|---|---|
| Card geometry and shades | `--atum-r-panel`, `--atum-panel-gap`, `--atum-panel-inset`, `--atum-main-bg`/`--atum-main-tint`, `--atum-main-edge` (styles.css) | Two derived tokens: `--atum-right-panel-w`, `--atum-right-reserve-w` |
| Splitting the main card | The existing `:has()` pattern Chats uses for the workspace split, and Team space's `left` override of `[data-atum-main]::before` | The right-edge reserve on the same pseudo-elements and in `look.css` |
| One right panel at a time | The workspace split's `data-atum-drawer` state | One CSS rule hiding the neutral card under the split |
| Marking panes | Existing data-attribute contract style (`data-atum-*`) | `ATUM_RIGHT_CARD`, `ATUM_RIGHT_HOST` spreads, so no pane carries its own width, seam or shadow |

Deleted: the per-pane widths (`w-[26rem]`, `w-[min(26rem,100%)]`, `w-[min(27rem,100%)]`, `w-[min(30rem,100%)]`), seams
(`border-s`, `border-l`) and `shadow-nous` on right panes, the neutral panel's own width/seam/ground, and the
chat's fixed `pe-[26rem]` / `end-[26rem]`.

## Known limits

- Right cards have one width. A detail card opened over a neutral card covers it exactly; wallet and brief, which
  used 27rem and 30rem, now use the standard width.
- A thread or pins card beside an open workspace split stays at the standard width, as the 26rem pane did.
- The outer ring of the edge cards is clipped where a card meets its overflow container, as Chats' workspace card
  already is.

## Verification

| Check | Result |
|---|---|
| `npm --prefix apps/desktop run typecheck` (node 24.21) | pass |
| eslint on touched files | 0 errors (2 existing warnings in company-workspace.tsx) |
| `vitest run src/app/atum/panel-layout.test.tsx` (new) | 25 passed |
| `vitest run src/app/atum src/app/work src/matrix/assistant-info-panel src/matrix/person-info-panel src/matrix/workbench.test.tsx src/matrix/drive src/matrix/company- src/matrix/store src/matrix/team-space src/matrix/team-space-sidebar src/matrix/apps` | 3161 passed after updating two team-space-sidebar expectations to the 260 default |
| `vitest run src/matrix/app.test.tsx src/matrix/playground` | 543 passed |
| `vitest run src/matrix src/app` (full) | 725 files, 10811 passed, 2 skipped, 34 failed — all 34 in `app.test.tsx` under full-suite load (one 15 s timeout in "returns to the last Chat from every rail screen", 22 "Continue with Google" / Google sign-in buttons not found). `app.test.tsx` alone on the same tree: 534/534. A main-branch baseline under the same load was not run. |
| Playground screenshots, light and dark, 1440 × 900 and 900 × 800 | `~/.atum/operations/evidence/unified-panel-layout-1207/` (`before-*`, `after-*`; `shoot.mjs`, `overlays*.mjs`, `work.mjs`, `rest.mjs` reproduce them) |

The playground's dev server fails on main at `shared/browser/policy.ts` (`node:net` reached client code through
`matrix/in-app-links.ts`). The screenshots used a local, uncommitted Vite config that aliases `node:net` to a shim.
That is a separate pre-existing defect.
