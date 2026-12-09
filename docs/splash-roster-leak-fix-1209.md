# Cold launch: no chat roster on the splash (REQ-SPLASH-ROSTER-LEAK-01)

Date: 2026-12-09 · Desktop renderer fix. Owner report (2026-12-09 16:06 ICT): "when desktop first
launches, there's a leak of the chat roster UI through the splash screen."

## Root cause

`MatrixStartupScreen` (`apps/desktop/src/matrix/startup-screen.tsx`, added in #249) drew a
`MatrixRosterConversations` sidebar inside the launch stage whenever `snapshot.cachedRoster` was
non-empty and the SDK was not yet `ready`. It used `lg:absolute lg:z-10` with no-op click handlers
and sat beside `.atum-launch-column`, so it escaped the column's pre-reveal `visibility: hidden` and
painted on the night (`.atum-launch-nun`) from the first launch frame, then snapped away when the
SDK reached `ready`.

## Fix

The roster overlay (and its import) is removed from `MatrixStartupScreen`. Nothing of the chat shell
is drawn on the launch night. `snapshot.cachedRoster` itself is untouched: the real sidebar still
hydrates instantly from it behind the launch (`roster-conversations.tsx`, `usingCache`) and is
revealed as the night lifts (`data-revealing`).

## Secondary audit (no further leak found)

- **Before the first snapshot** (`receivedSnapshot === false`): `initial` has no identity, so
  `MatrixAccountView` renders only the bare `data-matrix-unsettled` window ground; no shell, roster
  or startup screen.
- **First snapshot with identity**: the shell and `MatrixStartupScreen` mount in the same commit; the
  stage is `fixed inset-0 z-[1200]` with an opaque night, and the shell layer is `inert` while
  `startupActive`.
- **z-index ≥ 1200**: within the Matrix entry (`matrix/entry.tsx`) only the launch's own eclipse
  canvas (1201) and crash fallbacks (1500) sit there. The legacy-shell overlays at 1200–1400
  (`gateway-connecting-overlay`, `boot-failure-overlay`, …) are mounted by `app/contrib/wiring.tsx`,
  not by the Matrix window. `MatrixLoginStartupMention` is `z-50`.
- A non-blocking start (`matrixStartupBlocking` false) never shows the splash at all, so there is
  nothing for the shell to leak through.

## Tests

- `startup-screen.test.tsx`: with `cachedRoster` populated and `state: 'connecting'`, the launch
  renders no saved-roster rows, no "Saved chats · Syncing…" header and no `<aside>`.
- `app.test.tsx` (cold-start preparation screen): frame 0 shows only `data-matrix-unsettled`; once
  the launch plate appears it holds no roster rows and the shell layer behind it is `inert`.
- Both fail against the pre-fix `startup-screen.tsx` and pass after. `roster-conversations.test.tsx`
  keeps its `cachedRoster` sidebar coverage unchanged.
