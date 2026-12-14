# Agent Card: a readable Skills list at any size (2026-12-14)

REQ-AGENT-CARD-SKILLS-POPOVER-01. Owner report (screenshot 2026-12-14 19:10 ICT): the Agent Card's `Skills · 122`
popover squashed all 122 skill rows into unreadable 1–2px slivers above "Find more skills".

## Root cause

`apps/desktop/src/matrix/assistant-card/skills-popover.tsx` rendered the list as
`<ul className="flex max-h-64 flex-col overflow-y-auto">` with `truncate` rows. A truncated row has `overflow: hidden`,
so its flex `min-height: auto` resolves to 0. The column then shrank every row to fit the 256px max height instead of
overflowing and scrolling. In real Chromium on the old code, each row measured 12px (its padding alone; the text had no
height), and the list scrolled through slivers.

## Fix

- The list is a block scroller (`max-h-64 min-h-0 overflow-y-auto overscroll-contain`, themed with the existing
  `dt-portal-scrollbar`). Each row has a fixed height (`h-7 leading-7 truncate`, 28px). A `title` shows a name cut off
  by truncation.
- The popover is a flex column capped at `--radix-popover-content-available-height`. Only the list gives way; the
  divider and "Find more skills" are `shrink-0`, so "Find more skills" stays pinned below the list in a short window.
- `skillsInReadingOrder` lists each skill name once, sorted by its readable label with the person's locale
  (`Intl.Collator`, numeric). The row's count uses the same list, so it matches the rows. Skill ids that differ only in
  case stay as separate rows.
- No new copy.

## Keyboard access

In Chromium, Radix initially focused "Find more skills" and cycled Tab and Shift+Tab back to that button.
Page Down and End left the list at the top, so keyboard users could only read the first few skills.
The list now has a single tab stop and uses the trigger's localized label and count. Radix focuses the
list on open, Chromium handles scrolling, Tab reaches the enabled action, and Escape returns to the trigger.
The browser proof checks focus return, reopening with Enter, scrolling to the end and tabbing to the action.
An additional 1024×360 check measured a 184px list with 28px rows. Page Down moved 161px and End reached
3232px while the action stayed in place.

## Sibling audit

`apps/desktop/src/matrix/**` was searched for a flex column with a max height that scrolls and holds truncated or
`overflow-hidden` children without `shrink-0`. Only this list had that pattern. The other max-height scrollers use
`grid` or block layout, which never shrinks rows: the team-space pickers, the contacts and directory lists, and the
Google work cards. The drive column rows and the model-picker rail buttons are flex children that are already
`shrink-0`.

## Verification

- `skills-popover.test.tsx`: 122 skills render as 122 rows once each, in reading order. The list is not a flex column,
  every row has a fixed height, and "Find more skills" is outside the scroller. A unit test covers dedupe and numeric
  sort.
- `skills-popover.browser-proof.mjs` checks the real component in Chromium. It runs on the playground with the new
  `?skills=many` fixture (122 skills, unsorted, plus one repeat), in light 1280×860, dark 1280×860 and light 1024×520.
  The fix passes everywhere: 122 rows at 28px, the list is 256px tall over 3416px of content, a wheel over the list
  reaches the end without moving the card, and the popover stays open. "Find more skills" (32px) stays inside the
  window below the list. Run against the `origin/main` component, the same proof fails: 123 rows (the repeat), every
  one 12px.
- The dev playground does not mount at `origin/main`: `shared/browser/update-restore.ts` → `policy.ts` imports
  `node:net`, and Vite's browser stub throws. The proof stubs only that module through Playwright routing. This is a
  pre-existing dev-only issue, left for a separate fix.
