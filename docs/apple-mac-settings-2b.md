# Apple apps on this Mac: Settings UI

Slice 2B adds the **Apple apps on this Mac** section to Settings › Connections, directly below Google. It is the renderer side of the Slice 2A IPC (`apps/desktop/shared/matrix-apple-mac.ts`, `window.atumMatrix.appleMac`). It changes no main-process, native or contract code.

## Behaviour

- **Where:** `apps/desktop/src/matrix/apple-mac-settings.tsx`, mounted as `SettingsControl id="apple-mac"` in `ConnectionsPane` (`settings-revamp.tsx`) and listed in `SETTINGS_INVENTORY`.
- **Visibility:** the section renders nothing off a Mac (`navigator.platform`), without the bridge, or with an older preload that lacks any of the four methods.
- **Rows:** Calendar, Reminders, Contacts, Notes and Mail. Each row shows a glyph, a title, a one-line description, a status (Off, Ready, Permission needed, Restricted by macOS, App closed, Checking…) and a switch. Every source is off by default, and main stores the switch state.
- **Reads:** `appleMacStatus()` never prompts. The section reads it on mount, from the quiet Refresh button and on every window `focus`, so access granted in System Settings shows Ready when the person returns. A later read keeps the last good rows, so nothing flickers.
- **Turning a source on:** calls `appleMacSetSourceEnabled(source, true, { requestPermission: true })`. Turning it off calls `appleMacSetSourceEnabled(source, false)`. Each row holds only its own switch while its request is in flight. A failure reverts that row and shows the locked error with **Try again** in the section foot. Main saves the switch before waiting for macOS. When a toggle or permission request completes, the renderer keeps its result for that row against any snapshot already in flight. A read started afterward can report a later grant or revocation. Other rows still accept updates independently.
- **Actions:** these appear only when the person can act on them. A source that is on but needs permission gets **Allow access** (`appleMacRequestPermission`, then a fresh read), **Open System Settings** (`appleMacOpenSettings`) and the locked System Settings path. A restricted source gets the path and Open System Settings. Notes or Mail with its app closed gets the locked "Open Notes" / "Open Mail" hint. There is no IPC to launch those apps, so the hint is text, not a button.
- **Banners:** "This Mac is locked" appears when `snapshot.screenLocked` is true. "Apple apps temporarily unavailable" appears when a later read fails, or when an enabled source comes back `off`, which is how main reports a native status read that failed. If the very first read fails, the rows are replaced by the locked load-failure row and **Try again**.

## Copy

All 92 `appleMac.*` keys of the locked 5-locale copy (copy lock 2026-12-21) live verbatim in `src/i18n/{en,vi,zh,zh-hant,ja}.ts`, typed in `types.ts`. The keys were generated from the lock tables and checked string by string (460 of 460). The `appleMac.confirm.*` exact-preview dialog strings are carried for the confirmation UI, but this slice does not render them. `appleMac.banner.needsMacOS14` is also carried but not shown, because the IPC snapshot does not report the macOS version. The six `NS*UsageDescription` strings belong to the native/`Info.plist` lane and are not part of this slice.

`appleMac` has been added to the FR34 coverage list in `vi-coverage.test.ts`. `Mail` and `Cc` have been added to `code-switch.json`, because the locked Vietnamese and Japanese copy keep both names as written.

## Verification

Run `apps/desktop/src/matrix/apple-mac-settings.test.tsx` (22 tests) together with the i18n suites and the Settings parent tests (`settings-revamp`, `settings-index`, `settings-slice2`, `settings-slice3`, `vietnamese-copy-guard`). Also run both desktop typechecks, the client-boundary check, ESLint on the touched files and the desktop build. Two regression tests reproduced a grant reverting to Permission needed when a delayed focus read or a different switch returned an earlier status. Both pass with the per-source ordering fix. Visual acceptance on a signed build (real TCC prompts, light and dark themes) remains part of the 2A release checks.
