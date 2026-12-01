# Team Space wave 1 · desktop messages and attention (1 December 2026)

Stream C-desktop of wave 1 of the Team Space and Mattermost parity programme. Owner direction (2026-12-01): "follow Mattermost extremely closely ... All features, all behaviors need to be parity." The gap numbers come from the 2026-12-01 Team Space and Mattermost audit, gaps 4, 5, 6, 8 and 12. This work is client-side only and uses Matrix primitives. Server needs are listed at the end. None of them were built here.

Branch `feat/team-space-w1-desktop` (from `origin/main` 1675822c). Nothing has been pushed.

## 4 · Broadcast mentions (audit gap 8, rows 25 and 64)

Mattermost reference: `webapp/channels/src/components/advanced_text_editor/use_submit.tsx` (`specialMentionsInText`, `NOTIFY_ALL_MEMBERS`), `webapp/channels/src/components/notify_confirm_modal.tsx`, `server/channels/app/mention_keywords.go` (`AddUser`: `@here` only for `StatusOnline`), docs `end-user-guide/collaborate/mention-people.rst`.

- **`@all`** is an alias of `@channel`. Both send the standard `m.mentions.room` and render as the same channel-wide pill. See `matrixBroadcastMentions` and `ROOM_TOKENS` in `apps/desktop/src/matrix/matrix-mentions.ts`.
- **`@here`** reaches only people who are online now. Matrix has no online-only audience, so at send time the sender's client puts the ids of online members into the standard `m.mentions.user_ids` (at most 100). Every client and the push gateway already honour that field. Members who are away, offline or in Do not disturb are left out, the same cohort Mattermost's server uses. When `@channel` or `@all` is in the same message, `@here` adds nobody. See `matrixHereMentionUserIds` and `matrixPresenceOnline` (`presence-store.ts`).
- **Who may broadcast.** All three special mentions use the existing role gate (`mentionRoom`: the channel owner or a company owner/admin, plus Matrix room-notification power). Mattermost grants `use_channel_mentions` to every member by default. Atum's narrower gate is an earlier decision and is kept.
- **Large-audience confirmation.** This uses Mattermost's threshold exactly: `channelMembersCount > NOTIFY_ALL_MEMBERS (5)`, counting the sender, for any special mention. The old Atum threshold of 20 is gone. `@here` alone gets Mattermost's "up to N people" wording. See `matrixBroadcastNeedsConfirmation` and `matrixBroadcastConfirmationKind`.
- **Autocomplete.** The `@` menu offers `@all`, `@channel` and `@here` in Mattermost's order, each with its own hint (`team-space/mention-menu.tsx`).

## 3 · Per-channel notifications (audit gap 4, rows 20, 21, 26 and 43)

Mattermost reference: docs `end-user-guide/preferences/manage-your-channel-specific-notifications.rst` (Mute), `server/public/model/user.go` (`SetDefaultNotifications`: desktop defaults to `mention`), and `channel_notifications_modal` (levels All, Mentions and Nothing).

- **Mute is its own switch.** The company channel menu now shows Mattermost's "Mute channel / Unmute channel" item next to the Notifications level. The switch uses Matrix's own mute: an override with no actions, through the existing `mute` command. Muted channels and conversations are greyed out and never shown bold for ordinary messages. A **direct** mention still badges them. Matrix's mute removes the server highlight count, so `matrixMutedDirectMentions` (`room-preview.ts`) counts mentions after the account's own receipt, within the loaded 200-event tail. Channel-wide mentions and `@here` are ignored there, as Mattermost ignores them by default in a muted channel. Muting never touches read state: no receipt is sent, and the unread state stays as it was.
- **Levels follow Mattermost: Default, All, Mentions, Nothing** (`MatrixCompanyChannelNotificationMenu`, `notification-level-menu.tsx`).
  - Default, All and Mentions are the room's Matrix push rule. They apply on every device, phone included, and drive both counts and alerts.
  - Nothing is Mattermost's desktop "Nothing": no desktop alerts, while unread and mention badges still count. It resets the push rule to default, then stores the per-channel presentation level `nothing`, which `watchMatrixNotifications` already honours while the push rule is at its default. **Decision:** this reuses the per-channel presentation level that `chat-parity-notifications-1127.md` described as legacy. It is now a live desktop-only level, deliberately. Picking any other level still retires it.
- **Do not disturb.** Effective DND (status DND or quiet hours) already suppresses every Team Space desktop alert in `electron/matrix/notifications.ts`, and counts are unaffected. This was verified as unchanged, and no new code was needed.

Intentional behaviour change: a muted channel no longer shows a quiet activity dot (`company-chrome.ts`, the `companyRoomBadge` test). Mattermost shows no weight for ordinary messages in a muted channel.

## 2 · Mark as unread at a specific message (audit gap 5, row 48)

Mattermost reference: docs `end-user-guide/collaborate/mark-messages-unread.rst`, server `api4/post.go` (`setPostUnread`), and the post dot menu "Mark as Unread".

- **Where it is.** A Team Space message in the channel itself (not a thread reply, not a local echo) has "Mark as unread" in its "…" and right-click menus (`onMarkUnread`, `message-actions.tsx` / `app.tsx`).
- **What it writes.** `markUnreadFrom` stores a private return point in room account data, `io.atum.unread_from.v1 = { v: 1, event_id }`, then sets the standard `m.marked_unread`. **No receipt is sent or rewound**, so what other people see this account has read is unchanged. See `markMatrixRoomUnreadFrom` in `message-commands.ts`.
- **Returning to it.** The SDK freezes the point with the fully-read marker once per room visit (`unreadFromEventId` in the snapshot), so opening the room on any of the person's devices puts the "New messages" line at that message. `matrixFirstUnreadMessageId` gives the point precedence, and the chosen message itself counts as the first unread one, as in Mattermost. If the point is older than the loaded window, the room pages back through the same bounded scrollback that search and pins use (the new history-reveal owner `unread`, which gives up quietly). Marking a message in the open room moves the line there at once.
- **Clearing.** Opening the room clears the unread mark (existing behaviour), and the point is cleared with it. Mark as read and a plain "Mark as unread" also drop any old point, and the point counts only while `m.marked_unread` is set.
- **Known difference.** Mattermost keeps a channel unread until you switch channels and come back. Here, as before, the mark also clears when the window loses and regains focus while the channel is on screen (`attend` fires on focus changes).

## Verification so far

`npx vitest run` passes on `matrix-mentions.test.tsx`, `presence-store.test.ts`, `room-preview.test.ts`, `company-chrome.test.ts` and `team-space-daily.test.tsx`. `tsc -p tsconfig.json --noEmit` is clean, and eslint reports no errors on the changed files.
