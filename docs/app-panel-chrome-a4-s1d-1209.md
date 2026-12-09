# App side panel: safe host-only chrome, first paint and recovery (A4-S1D)

Date: 2026-12-09 · Stage A4, slice A4-S1D (Desktop). Adjudicated master spec: Stage A4
"Integrated App Side Panel & In-App Browser" (Fable draft + Astra review, 2026-12-08), §1 items
1/3/4, §2 T1–T11, §3 A4-S1D.

**Contract churn: none. Privilege churn: none.** Every protected page still opens through a fresh
signed launch (P0, T1). No JS clipboard API, no downloads (A4-S3), no chat URL capture (T6), no
parked view pool (A4-S2). Nothing here names an app; every behaviour comes from catalog data.

## What people see

- **One bar.** While the app panel is the workbench's only tab, the workbench tab strip is gone
  and the panel's bar is the column's single host row (`AtumWorkspaceSurface bare`,
  `AppBotPanel chrome`): window controls (when the panel owns the frame), Back, Forward (only
  with forward history), the app avatar + live page title as a page switcher (declared pages,
  `⌘1–9` / `Ctrl+1–9` hints), Focus / Show chat, `⋯` More (Reload, Open in browser, Pages),
  Close. With a document, browser or terminal tab open beside it the tab strip returns and owns
  Focus/Close; the panel keeps its page bar (Back, Forward, switcher, More).
- **Progress hairline** (2 px) along the bottom edge of the bar, inside the bar, so the native
  view below can never cover it. The in-host loading line is gone (it sat under the view).
- **`default_page` (T11).** A valid declared default opens directly on the first menu when the
  app is linked (or a Bot API room) and available; absent / unlinked / unavailable / an explicit
  route request keeps the page list. Back returns to the list and the default does not re-fire.
- **Per-app width, 360 px floor.** The split column remembers its px width per catalog app id
  (`app-bots/panel-width.ts`, renderer `localStorage`, ≤ 64 apps, clamped 360–1200). Where the
  split cannot hold a 440 px chat beside 360 px (e.g. the roster shown in a narrow window), the
  panel opens as the existing compact drawer (`useAppPanelCramped` in `app.tsx`).
- **Slow load, non-destructive.** After 8 s still opening, a calm band ("Still loading…" +
  "Try again") appears above the view; the page keeps loading. Try again opens a fresh view with
  a fresh launch. The old 15 s deadline that closed the view is deleted. Real failures
  (`did-fail-load`, `atum-launch-error`, renderer gone) still go to the error state with Retry.
- **Open in browser** keeps the safe route-root export (route path only, no query, no fragment)
  and shows "Opened in browser" for 2.4 s.
- **Escape belongs to the page (T7).** Neither the guest key hook nor the panel intercepts
  Escape any more; `⌘⇧H` / `Ctrl+Shift+H` and Close remain the way back. The dead
  `panelCommand: 'focus-chat'` path is removed.
