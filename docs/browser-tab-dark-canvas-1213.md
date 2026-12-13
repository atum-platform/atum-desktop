# Side-panel browser: opaque light page canvas in dark mode (desktop) · December 13, 2026

Owner report (2026-12-13, screenshot): in dark mode, a plain page opened in the side-panel browser
(`skinexa.ai`'s "Link không hợp lệ" error page) showed black text on a dark charcoal ground, which
was nearly unreadable. Fix only: a local commit on `fix/desktop-browser-tab-dark-canvas`. Not
pushed, no PR or CI from this lane.

## Cause

`<AtumConsumerBrowser>` mounts an Electron `<webview>` whose guest canvas is transparent. A page
that paints no `background-color` and declares no `color-scheme` keeps Chromium's light defaults,
so its text is black. The element was painted `bg-(--atum-card)`, which is translucent white at 6%,
on top of the page area's `bg-(--atum-browser-page)`. In dark mode that page area is
`--atum-bg-high`, so black text sat on dark charcoal. The same thing happened on every surface that
opens the browser: app, agent and human chats.

## Fix

- `src/styles.css`: a new token `--atum-web-canvas: #ffffff` in the `.atum-shell` ramp. Both modes
  share it on purpose: there is no dark override, because one would bring back black-on-dark. Its
  name is outside the `COLOUR_FAMILY` both-ramps guard.
- `src/app/atum/consumer-browser.tsx`: the `<webview>` class is now
  `bg-(--atum-web-canvas) [color-scheme:light]`. A page with no background gets black-on-white, as
  in Chrome, Safari and Arc. A dark site still paints its own ground over the canvas. The
  blocked/error overlay is unchanged: `bg-(--atum-browser-page)` with `text-(--atum-ink)`, so it
  stays in the Atum theme and readable.
- Nothing is hardcoded for any one site or app.

## Deliberately untouched

- **`<AtumAppView>`** (`WebContentsView` + `setBackgroundColor(hostGround(...))`): an app view loads
  an Atum app's own page, and the contract is that the view's first paint matches the host's tone
  (`app-view.test.tsx` and `controller.test.ts` pin `hostGround`). Apps paint their own ground. A
  forced white canvas would flash on every dark-mode open and break that contract. This report did
  not show a bug here.
- **Work `<webview>`** (`src/app/work/work-screen.tsx`): it hosts Atum's own Work surface, which
  themes itself. It does not show arbitrary third-party pages.

## Verification (Node 24.21.0, from `apps/desktop`)

- `vitest run src/app/atum/consumer-browser.test.tsx src/app/atum/design-contract.test.ts src/matrix/workbench.test.tsx`
  gave 3 files and 407 tests, all passing. It includes three new tests:
  - the webview mounts with `bg-(--atum-web-canvas)` and `[color-scheme:light]`, and with neither
    `--atum-card` nor `--atum-browser-page`;
  - the error overlay keeps `bg-(--atum-browser-page)` and `text-(--atum-ink)`;
  - `--atum-web-canvas` is `#ffffff` in the light ramp and absent from the dark ramp.
- Mutation check: with the old `bg-(--atum-card)` class put back, the canvas test fails (1 failed,
  10 passed).
- `tsc --noEmit -p tsconfig.json` exited 0.
