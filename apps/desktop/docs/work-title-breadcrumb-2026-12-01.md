# Work: the thread's name in the title bar (2026-12-01)

Owner, 2026-12-01: drop the redundant "Work" from Work's title bar (the Work · Code switch already says it)
and move the view's "No project / Untitled" line up into the title bar. Round 2, verbatim: "we're keeping the
atum mark and name the same across all screens though right - the no project/ untitled line should be aligned
to main panel - like how the agent name and avatar is on Chats main panel?"

## What changed

- The Work view (atum-work, `feat/work-titlebar-panels`) reports the open thread on its existing sidebar report
  (`thread: { title, repo?, branch? }`, null when none is open). `parseWorkSidebar` / `parseWorkOpenThread`
  (`shared/matrix-work.ts`) accept it; anything malformed names no thread.
- The sidecar preload sets `window.atumWork.hostsThreadTitle`, so the view drops its own breadcrumb row.
- `WorkTitle` (`src/app/work/work-band.tsx`) renders "project / thread" (the branch rides the tooltip). With no
  thread named, "Work" stays as an `sr-only` heading for assistive tech.
- The Atum mark and name are untouched: they stay in the leading cluster (`AtumWindowControlsSurface`), as on
  every screen.

## Alignment: the same rule as Chats / Team space

Chats names the agent one header inset (`ps-3`, 0.75rem) inside its main card, because the main column starts at
the card. Team space, whose sidebar is drawn inside the main column, already reproduced that with a rule on the
header's first child (the leading cluster): it spans the sidebar plus the panel gap, ends one inset inside the
sidebar's edge, and so the page's name starts one inset inside the card.

Work now uses that same rule. `src/styles.css` has one rule for both, keyed on `--atum-left-panel-edge`:

- Team space sets it from `--atum-team-roster`.
- Work sets it from `--atum-work-roster-edge`, the thread list's right edge the view reports (the view paints the
  thread card one `--atum-panel-gap`, 8px, past that edge).

Before, Work's rule (`min-width: edge - 1.5rem`) put "Work" at the list's edge, over the gap. Now the breadcrumb
starts at `edge + gap + 0.75rem`, over the thread's card, as Chats does. The ← → arrows stay where they were (one
inset inside the list's edge). With the view's list hidden, the view reports no edge, the rule does not apply, and
the breadcrumb follows the leading cluster, as Chats' name does when its roster is hidden.

## Verification

- `npx vitest run src/app/work shared/matrix-work src/matrix/agent-title-place.test.tsx electron/work`, and the
  title-band suites (`work-screen`, `titlebar-consistency`, `shell`): all pass. A new test renders Work with the
  real leading cluster and checks the Atum mark stays in it and the thread's name follows it, with the list edge
  on the section.
- `npm run typecheck`, `npm run lint` (0 errors).
- jsdom does not lay out CSS, so the pixel alignment was reviewed on a mockup with the owner, not asserted in a
  test.
