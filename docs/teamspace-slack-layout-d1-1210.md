# Team Space Slack layout for the bot DM and company "You" notes (D1)

Date: 2026-12-10 · `REQ-TEAMSPACE-SLACK-UX-NAMED-BOT-01`, Wave 0 slice D1 (Desktop). Locked plan:
Rev 4, §2 RC1, §3.1–3.2, §5.3.

**Contract churn: none. Authority churn: none.** This slice changes presentation only.

## Root cause (RC1)

Message rows chose the flat Slack row with `isTeamSpaceRoom`, which includes the company bot DM.
The chat container (`data-team-space-layout`, which turns on `team-space/slack-layout.css`) used
only `companyChannel || companyConversation`. So the bot DM got Slack rows inside the personal-chat
container: a narrow column, a thin composer, and your own message headers pushed right while the
text stayed left. The grey "cards" were the mention tint wrapped around a day divider that was
drawn inside the row.

## What changed

- **One presentation predicate.** `teamSpacePresentation(room, snapshot)`
  (`shared/matrix-company-channel-room.ts`) returns true for a company channel, a company
  conversation, a company bot DM claim, or this account's company-scoped "You" notes room. Notes
  rooms count only when `matrixNotesSelfCompanyId` finds them in a company scope, so a room that is
  merely typed as notes doesn't count. The personal "You" notes and all Personal Chats stay out.
- **Rows and container share it.** Both `ConversationActions` providers pass `teamSpaceLayout`.
  The row's `flat` reads it. The container's `data-team-space-layout` and typing-sender display
  read the same value. Threads, Saved, pins, company lookups, the transcript admission gate, and
  the bot's name and face keep their existing verified checks. A claim alone still mounts no
  transcript (`companyChannelContentAuthorized`, the workspace's `channelContentVerified`).
- **Dividers are their own rows.** In Team Space the day and "New messages" lines render as
  full-bleed sibling rows before the message (`data-team-space-divider-row`), outside its hover
  and mention tint. Bubble chats keep them inside the row, unchanged.
- **Mention tint follows Slack.** Team Space tints a mention of you only in a channel or a group
  DM (`teamSpaceMentionTint`: a channel, or a company conversation with more than two joined
  members). Company DMs, the bot DM and notes get no tint. Bubble chats are unchanged.
- **Composer is pane − 40 px.** The Team Space composer root now accounts for the base 5 px grab
  padding on each side (`calc(100% - 2.5rem + 10px)`), so the visible box sits on Slack's 20 px
  gutters.

## Verification

- `src/matrix/team-space/team-space-slack-layout.test.tsx`: 28 tests, 9 of them new. They mount
  the full window for the verified bot DM and the company "You" notes at 1440 px and 900 px. They
  check the container opt-in, the composer inside it, the flat 60/20 px gutters for your messages
  and others', your header in the flat run, dividers outside every message row, and no mention
  tint. They also cover a channel mention keeping a full-width tint with its day line outside, an
  unverified claim (layout from the predicate, content gate intact), a Personal chat in bubble
  layout, the CSS contract, and the predicate truth table.
- `app.test.tsx` plus the channel-room, channel-chrome and company-threads suites show the same
  109 failures with and without this change (the same set of names). The failures are
  environmental: a temporary dependency link farm causes "getSnapshot should be cached".
- The client boundary check passes and `git diff --check` is clean. The renderer typecheck reports
  no errors in touched files. ESLint could not run locally because `typescript-eslint` isn't
  installed in the shared store.

## Follow-ups (not in this slice)

- D2 brings the company bot's verified name and face (`company-bot-identity`) and the DM intro.
- M1 is the matching iOS slice (`chatFlatRuns` for `.privateCos` and `.notesSelf`).
