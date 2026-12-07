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

## Round 2: the 400px minimum and the recovery action

Codex review (round 1, HOLD on `f9a11723`) reproduced two P1s in Chromium:

1. **P1-1, controls past the window.** Making the end group `shrink-0` fixed the spill over
   the status, but nothing else in the band could give way. At Electron's 400px minimum
   (`ATUM_PRODUCT_MIN_WIDTH`, `electron/atum-window-mode.ts`) the band is 348px (the rail
   takes 52px). The leading cluster needed 198px (lights 16, toggle 28, brand 64, ← → 58,
   gaps) and Drive's controls 272px (view switch 170, group 32, more 32, panel 28), so
   "More Drive actions" landed at x=496–528. Team space (end group 333px) and Work with
   its thread list (the panel-alignment `min-width` of 276px on the leading cluster) went
   past the edge the same way.
2. **P1-2, Try again under the view switch.** At 650px in the error and reauthenticate
   states, the `min-w-0` status slot shrank below the width of its `shrink-0` Try again
   button. The button overflowed the unclipped slot under the controls, and Chromium's
   hit test failed.

### What changed in round 2

- **The band is a size container** (`[container:atum-header/inline-size]` on
  `AtumMainHeaderSurface`). `styles.css` compacts it by band width, least needed first,
  hiding whole items so nothing is half-clipped:
  - below 44rem, an open chat search takes the other controls' room until it closes;
  - below 40rem, Drive's four view buttons and its grouping button fold into one
    **View** menu (`data-matrix-drive-view-menu`: radio items for the four views, plus
    grouping when the view supports it);
  - below 36rem, Team space's members and threads buttons step aside (both are in the
    channel's "…" menu);
  - below 32rem, the title bar's Atum mark and name step aside (the rail keeps the brand);
  - below 26rem, ← → and the spacer before them step aside (⌘[ and ⌘] still work).
- **Leading cluster** (`data-atum-main-header-lead`): `min-w-min` instead of `shrink-0`.
  The left-panel alignment rule for Team space and Work is now a `flex-basis`, not a
  `min-width`, so under pressure it gives way down to the cluster's own content.
- **End group**: `min-w-min` instead of `shrink-0`. It is still never narrower than its
  controls, so they can't spill over the status. A control built to give way, the open
  chat search (min-width 10rem), now can, because an open search sets the group to
  `min-width: 0`.
- **Title group** (`data-atum-main-header-title`): `overflow-clip` with a 0.5rem clip
  margin, so nothing in it can paint under the controls. Focus rings stay whole.
- **Status slot**: `min-w-min overflow-clip`. Drive's status words and the local-only note
  sit in a `minmax(0, max-content)` grid track, so at min-content they ask for no width.
  The slot's minimum is then exactly the status mark plus the recovery button
  (`data-matrix-drive-recovery`), which stays whole and clickable while the words
  truncate and the page name gives way.
- Playground: `&driveLocal` sets `canBrowseLocally`, so `drive=error` and
  `drive=reauthenticate` list files with Try again in the title bar.

### Round 2 verification

`apps/desktop/scripts/titlebar-geometry-proof.mjs` loads the real Matrix window
(playground fixtures, Vite) in Chromium headless shell. It checks Drive (ready + local-only
note, syncing, paused, error + local, reauthenticate + local, ready + local files), Chats,
a group chat, Chats with search open, Team space with and without search open, Work with
its thread list, Work with Add Protons, and the Store. For every visible control in the
end group it asserts that the control is inside `[0, innerWidth]`. It also asserts that
no visible start-of-band element overlaps any control, that nothing leaves the band
vertically, and that the Drive status does not wrap. At 760px and wider it asserts that
nothing in the title group is clipped (ellipsis truncation is allowed). For the recovery
action it asserts zero intersection with every control, that the centre hit test lands
on the button, and that Playwright's trial click passes its actionability check.

Results (Chromium headless shell 1248, single lane, `--widths=400,530,650,900,1200`):
**170/170 cases pass**. That is every screen above in en, plus Drive's recovery states in
vi, ja, zh and zh-hant at each width. Before round 2 those widths had failed in en and ja.

| Window | "More Drive actions" | Drive end group | Try again (en, error/reauth) | Team end group |
| --- | --- | --- | --- | --- |
| 400px | x=326–358 (was 496–528) | 290–388 | 191.3–278, clickable | 161.3–388 (was 250–582) |
| 530px | x=456–488 | 420–518 | 321.3–408, clickable | 291.3–518 |
| 650px | x=576–608 | 540–638 | 441.3–528, clickable | 411.3–638 |
| 900px | x=826–858 | 616–888 | 517.3–604, clickable | 514–888 |
| 1200px | x=1126–1158 | 916–1188 | 732.6–819.3, clickable | 814–1188 |

At 400px, Work with its thread list keeps its end group at 230.6–388 (it was past the
window), Chats with search open at 140–388, and Team space with search open at 104–388.
An earlier `--quick` run (before the 36rem/44rem retune) passed 760, 960, 1440 and 1920 in
en and ja for every screen. A 4-lane `--sweep` (every 10px) hit harness timeouts under
load: its only failures were page-load timeouts, none were layout assertions, and
400–530px passed before it stalled. So run the proof single-lane (`--lanes=1`) on a busy
machine.

Unit contract: `src/matrix/drive-header-layout.test.tsx` (13 tests) pins the container,
the compaction blocks, the leading/end `min-w-min`, the panel-alignment basis, the title
and status clip, the zero-min-content status words and note, the recovery marker, and the
compact View menu. The menu opens, lists the four views and the groupings, and switching
the view updates the layout store.

## Follow-up

- Not checked in the installed app yet. Someone needs to check desktop .64+ at minimum
  width in all five locales.
- At band widths below 36rem, Team space's members button is reachable from "…" only
  when the channel has an admission. Fine at the minimum width, but worth folding in if
  the button gains more uses.
