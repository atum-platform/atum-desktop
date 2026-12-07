# No quiet gray dot for an assistant's silent work (2026-12-07)

`REQ-AGENT-GRAY-DOT-REMOVE-01`. Owner, 2026-12-07 08:38 ICT: "I see we still have the little gray
dot appear randomly on agent roster row, I'm guessing indicating that the monitoring routine is
running? we probably don't want that, feels odd. And seems like a gray dot on an agent triggers
notification nudge on the chat icon on side rail as if there's an actual new message. Should we
just remove that altogether?"

## What the dot was

Not a "routine is running" indicator. It was the Element-style **quiet activity** badge
(`{ kind: 'dot', tone: 'activity' }` from `matrixRosterBadge`): a message in one of the assistant's
chats that did not notify, either an unread the push rules didn't count or any message in a muted
chat. Routines and background turns post exactly such messages, so the dot came and went with
them. The side-rail Chat badge (`matrixChatRailBadge`) turned any non-count badge into its ink
`new` dot, so the same silent message also nudged the rail.

## Behaviour now

| Source | Assistant roster row | Rail Chat icon |
| --- | --- | --- |
| Mention / keyword | mention badge | red waiting count |
| Notifying unread | count badge | red waiting count |
| "Mark as unread" | marked dot | ink `new` dot |
| Silent / muted-chat activity | **nothing** | **nothing** |

People's chats, groups and app-bot rows are unchanged: a person's muted chat still shows its
quiet dot and still nudges the rail. Team Space (`companyRoomsBadge`) is unchanged and still
sums with `matrixAgentCounts`.

## Code

- `src/matrix/roster-preview.ts`: `matrixAgentRosterBadge(rooms)` (the agent row's badge) and
  `withoutQuietActivity(badge)`; `matrixAgentCounts` and `matrixRosterBadge` untouched.
- `src/matrix/roster-conversations.tsx`: the agent row uses `matrixAgentRosterBadge`.
- `src/matrix/rail-badges.ts`: for `room.assistant || room.agentPrincipal`, the room's badge goes
  through `withoutQuietActivity` before it counts toward the rail.

Left as they were, on purpose: the roster's Unread filter and the agent row's "open the chat
holding unread messages" choice still read `matrixRoomHasUnread` (which includes quiet activity).
Neither draws a dot or nudges.

## Verification

Vitest (`roster-preview`, `rail-badges`, `roster-conversations`): 122 passed. The three new
regressions fail when `withoutQuietActivity` is made a no-op. `npm run typecheck` and
`npm run build` (including `matrix-composition-evidence`) pass under Node 22.
