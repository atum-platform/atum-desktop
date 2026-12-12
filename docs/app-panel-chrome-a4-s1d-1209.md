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
  Focus/Close; the panel keeps its page bar (Back, Forward, switcher, More), and the app's own tab
  stays in the strip whichever tab is selected (pinned, no ×), so it always leads back to the app.
- **Progress hairline** (2 px) along the bottom edge of the bar, inside the bar, so the native
  view below can never cover it. The in-host loading line is gone (it sat under the view).
- **`default_page` (T11).** A valid declared default opens directly on the first menu when the
  app is linked (`link.mode === 'none'` or `link.state === 'linked'`) and available. A Bot API
  room may browse its pages but is never proof of a link: an external-account app that is
  `never_linked` / `unlinked` keeps the page list. Absent / unlinked / unavailable / an explicit
  route request keeps the page list. Back returns to the list and the default does not re-fire.
- **Per-app width, 360 px floor.** The split column remembers its px width per catalog app id
  (`app-bots/panel-width.ts`, renderer `localStorage`, ≤ 64 apps, clamped 360–1200). A restored
  width is narrowed to `min(saved, max(360, split − 440))` (`fitAppPanelWidth`, passed to the
  surface as `fitWidth`) so the chat keeps 440 px while both fit. Where the
  split cannot hold a 440 px chat beside 360 px (e.g. the roster shown in a narrow window), the
  panel opens as the existing compact drawer (`useAppPanelCramped` in `app.tsx`).
- **Slow load, non-destructive.** After 8 s still opening, a calm band ("Still loading…" +
  "Try again") appears above the view; the page keeps loading. Try again opens a fresh view with
  a fresh launch: the renderer sends `fresh: true`, main starts a distinct opening and view, and a
  superseded opening never creates one. The old 15 s deadline that closed the view is deleted. Real failures
  (`did-fail-load`, `atum-launch-error`, renderer gone) still go to the error state with Retry.
- **Open in browser** keeps the safe route-root export (route path only, no query, no fragment)
  and shows "Opened in browser" for 2.4 s.
- **The guest owns its keys (T7).** Neither the guest key hook nor the panel intercepts Escape,
  and main no longer hijacks `⌘/Ctrl+1–9` inside the guest (a guest field or dialog keeps them).
  The host switches pages with `⌘/Ctrl+1–9` only while the host has focus, the target is not an
  editable field or a dialog/menu, and the index names a page. `⌘⇧H` / `Ctrl+Shift+H` and Close
  remain the way back. `panelCommand` is removed from `AppViewState`.
- **Native edit menu.** Right-click in an editable field: Cut / Copy / Paste / Select All
  (enabled per Chromium's edit flags); on a selection: Copy; elsewhere: nothing. Raised only for
  the live, attached, current view, and only once focusing it succeeded. Each item is an explicit
  `click` that re-checks the view is live and calls `cut()/copy()/paste()/selectAll()` on that
  exact guest `WebContents` (no Electron roles, so nothing can dispatch to the focused host). Main
  tracks the one open menu and calls `closePopup()` synchronously when its view hides, detaches,
  closes, or its app/account is revoked; `menu-will-close` clears the handle.

Copy (all five locales) is the Neon-locked set, verbatim, in `app-bots/panel-copy.ts`
(`forward`, `reload`, `pages`, `more`, `focus`, `unfocus`, `slow`, `retry`, `close`,
`openedInBrowser`).

## Main process (`electron/app-view/controller.ts`)

- **Zero white flash.** `open` always carries an opaque `background` (`#rrggbb` only: the look
  pack's `panel.page_base`, else the host element's ground if opaque, else the nearest opaque
  theme token, else `APP_VIEW_FALLBACK_GROUND` light `#ffffff` / dark `#141416`; a translucent
  `--atum-card` is skipped; a look-pack v1.3 `panel_appearance` picks the page base for the
  launched route's appearance, see `docs/app-panel-appearance-1212.md`). Main calls `view.setBackgroundColor` before the first load. A view
  attaches only once its current navigation's main frame finished loading (`did-finish-load` →
  `painted`; `dom-ready` alone no longer reveals it), never
  for an errored record, and only while `isCurrent` (account key, generation, partition not
  blocked, not closing). A fresh launch resets `painted` so the previous document never shows
  under it; an error emitted while attached detaches immediately.
- **Safe Reload.** `reload` reloads in place only when the record is `ready`, painted, on an
  `https` same-origin URL whose path is not the last launch URL's path (trailing slashes
  normalised), whose query carries no launch/sign-in parameter (`code`, `launch_code`, `token`,
  `state`, `session_token`, `ticket`, `nonce`, `id_token`, `access_token`, or any name the launch
  URL itself carried) and whose fragment holds no `atum_start_param`. Anything else is the existing fresh-launch operation (`navigate`). A
  one-time launch URL is never reloaded.
