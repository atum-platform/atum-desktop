# Desktop shell polish and screen isolation (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01)

Date: 2026-12-10 · Desktop renderer fixes. Owner P1 report (2026-12-10 12:22 ICT) with four screenshots: a duplicate
Work thread title and a white Work desk (Part B, items W1–W2), then a square Team Space corner, a half-window side
panel, an integrated app panel that broke Atum's title band, and a Team Space room left open in Chats (items 2–5),
plus the chat workbench still covering Work (item 1, Sol R1 P1 on Part B). All are Desktop host issues; atum-work
needs no change.

| # | Owner symptom | Root cause | Fix |
|---|---|---|---|
| W1 | "No project / New thread" twice | Band named the thread in Code mode, where Work keeps its own breadcrumb | Band names it only outside Code mode |
| W2 | Work desk turns white | Retained chat workbench made Work the split's first child; the chat card rule painted white behind it | CSS skips `[data-atum-work]`; item 1 fixes the source |
| 1 | Chat workbench covers Work (compact/expanded) | `app.tsx` masked the frame's `workspaceOpen` on Work but not the workbench's `hidden`, the over-frame flag or the info panels | One `chatWorkspaceShown` / `chatWorkspaceOverFrame` / `chatInfoShown` mask |
| 2 | Team Space main card's lower-right corner square | #327's solid dock band ends at the main card's edge beside the right card, past every rounded clip | Band takes the card's bottom corners |
| 3 | Side panel opens at ~50% | Host default was `ATUM_WORKSPACE_DEFAULT_PERCENT = 50` | Opens at Work's 540 px, narrowed to keep the chat's 440 px |
| 4 | App panel (Moon) breaks the grey band | As the sole tab the app's look-styled section held the host row, painting its ground and ink into the band | Host row rendered in the band outside the card; the look is the rounded card below |
| 5 | Team Space room still open in Chats | Company notes are Team Space's (#327) but counted as personal; Team Space remembered nothing; an outside personal selection left Team Space on its home | One `matrixTeamSpaceSelection` predicate, per-screen memory, symmetric screen follow |

## W1. "No project / New thread" twice (Code mode)

**Root cause.** The title band's `WorkTitle` (`apps/desktop/src/app/work/work-band.tsx`) named the open
thread from the view's sidebar report in every mode. The view drops its own in-card breadcrumb only in
**Work** mode (atum-work `ChatView.tsx` `hostNamesThread = isAtumWorkBuild && atumWork && !embedded &&
hostsThreadTitle`, REQ-WORK-CHATS-UNIFIED-SHELL-01 S0). Code mode keeps the breadcrumb on purpose: it
carries the thread actions menu, project settings and the Summary (info) toggle, and atum-work's own test
`WorkHostThreadTitle.browser.test.tsx` "keeps the breadcrumb in Code mode under the same host" pins that.
The owner's screenshot is in Code mode, so both titles showed.

**Fix (host only).** `WorkScreen` now owns the `useWorkSurfaceMode` state (previously private to
`WorkModeSwitch`) and shares it with the switch and the title. The band names the thread only when
`workBandNamesThread(mode)` (mode is not `code`), mirroring the view's rule; in Code mode the band keeps
the page name for assistive tech only and the view's interactive breadcrumb is the one title. The switch's
optimistic choice moves the title at once. Standalone T3 web and atum-work are untouched.

Known gap: with no project open the host has no mode snapshot and keeps naming the thread; the view then
uses its default project mode (Work unless the owner changed the default to Code). A guest-reported
"hosts its title" flag in the sidebar report would close it if it ever matters.

## W2. The desk under the Work cards turns white

**Root cause.** Owner repro: open a browser tab in a chat's side panel, then switch screens to Work.

- The side panel (`MatrixWorkbench`, `workspace-surface.tsx` `<aside data-atum-workspace>`) stays mounted
  once opened (`shell-frame.tsx` `workspaceMounted`). On the Work screen the frame's `workspaceOpen` is
  masked (`workspaceOpen && !workOnScreen`), but the workbench's own `hidden` prop is not
  (`matrix/app.tsx`: `hidden={!workspaceOpen || infoShown}`), so it stays an unhidden
  `[data-atum-workspace][data-atum-drawer='false']` in a zero-width grid column after the Work view.
- The chat main section is not rendered on the Work screen (`workOnScreen ? null : <section …>`), so the
  Work section (`[data-atum-work]`) becomes `[data-atum-main-split] > :first-child`.
