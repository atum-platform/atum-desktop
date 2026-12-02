# Roster rows show the last message's time (2026-12-03)

Owner, 2026-12-03: "yes", bring back the last-message time on chat rows, iMessage/Telegram style.
Every roster row (people, groups, app bots and assistants) shows when its latest message was sent
at the top right of the row.

![Assistant rows with time, badge and place icon](roster-row-time-2026-12-03.png)

## Format

`matrixRosterTime(at, locale, now)` in `src/matrix/message-time.ts`, in the window's language:

| When | en | vi |
| --- | --- | --- |
| Today | `2:32 PM` | `14:32` |
| Earlier, within the last six days | `Mon` | `Thứ 2` |
| A week or more, this year | `11/26` | `26/11` |
| Another year | `11/3/25` | `3/11/25` |

A timestamp from a clock ahead of ours shows its clock instead of a future date. The roster's
existing minute clock (`useMinuteClock`) re-renders rows, so "14:32" becomes "Thu" once the day
turns. The element is a `<time dateTime=…>` in the Kit label size, `--atum-ink-muted`, tabular
figures, one line, never truncated (the name truncates before it).

## When there is no time

- A chat with no messages (no `room.preview`).
- A stand-in second line that is no one's message: the Founder's "Atum founder", a company
  channel's company, a person's @handle before anyone wrote or while searching, an app bot's
  "not up" state or its pending line. The time dates the latest message, so it shows only while
  that message is the line under the name.
- An assistant at work: Atum's atom takes the time's place (as before).

An assistant row keeps its time under a status line (Paused, waiting for a Mac): the row still
dates its chat, as Telegram dates a chat whatever its subtitle says.

## Layout decision

Telegram's pattern: **time top right, badge bottom right.**

- Line 1: name (+ verification mark) … time (or the working atom).
- Line 2: preview … badge (or invited pill, muted bell) … place icon (assistants only).

Before this change an assistant row with a place lifted its badge up beside the name so the place
icon could sit under it (fb6f474a, owner 2026-11-29). With the time now holding line 1's right edge,
the badge moves back down to line 2, just left of the place icon, and every row type uses the same
two lines. The place icon keeps its fixed one-badge-wide slot at the far bottom right, so the icons
of all assistants share one right edge, and the time's right edge lines up with it. Putting the
badge after the time on line 1 was rejected: it pushes the time inward on unread rows only, so times
stop lining up down the list.

`scripts/roster-place-shots.mjs` checks this layout on the `agent-place-fixture.html` playground
(light/dark, 1280/1440): preview ends before the icon, badge before the icon on the same line,
time on the name line at the icon's right edge. The fixture's rows now carry realistic times
(minutes ago, this morning, yesterday, this week, a fortnight ago, and one empty row).

## Verification

- `npx vitest run src/matrix/message-time.test.ts src/matrix/roster-conversations.test.tsx`
  (formatter today/week/older in en and vi, future clock, no time; rows: people and assistant rows
  show the clock, an empty chat none, the Founder's stand-in none, the atom replaces the time).
- `npx vitest run src/matrix/agent-place-icon.test.tsx`: the assistant row's second line reads
  preview, badge, place icon (the badge sits right before the icon slot, which stays last; the preview
  still truncates). This test used to expect the place right after the preview with the badge beside
  the name (fb6f474a); it now asserts the layout above.
- `npm run typecheck`, eslint on the changed files.
- `node scripts/roster-place-shots.mjs` against Vite: all layout checks pass.
