# Atum no longer jumps to the front by itself (12-03)

Owner report (12-03): "the Atum app often randomly jumps to front of screen out of nowhere -
seems like some kind of weird refresh or something?" Installed build: Atum Matrix Candidate 0.20.57.

## What can raise the window on macOS

Three Electron calls bring Atum in front of the app the person is using:

- `BrowserWindow.focus()` / `show()`;
- `webContents.focus()` on any contents attached to the window. Electron focuses the owning window
  on macOS and Linux to match Windows, which activates the app;
- `app.focus({ steal: true })`, which takes the screen even from the active app.

## Root cause

`main.log` has no activation logging, so the trigger can't be pinned to one log line. The pet
diagnostic records the main window's focus. It shows unfocused-to-focused flips at 13:17, 13:27,
13:38, 14:30 and 14:52 UTC on 12-01, and 02:56 UTC on 12-02. None of them has a Drive sign-in, an
account sign-in or a `second-instance` near it. The 4-minute "drive credential renewed" lines turned
out to be harmless. Drive's `returned` fires only after an engine `authorize` frame, and with the
app credential (`atum.drive-app-credential/1`) that frame throws `credential_refused`. So Drive
renewals don't call `bringToFront()`.

The code had these raise paths that need no user action:

1. **Embedded views focused on every "ready".** `MatrixNativePagesHost` (`src/matrix/workplace.tsx`)
   calls `pages.focus(viewId)` whenever the page is `ready`, and again whenever `obstructed` flips
   (an overlay or sheet closing). The main-process handler called `record.contents.focus()`, which
   on macOS activates Atum. The same happened when the app-view controller re-opened an existing
   view, and in its `focus` IPC. A Workplace page that re-opens or turns ready while the person is
   in another app (the "weird refresh") therefore pulled Atum to the front. This is the most likely
   trigger.
2. **`second-instance` always raised the window**, even when the argv carried no link. On macOS a
   reopen from Finder or the Dock arrives as `activate`. `second-instance` fires only when something
   executes our binary directly, which means a sidecar or script, not the person.
3. **`bringToFront()` always used `app.focus({ steal: true })`**, on any account, Drive or app
   `returned` callback and after every finished sign-in, whether or not the person had started a
   browser trip.

## Fix

`apps/desktop/electron/matrix/window-focus.ts` is the one policy:

- `matrixFrontAction(reason, context)`, a pure function, returns `none | show | steal`.
  - `notification`, `menu`, `dock`, `deep_link` and `pet` return `show`. These are the person's own
    clicks and links.
  - `browser_return` and `sign_in_finished` return `steal` only within 5 minutes of a browser trip
    this session started. Otherwise they return `none`.
  - `second_instance` returns `none` on macOS and `show` elsewhere, where it is how a relaunch
    arrives.
- `MatrixFrontPolicy` remembers the last browser trip. `main.ts` marks a trip in
  `openSignInBrowser()`, which the account sign-in, Drive and app-connect `openExternal` hooks now
  use.
- `mayFocusViewContents(window)` lets an embedded view take keyboard focus only while its window is
  already the focused one. It is applied in `pages-controller.ts` (the focus IPC) and in
  `app-view/controller.ts` (re-opening an existing view, and the focus IPC).

In `main.ts`, every raise now goes through `raiseWindow(reason)`. `app.focus({ steal: true })`
remains only on the `steal` path, which is a browser return the person started.

Not changed:

- The Google write confirmation (`confirmWrite`) still shows a hidden window, because the person
  must answer that dialog.
- The Work band's `chat.new` focus (`work/sidecar/host.ts`) runs on the person's own click inside
  the focused window.

## Verification

- `npx vitest run electron/matrix/window-focus.test.ts electron/matrix/pages-controller.test.ts electron/matrix/app-host-composition.test.ts electron/work/sidecar/host.test.ts electron/app-view`
- `npm run typecheck`
- eslint on the changed files
- `python3 scripts/public_guard.py --base origin/main --head HEAD`

## Diagnostics

`raiseWindow()` logs `[Matrix] window raise reason=<reason> action=<none|show|steal>` (closed
codes only). If a jump is still reported, a jump with no such line comes from a path outside
`raiseWindow()`, such as a webContents focus that is still unguarded.