- **Forward.** `navigationHistory.canGoForward/goForward`, new `atum:app-view:forward` IPC (same
  trusted-sender + record checks as Back), `canGoForward` in navigation state.
- **Locale.** `open` may carry Atum's locale; a supported code (`en`, `vi`, `ja`, `zh`,
  `zh-hant`) becomes `Accept-Language` through the partition's `webRequest.onBeforeSendHeaders`,
  applied only to requests whose origin is the app's own `web_origin` (never a declared data
  origin, a third party or a denied partition). Unknown values are ignored (no header injection
  path).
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
3. **First-paint signal is `did-finish-load`** (Sol R1 P1 #6 superseded the earlier `dom-ready`
   choice): `dom-ready` fires before a client-rendered page paints. The opaque host ground and the
   header hairline show until then.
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

## Sol R1 fixes (2026-12-09)

Sol's first cross-family review held on seven P1s and two P2s; all are fixed in one commit on
`feat/a4-s1d-desktop-panel-chrome`.

| Finding | Fix | Regression test |
| --- | --- | --- |
| P1 #1 Try again could close the retry's view | Renderer: every reopen sends `fresh: true`; a superseded callback closes its view only after newer openings answer and only if none adopted it. Main: `fresh` replaces the in-flight reservation (the superseded opening throws `app_view_superseded` before creating a view) and replaces a live view with a new id | `app-view.test.tsx` "Try again while the first open is still pending"; `controller.test.ts` "explicit retry is a distinct opening" |
| P1 #2 Reload could replay a signed code after a same-origin redirect | Trailing-slash-normalised launch path; any launch/sign-in query name or `atum_start_param` forces a fresh launch | `controller.test.ts` "reload never replays a signed launch" (`/launch/?code=`, `/callback?code=`, `?state=`) |
| P1 #3 Guest `⌘/Ctrl+1–9` stole focus | Removed from main's `before-input-event` (only `⌘⇧H`, plus the existing `⌘R` reload, remain); host shortcut checks range, editable and dialog/menu targets | `controller.test.ts` keys test; `panel-chrome.test.tsx` "switches pages by ⌘/Ctrl+digit only…" |
| P1 #4 App tab vanished beside a document tab | App rooms keep the app tab in the strip (pinned) whenever the panel is not the sole tab | `workbench.test.tsx` merged-row test extended |
| P1 #5 Unlinked Bot API room auto-launched `default_page` | Default page needs `!requiresPlatformConnection(link)`; `botApiRoom` no longer counts | `panel-chrome.test.tsx` "never auto-opens the default page in a Bot API room…" |
| P1 #6 First paint could reveal an unpainted page | Opaque ground always resolved (`hostGround`); reveal on `did-finish-load` only | `app-view.test.tsx` "first-paint ground"; `controller.test.ts` first-paint tests |
| P1 #7 Edit menu could outlive its guest | Focus must succeed; explicit per-guest commands; tracked handle closed on hide/detach/close/revoke | `controller.test.ts` "native edit menu lifetime" |
| P2 #1 `Accept-Language` reached third parties | `onBeforeSendHeaders` scoped to the app's own origin | `controller.test.ts` locale test |
| P2 #2 Wide saved width cramped the chat | `fitAppPanelWidth` | `panel-width.test.ts` |

Existing `open` expectations in `panel.test.tsx`, `app.test.tsx`, `apps.test.tsx`,
`workbench.test.tsx` and `app-view.test.tsx` now also expect the always-present opaque
`background`.

Verification (local): `npm run typecheck` pass; ESLint 0 errors on touched files; focused Vitest
(`controller`, `app-host-composition`, `ipc-policy`, `app-workspace`, `panel-chrome`,
`panel-width`, `panel`, `workbench`, `app-view`, `app`, `apps`, `design-contract`) 1,205 pass;
`scripts/public_guard.py --base main --head HEAD` pass; `git diff --check` clean.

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