- `styles.css` then gave it the chat-beside-panel card:
  `[data-atum-main]:has([data-atum-workspace][data-atum-drawer='false']:not([hidden])) [data-atum-main-split]
  > :first-child:not([data-atum-look='pack'])::before { background: var(--atum-main-bg); … }`, a white
  card behind the transparent Work webview (atum-work's `panels` ground is transparent so the frame shows
  between its cards). The gutters became white. Screenshot evidence: the white area stops exactly 4 px
  (`--atum-card-inset-right: calc(var(--atum-panel-gap) / 2)`) short of the section's right edge, which
  only that rule produces.
- Side effect of the same stale panel: Work was no longer the split's `:last-child`, so its title band lost
  the `margin-inline-end: calc(-1 * var(--atum-panel-gap))` and its right cluster sat 8 px further in.

The guest side was audited and is not involved: the `<webview>` is created with `transparent: true`
(`electron/work/surface/electron-view.ts`), and atum-work's
`html:has([data-slot="sidebar"][data-variant="panels"])` keeps its root transparent at desktop widths.

**Fix (`apps/desktop/src/styles.css`).** The two chat-beside-panel first-child rules skip
`[data-atum-work]`, and Work's title band always takes the edge margin
(`[data-atum-shell] [data-atum-main-split] > [data-atum-work] > [data-atum-main-header]`). `matrix/app.tsx`
was not touched because open PR #327 owns it.

