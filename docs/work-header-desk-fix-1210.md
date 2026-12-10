# Work screen: one thread title, gray desk (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01, Part B)

Date: 2026-12-10 · Desktop renderer fix. Owner report (2026-12-10 12:22 ICT), two P1 polish bugs on the
Work screen. Both are Desktop host issues; atum-work needs no change.

## 1. "No project / New thread" twice (Code mode)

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

## 2. The desk under the Work cards turns white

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

**Follow-up (after #327 lands):** hide the workbench on the Work screen at the source,
`hidden={!workspaceOpen || infoShown || workOnScreen}` in `matrix/app.tsx`. That also stops the hidden-
from-view workbench's Escape listener (`workbench.tsx`, closes or un-expands the panel) from reacting to
Escape pressed while Work is on screen.

## Tests

- `src/app/work/work-screen.test.tsx`: "names the thread in B only while the view is not in Code mode…":
  Code mode shows only the sr-only page name; the Work switch names the thread at once; a Code report hands
  it back; no project keeps the name.
- `src/app/atum/panel-layout.test.tsx`: "paints no main card behind the Work view while a chat's side panel
  is still mounted beside it": evaluates every `styles.css` rule that paints `--atum-main-bg` (jsdom
  `matches()`, `:has()` supported) against a split of Work + an unhidden docked workspace. No rule matches
  the Work section or its children; the same rules do match a chat section (control), and Work's header
  keeps the edge margin.
- Both tests fail on the previous source and pass with the fix.
