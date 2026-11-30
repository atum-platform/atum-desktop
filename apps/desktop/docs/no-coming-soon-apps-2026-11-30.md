# No coming-soon app placeholders (2026-11-30)

Owner, 30 Nov 2026, of the Apps list ("Skills, assistants …"): "Remove the coming soon
placeholders for the unavailable apps - no longer needed". Their screenshot showed the real
apps (Moon, Andy, Skills) followed by greyed coming-soon rows: VNeID, VssID, eTax
(`etax-mobile`) and Thật Space (`that-space`). The iPhone gets the same change in a parallel lane.

## What changed

- **Roster (Apps list).** A catalog entry with `roster_state: "coming_soon"` never draws a row,
  even when the server defaults it on or the person explicitly showed it.
  `src/matrix/app-roster.ts` treats such an entry as never eligible, and
  `projectMatrixRoster`/`filterMatrixRoster` no longer produce `placeholders`. The deleted files
  are the inert row (`roster-coming-soon.tsx`), its projection (`coming-soon-roster.ts`, which
  held `OWNED_ASSETS`), their test, the roster copy key `comingSoon` (used only by that row),
  and the four owned tiles `public/specialists/{vneid,vssid,etax-mobile,that-space}.png`.
- **Discover, Matrix window (Apps shelf, `src/matrix/store/discover-view.tsx`).** A `coming_soon`
  entry is left out of the shelf. Any other app that cannot open (`availability: unavailable`)
  is still listed with a dimmed tile and "Unavailable", because that can be per-account or
  temporary.
- **Discover, Atum shell (`src/app/atum/discover-panel.tsx`).** That catalog shape has no
  `roster_state`, so the panel leaves out the coming-soon shape instead: unavailable with no
  supported mode. `shared/app-catalog.ts` refuses a `coming_soon` row that has any mode, so
  only presentation-only entries match. An unavailable app that has a mode is still drawn at 70%
  and disabled, as before.
- **Playground.** The `lumen` fixture is now plainly unavailable (not `coming_soon`), so the
  gallery still shows the dimmed "Unavailable" row.

## Deliberately unchanged

- The catalog parser still accepts and validates `roster_state: "coming_soon"`. It is a
  server contract, and the parser's guard against an inert row carrying launch authority stays.
  The Founder `rosterState` handling in `electron/matrix/founder-chat.ts` is unrelated and also
  stays.
- The Workplace and Team Space "coming soon" (`nav-switch.tsx`, `shell-surface.tsx`) are product
  surfaces, not apps.
- The beta-gate greying for non-beta users (`storeItemComingSoon`, `betaFeatures`) is a separate
  owner request.
- No phone export or i18n key changed. The removed `src/matrix/roster-copy.ts` key `comingSoon` is
  not in `packages/mobile-design-exports/dist/copy-contract.json`. Before this change,
  `desktop.atum.workspace.launcherComingSoon` already had no renderer use; it stays because it
  is exported.

## Verification

- Vitest: `app-roster`, `roster-model`, `store/store`, `app/atum/discover-panel`,
  `shared/app-catalog`, `i18n/brand-copy`, `roster-preview` and `playground/fixtures` all pass.
- ESLint on the touched files gives 0 errors. A scoped `tsc` gives no errors in the touched files.
- `src/matrix/apps.test.tsx` hangs on this machine, and it hangs the same way in another desktop
  worktree on a different branch. That makes it environmental, not caused by this change, so it
  was not counted.
