# Chats end in Discover (REQ-CHATS-DISCOVER-FOOTER-01, 2026-12-14)

Owner request (2026-12-14 18:48 ICT): "for chats, at the end of the chat rows, there should be a Discover button that
leads users to the discover screen - similar to how we have new assistant button at the end of assistant list" (Mobile
and Desktop). This change covers Desktop only. Mobile is a separate client and needs its own change.

## What changed (Desktop)

- `apps/desktop/src/matrix/roster-foot-button.tsx` (new): `RosterFootButton` is the section-closing action row that
  `NewAssistantButton` drew inline: a dashed circle where an avatar would be, then the label, with the same classes,
  hover and focus states and tokens. `NewAssistantButton` (`agent-roster.tsx`) now renders through it. Its
  `data-atum-agents-foot` and `data-atum-create-agent` markers are unchanged. `DiscoverRosterButton` is the same row
  with the rail's own Discover glyph (`Compass`) and label (`t.matrixShell.discover`, all five locales). No new
  strings, icons or CSS.
- `apps/desktop/src/matrix/app.tsx`: `MatrixRoster` takes `onOpenDiscover`. It passes the row through the roster's
  existing `children` slot ("composed after the apps, outside search"), which comes after the last chat or app row.
  `MatrixApp` wires it to `changeDestination('discover')`, the same handler as the rail's Discover. In the compact
  layout the row also closes the drawer, as every other roster row does.

## Behaviour choices

- **Search and filter:** the row hides while searching or while a roster filter is on, as New assistant does. Both
  use the roster's `!searching && !filtered` gate.
- **Empty chats:** with no chats, the Chats heading still shows, followed by the Discover row. This uses the roster's
  existing "heading when children exist" rule.
- **Discover closed:** the row requires both a live app workspace (`snapshot.apps`) and a rail state of `on` or
  `needs_setup`. A failed Drive read can leave the rail showing a cached `on` state after the workspace disappears.
  The workspace check matches the navigation handler and keeps the footer from offering an action that cannot run.

## Verification

- Review reproduced a stale Discover row after the workspace disappeared and a Drive read failed. The regression
  test in `app.test.tsx` checks that the footer hides even while the rail retains its cached state.

- New: `src/matrix/roster-foot-button.test.tsx` (row last after the chats, localized label in en and vi, click,
  identical styling to New assistant, hidden while searching). `app.test.tsx` adds "opens Discover from the last row
  of the chats, as the rail does" (issues `discoverApps` and the rail shows Discover as the current page). It also
  asserts that there is no row when the rail has no Discover.
- Updated: "keeps the Store selected on the rail…" now scopes its `Discover`/`Chats` lookups to the rail, since the
  roster now has its own Discover button.
- Focused suites (app, roster, new-assistant, workplace, apps, native-apps, workbench and others): 22 files,
  1111 tests passed. `npm --prefix apps/desktop run typecheck` passed. ESLint `--quiet` on the touched files
  returned 0 errors. `scripts/public_guard.py` reported 0 leaks.