- **Native edit menu.** Right-click in an editable field: Cut / Copy / Paste / Select All
  (enabled per Chromium's edit flags); on a selection: Copy; elsewhere: nothing. Built-in
  Electron roles only (`Menu.buildFromTemplate([{ role }])` in `main.ts`), raised only for the
  live, attached, current view, which is focused first so the roles act on it.

Copy (all five locales) is the Neon-locked set, verbatim, in `app-bots/panel-copy.ts`
(`forward`, `reload`, `pages`, `more`, `focus`, `unfocus`, `slow`, `retry`, `close`,
`openedInBrowser`).

## Main process (`electron/app-view/controller.ts`)

- **Zero white flash.** `open` may carry a cosmetic `background` (`#rrggbb` only; the look pack's
  `panel.page_base`, else the host element's computed ground). Main calls
  `view.setBackgroundColor` before the first load. A view attaches only once its current
  navigation's top-level document is ready (`dom-ready` / `did-finish-load` → `painted`), never
  for an errored record, and only while `isCurrent` (account key, generation, partition not
  blocked, not closing). A fresh launch resets `painted` so the previous document never shows
  under it; an error emitted while attached detaches immediately.
- **Safe Reload.** `reload` reloads in place only when the record is `ready`, painted, on an
  `https` same-origin URL whose path is not the last launch URL's path and whose fragment holds no
  `atum_start_param`. Anything else is the existing fresh-launch operation (`navigate`). A
  one-time launch URL is never reloaded.
- **Forward.** `navigationHistory.canGoForward/goForward`, new `atum:app-view:forward` IPC (same
  trusted-sender + record checks as Back), `canGoForward` in navigation state.
- **Locale.** `open` may carry Atum's locale; a supported code (`en`, `vi`, `ja`, `zh`,
  `zh-hant`) becomes the guest session's `Accept-Language` via `session.setUserAgent(agent,
  languages)`. Unknown values are ignored (no header injection path).
- **Geometry.** The renderer's 500 ms `setInterval` re-measure is deleted; bounds follow
  `ResizeObserver`, `IntersectionObserver`, window resize, scroll, `transitionend` and
  `animationend`.
- X8: app-specific comments in `controller.ts` and `shared/app-view/ipc.ts` now say "catalog app".

## Decisions recorded (no owner input needed)

1. **Bar height 48 px, not 40 px, in merged mode.** The merged row sits in the shell's title band,
   and main never lets a native view rise into that band (`APP_VIEW_TOP_INSET_DIPS` = 48). A 40 px
   row would leave an 8 px strip between bar and view. Chrome over the page drops from 88 px
   (48 tab strip + 40 page bar) to 48 px. The page bar in multi-tab mode stays 40 px.
2. **Focus mode reuses the workbench's existing expand (`fullFrame`)**; no second mode.
3. **First-paint signal is `dom-ready`** (with `did-finish-load` as backstop): with the page base
   painted underneath, early attach shows the app's own ground, never white, and avoids holding a
   slow-subresource page hidden until `did-finish-load`.
4. **Drawer when cramped** is decided in `app.tsx` from window width, rail and roster (the same
   inputs as `matrixWorkbenchCrowdsRoster`) and only in app rooms.
5. **Width is shared per app, not per account**: presentation only, not sensitive. The split
   percent itself is still the shell's single in-memory value.
6. **Close in the merged row replaces the compact "Back to chat" text button** in that row (one way
   back, not two).

## Verification (local, 2026-12-09)

| Check | Result |
| --- | --- |
| `npm run typecheck` (boundary + renderer + consumer-browser + electron) | pass |
| `eslint --quiet` on every touched file | 0 errors |
| `vitest --project electron` app-view, app-host-composition, ipc-policy, app-workspace, shared/app-view | 212 pass, 1 skipped (pre-existing) |
| New `electron/app-view/controller.test.ts` | 13 pass |
| New `app-bots/panel-chrome.test.tsx`, `app-bots/panel-width.test.ts` | 14 + 3 pass |
| `vitest --project ui` (full, 919 files) | 12,151 pass; 1 unrelated env failure: `message-time.test.ts` expects ICU `Thứ 2`, local Node ICU 77 renders `Th 2` (file untouched) |
| `scripts/public_guard.py --base main --head HEAD` | pass |
| `git diff --check` | clean |

## Residual limits / follow-ups

- Visual QA on a real build (title-band drag, Windows/Linux window-tool reserve, look-pack
  glass on the merged row) is not done in this slice; unit/UI tests only.
- `setBackgroundColor` relies on Electron's `WebContentsView` applying the colour to its web
  contents (Electron 44). If a guest still flashes on some platform, the attach-on-paint gate
  remains the primary guard.
- Existing test files that already used a named first-party fixture (`panel.test.tsx`,
  `app.test.tsx`, `apps.test.tsx`, `app-view.test.tsx`, `workbench.test.tsx`) were touched only to
  add the new `locale` field to their `open` expectations; all new tests use generic fixtures.
- Container reuse, telemetry and the fingerprint-mismatch hide/destroy remain A4-S2; downloads
  and any clipboard API remain A4-S3.
