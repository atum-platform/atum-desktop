# Integrated app panel home · December 12, 2026

The home view centers the catalog identity above one grouped list.
The existing panel ground fills the card. A fade in its base color sits
behind the name. The list takes its material from the current tone and
uses the existing glyph, route name and platform shortcut for each row.
Short panels scroll. Only positions one through nine have shortcuts.
The app and its version still determine the menu, availability,
permissions, active page and navigation. No route or artwork is supplied
by the layout.

Connect, unavailable, retry, empty, loading and disabled entries keep
their semantics. Loading now previews the grouped rows. The open-page
toolbar and embedded browser are unchanged.

## Local checks

From `apps/desktop`, `vitest run --project ui src/matrix/app-bots`
passed 260 tests in 18 files. `tsc -p . --noEmit` passed. ESLint on
`panel.tsx` and `panel.test.tsx` reported four existing blank-line warnings
and no errors. `node --check src/matrix/app-bots/app-panel.browser-proof.mjs`
passed.

The full Matrix playground failed to load on the base revision because
Vite externalized the Node net module. The browser proof remains to be
run there. In a separate Chromium fixture, rendering the real panel with
two importer outputs at 380 and 280 pixels verified the five-page and
no-extra-pages layouts. Both fit horizontally and the last page in the
short panel was reachable by keyboard focus. These component checks do
not establish installed-app behavior.

The shortcut hints use the stronger secondary ink for small text over a
light list. The focused 260-test app-bot suite passed after this adjustment.
