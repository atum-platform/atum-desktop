# Drive title bar overflow

REQ-DRIVE-HEADER-OVERFLOW-01. Owner, 2026-12-07 15:46 ICT: "broken UI on Drive on
desktop .63". In the screenshot, "Up to date" beside the cloud check wrapped into three
stacked words (`Up` / `to` / `date`) that clipped out of the title bar, and
"9 files only on this Mac" slid under the view switch (grid / list / columns / gallery).

Surface: Drive's status and controls, which `MatrixDrive` (`apps/desktop/src/matrix/drive.tsx`)
portals into the shared title bar slots `[data-atum-page-status]` and
`[data-atum-page-actions]` of `AtumMainHeaderSurface`
(`apps/desktop/src/app/atum/shell-surface.tsx`).

## Root cause

Three flex contracts, together:

1. **Wrap.** The status `<p role="status">` was a plain shrinkable flex item and its label
   `<span>` had no `white-space: nowrap`. Short on room, the row shrank to its min-content
   width, which for wrappable text is its longest word, so the label stacked word by word
   and grew taller than the 52px title bar.
2. **Note overflow.** The local-only note (`MatrixDriveSkippedNote`,
   `apps/desktop/src/matrix/drive-facts.tsx`) was `shrink-0 truncate`. `shrink-0` stopped it
   from ever getting narrower, so `truncate` never applied. Its full width overflowed the
   status slot, which has no clipping.
3. **Controls spill left.** The title bar's end group was `flex min-w-0 justify-end`, so it
   could shrink below its own content. Drive's controls are `shrink-0`, so they could not.
   In an end-justified flex box, content that does not fit overflows toward the start
   edge, so the view switch painted leftward on top of the note.

A fourth risk was latent: the `styles.css` rule for the identity beside a page status was
`flex: none`. Once the status could no longer wrap, a very long folder name had no way to
truncate either.

## What changed

- `drive.tsx`: the status row is `min-w-0 whitespace-nowrap`; its label is
  `min-w-0 truncate` with `title` set to the full text; the status mark (icon or spinner) is
  `shrink-0`; the inline recovery buttons (Try again / Resume) are `shrink-0`; the portal
  wrapper and the fallback `<header>` group are `whitespace-nowrap`; the title `h1` is
  `min-w-0 truncate`. The row is marked `data-matrix-drive-sync-status` for tests.
- `drive-facts.tsx`: the note is `min-w-0 shrink-[3] truncate whitespace-nowrap` with
  `title` set to its label, so it truncates first. Its accessible name is still the full
  sentence ("7 files only on this Mac"), because a button's name comes from its content.
- `shell-surface.tsx` (shared by every screen): the status slot is `shrink-[4]`, so it gives
  way before the page name. The end group is `shrink-0` (it was `min-w-0`), marked
  `data-atum-main-header-end`, so controls never shrink under the start group. The start
  group (`min-w-0 flex-1`) takes the squeeze on every screen. The drag / no-drag regions
  are unchanged.
- `styles.css`: the identity beside a page status is `flex: 0 1 auto; min-width: 0` (it was
  `flex: none`). It still sizes to its words, and a very long folder name now truncates.

Not changed: the copy in all 5 locales, accessible roles and names, and the
`-webkit-app-region` drag / no-drag split.

## Verification

- New `apps/desktop/src/matrix/drive-header-layout.test.tsx` (11 tests) renders Drive under
  the real `AtumMainHeaderSurface`. Across `en`, `vi`, `ja`, `zh` and `zh-hant`, with
  "Up to date" plus "9 files only on this Mac", it pins the single-line, truncation,
  containment, no-drag and slot-placement contract. It covers the syncing, paused,
  offline, error and reauthenticate rows and checks that recovery buttons do not shrink.
  It also pins the `styles.css` identity rule.
- Real-browser geometry check: Chromium headless shell, with a raw-CSS replica of the
  before and after flex rules. That covers 5 string sets (4 locales plus a long folder name
  with the longest status line) at window widths 760–1920px, 40 cases per mode. **Before:
  18/40 wrap or collide** (en, vi and zh at ≤820px, ja up to 1000px), which reproduces the
  screenshot. **After: 0/40** wrap, collide, clip, or lose the title.
- `npm --prefix apps/desktop run typecheck`: pass. `eslint` on the touched files: clean.
- Vitest: `src/matrix/drive*` plus `app/atum/{design-contract,titlebar-consistency,shell,panel-layout}`
  and `components/overlay-inventory`: 17 files, 1012 tests pass. Shared title-bar
  consumers (`matrix/app`, `work-screen`, `quiet-launch`, `agent-title-place`,
  `company-ai-ui`, `styles.focus`): 6 files, 602 tests pass.

## Follow-up

- Not checked in the installed app yet. Someone needs to check desktop .64+ at minimum
  width in all five locales.