The source fix (once #327 freed `matrix/app.tsx`) is item 1 below; the CSS stays as defence in depth.

## 1. The retained chat workbench covers Work

`AtumShellFrame` received `workspaceOpen && !workOnScreen`, but the workbench's `hidden` was `!workspaceOpen ||
infoShown`, the frame's `workspaceOverFrame` and `workspaceInSplit` used the unmasked values, and the person/assistant
info panels rendered on `infoShown`. Compact or expanded, the workbench stayed an opaque `absolute inset-0 z-30` aside
with its `::before` ground (`styles.css`, `[data-atum-workspace][data-atum-drawer='true']`) over Work, and its Escape
listener (`workbench.tsx`, gated on `hidden || obstructed`) still closed or un-expanded it. `app.tsx` now derives
`chatWorkspaceShown`, `chatWorkspaceOverFrame` and `chatInfoShown` (each `&& !workOnScreen`) and uses them for every
one of those. The workbench stays mounted (its tabs survive) and returns as it was when the chat is back.

## 2. Team Space's square lower-right corner

#327 made Team Space's composer dock band (`[data-matrix-dock-edge]`, `composer-dock.tsx`, absolute at the column's
foot) solid `--atum-main-bg`. Beside an open right card the column pads itself and the band ends at
`end-(--atum-right-reserve-w)`, the main card's own edge, while the only rounded clip (`[data-matrix-company-content]`)
has its bottom-right corner under the right card. `slack-layout.css` now gives the band
`border-end-start-radius`/`border-end-end-radius: var(--atum-r-panel)`.

## 3. Side panel default width

Work's right panel opens 540 px wide (atum-work `apps/web/src/hooks/usePreviewPanelInlineSize.ts`,
`PREVIEW_PANEL_DEFAULT_WIDTH = 540`, min 360, max 70%). The chat workbench and info panels opened at 50% of the split,
and an app panel with no remembered width did too. `lib/atum-shell-geometry.ts` adds `ATUM_SIDE_PANEL_DEFAULT_WIDTH`,
`fitAtumSidePanelWidth` (the A4-S1D rule moved here: the chat keeps 440 px, the panel never under 360 px) and
`atumSidePanelPercent`. Every side panel passes its px width as `preferredWidth` through the existing
`AtumWorkspaceSurface` fit (which now narrows with `fitAtumSidePanelWidth` by default); a drag or keyboard resize reports
its px width (`onWidthChange`): per session for the chat panels, per app (as before) for app panels.

## 4. Integrated app panel under Atum's band

Replaced on 2026-12-22: the tab strip is always the band, `bare` and `.app-panel-frame` are gone, and the native view
is rounded. See `desktop-app-ux-and-panel-tabs-1222.md`.

As the workbench's only tab (`bare`), `AppBotPanel` merged its bar into the column's host row, inside the
`<section class="app-panel" style={look.style}>` that carries the app's declared ground, ink and Kit tone. The ground
therefore filled the title band and the card's top edge sat at the window's top. In host mode the panel now renders
`.app-panel-frame`: the host row first, in the band, transparent and in the window's theme, then the look-styled card
below it, rounded on all four corners over the workspace's own card. The page chords (mod+1…9, mod+R) are handled on the
frame. Beside other tabs the bar still heads the app's card. Known gap: an open page's native view is rectangular
(its bottom corners are not clipped); Electron's `View.setBorderRadius` would round it.

## 5. Each screen keeps its own room

Matrix keeps one selected room. Chats already restored its last personal chat (`last-chat.ts`), but
`isTeamSpaceRoom` does not count a company's "You" notes room, which #327 draws as Team Space's (`teamSpacePresentation`).
Such a room was remembered as Chats' last chat and painted on the Chats screen. Team Space remembered nothing, and a
personal chat selected while Team Space was on screen (a notification, a link) left Team Space on its home.

- `matrix/screen-selection.ts`: `matrixTeamSpaceSelection` (= `teamSpacePresentation`), `matrixTeamSpaceRoomCompanyId`,
  and `$matrixLastTeamSpaceRoom` (`atum.desktop.lastTeamSpaceRoom.v1`, room ids per account and company, capped at 64).
- `last-chat.ts` never remembers or falls back to a Team Space room, company notes included.
- `app.tsx`: one `teamSpaceSelected` decides every Chats/Team Space choice (remembering, Home escapes, the enter-Team-Space
  effect, nav history, Chats' empty state). `changeDestination('workplace')` restores Team Space's room for the company on
  screen (`selectTeamSpaceRoom`), else its home. A new personal selection while Team Space is on screen moves the window to
  Chats (company notes Team Space shows itself stay). Work hides the chat's panels (item 1).

### Sol R1 on item 5 (three P1 edge cases)

- **A late Team Space restore no longer beats a newer Chats click.** `selectTeamSpaceRoom` records the room it asked
  for (`pendingTeamSpaceRestore`). A screen change before it lands marks it superseded: its room becomes the Home escape
  (so the enter-Team-Space effect stays off) and, when it lands on Chats, Chats selects its own room again.
- **A company switch restores the company's own last room.** `MatrixCompanyWorkspace` takes `rememberedRoomId`
  (from `matrixTeamSpaceRoomToOpen`, supplied by `workspace.tsx`). `selectCompany` opens it first, so a DM or the
  company's notes is never traded for the last or default channel (which would also overwrite the memory); a room
  that no longer opens falls back to that channel.
- **The personal "You" notes never open in Team Space.** `notesSelfBound` covers personal and company notes; Team
  Space's pane, its read attention and the screen follow now use `companyNotesSelfBound` (company-scoped only). A
  personal notes selection while Team Space is on screen goes to Chats.

## Tests

- `src/app/work/work-screen.test.tsx`: "names the thread in B only while the view is not in Code mode…":
  Code mode shows only the sr-only page name; the Work switch names the thread at once; a Code report hands
  it back; no project keeps the name.
- `src/app/atum/panel-layout.test.tsx`: "paints no main card behind the Work view while a chat's side panel
  is still mounted beside it": evaluates every `styles.css` rule that paints `--atum-main-bg` (jsdom
  `matches()`, `:has()` supported) against a split of Work + an unhidden docked workspace. No rule matches
  the Work section or its children; the same rules do match a chat section (control), and Work's header
  keeps the edge margin.
- `src/matrix/app.test.tsx`: docked, expanded and compact workbench -> Work (hidden, inert, no over-frame, Escape
  ignored, back as it was); side panel at Work's width on 1350 and 900 px splits; Team Space -> Chats -> Team Space ->
  Work -> Chats keeps each screen's own room; a company's notes are never Chats' room; an outside selection follows to
  the room's screen.
- `src/matrix/team-space/team-space-slack-layout.test.tsx`: the dock band carries the card's bottom corners.
- `src/app/atum/workspace-surface.test.tsx`: default width, chat floor, dragged width kept.
- `src/matrix/app-bots/panel-chrome.test.tsx`: the sole tab's host row is outside the look-styled card and keeps the
  window's theme; chords still work; the CSS keeps the band/card split.
- `src/matrix/screen-selection.test.ts`: predicate, per-company memory across relaunch and accounts, stale rooms
  rejected, Chats never restores company notes.
- Sol R1: `app.test.tsx` (late restore superseded by Chats; personal notes to Chats, company notes in Team Space),
  `company-workspace.test.tsx` (a company switch restores its DM before its last channel, falling back when it no longer
  opens), `screen-selection.test.ts` (a company's notes or DM restored per company).
- Every new test fails on the previous source and passes with the fix.
