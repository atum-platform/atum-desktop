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

## 1 · Reply opens the thread, and the Threads inbox catches up (audit gap 6, rows 22 and 23)

Mattermost reference: docs `end-user-guide/collaborate/organize-conversations.rst` (Collapsed Reply Threads: auto-follow when you start a thread, reply in it, or are mentioned; Threads lists the threads you follow, with an Unreads filter) and `reply-to-messages.rst`. Server reference: `server/channels/app/notification.go` (an explicit unfollow is respected until the next mention).

- **Reply opens the thread.** In a Team Space channel or company conversation, the hover Reply on a channel message opens that message's thread pane. There is one Reply control, as in Mattermost, instead of a quote-reply next to a separate thread button. Inside the thread pane, and outside Team Space, Reply keeps the quoting reply it had. Existing quoted history is untouched. See `teamSpaceReplyActions` in `team-space/reply-target.ts`. The parent already stays in the channel with its reply count, last-reply time and participant faces (`TeamSpaceThreadSummary`), so that part is unchanged.
- **Auto-follow.** Starting a thread (being the root's sender) now follows it, alongside the existing participation and mention rules. An explicit unfollow in `io.atum.thread_attention.v1` still wins (`projectMatrixThreads`, `threads.ts`).
- **Threads inbox (`company-threads.tsx`).**
  - It opens on **Following**, Mattermost's "All your threads". **Unread** now means unread *followed* threads. **Recent** (every known thread) stays as the last tab, as an extension.
  - A thread that mentions you shows its mention count as a number. Otherwise an unread thread shows a dot.
  - The sidebar Threads entry counts followed threads only (`companyThreadsAttention`).
- **Older threads.** "Load older threads" uses the standard Matrix `/threads` list for each authorized room of the company. The first request loads the room's thread list (`room.fetchRoomThreads()`), and later requests page it backwards (`client.paginateEventTimeline`). This is the new `companyThreadsMore` command, which answers `{ hasMore }`. The renderer sends only the room ids its company directory admits, and the SDK re-checks that each room is a joined Team Space room (`loadOlderMatrixThreads`). The merged projection is still capped at 200 newest threads (`MATRIX_COMPANY_THREADS_MAX`).
- **Read state across devices.** This is unchanged and already standard: reading a thread sends a private threaded receipt (`readMatrixThread`), so the homeserver's per-thread unread and highlight counts settle on every device. Follow and unfollow sync through room account data.

## 5 · Recent mentions reach back through the whole history (audit gap 12, row 27)

Mattermost reference: docs `end-user-guide/collaborate/mention-people.rst` ("Recent mentions": collected mentions that open the original post).

- Activity › Mentions keeps the synced tail it already had, which updates live. Once that tail is shown, **"Load older mentions"** asks the SDK for the homeserver's own record of this account's highlights, Matrix `GET /notifications?only=highlight`. That record covers the whole history, not only what this device has synced. The new command is `companyMentions`, which answers a `MatrixCompanyMentionsPage` (see `matrixCompanyMentionsPage` in `company-mentions.ts`). The push rules this account already has decide what counts as a mention, including sender power for `@room`.
- **Company scope.**
  - The SDK keeps a notification only when its room is joined and bound to the selected company in the projection the last snapshot published (the same one the sidebar uses).
  - The renderer re-filters by company and by the live directory (`authorizedCompanyActivity`), and the reply crossing the bridge is parsed strictly (`parseMatrixCompanyMentionsPage`).
  - One click reads through up to three server pages that hold no new mention of this company.
- **Redactions.** A message the server reports as redacted is left out, and so is one this device already holds as redacted (the local copy wins). An older row reflects the server's view when its page was read. Opening it shows the message as it is now.
- **Exact message.** Opening a row goes through the existing `openCompanyActivity` path to the message itself, or into its thread when it has one. If the message is older than the loaded window, the transcript pages back to it.

## Team Space avatars follow Slack: squircles (owner, 2026-12-01)

The owner said: "teamspace should pretty much go the same UI as slack. So for example, the avatars - let's make them squircle, not circle, just like slack ... same squircle we already have on the app". Inside the company workspace (`[data-matrix-company-workspace]`), every face, people and assistants included, now wears the existing Kit app-icon squircle (`--ak-appicon-mask`, the same mask as `data-face='app'`). The rule covers the presence-dot notch, and the round ring in overlapped stacks is dropped (`styles.css`). Personal chats keep circles. This is a CSS-only change, and jsdom cannot render masks, so it needs a visual check in the built app. Faces drawn in portals outside the workspace section, such as some popovers, may still be round. Standing direction: behaviour follows Mattermost, and visual layout follows Slack where the two differ.

## Server needs (not built; for the platform authority stream)

- **Delivery acceptance (gap 4).** Push-gateway delivery for All, Mentions, Mute and DND needs a two-account, two-device check in a disposable environment, with alerts verified separately from counts. The desktop's "Nothing" level is desktop-only, so the phone follows the push rule until mobile reads the same per-channel presentation level.
- **`@here` audience.** It is computed on the sender's client from Matrix presence, which is display-only. A server-side cohort (Mattermost's `StatusOnline` keyword list) would need an Atum push-rule extension or an appservice. That is not needed for parity on the current trust model, but it is listed.
- **Broadcast permission.** Mattermost lets every member use channel mentions by default (`use_channel_mentions`). Atum keeps them for the channel owner and company owner/admin. If the owner wants Mattermost's default, platform authority must change `mentionRoom` and the room's `notifications.room` power level together.
- **Older mentions in encrypted company rooms.** `/notifications` cannot evaluate mentions inside encrypted events. Team Space channels are plain today, so this is not an issue now.

## Verification

Run from `apps/desktop`, with `node_modules` symlinked to the shared-deps checkout. That checkout's lockfile differs from `origin/main` only by the 0.20.56→0.20.57 version bump and a react-router-dom patch.

| Check | Result |
| --- | --- |
| `npx vitest run src/matrix electron/matrix/ipc-policy.test.ts shared` | 8426 passed, 1 skipped, 2 failed. Neither failure is from this change. `shared/setup-methods.test.ts` needs Python `dotenv`, which this worktree's interpreter lacks. `app.test.tsx` "opens the one phone sheet…" fails under full-suite load and passes on its own. |
| Focused files: mentions, presence, room preview, company chrome, Team Space daily/channels/threads, read marker, message commands/actions, threads, company threads, activity, company mentions, reply target, ipc-policy, workspace | pass |
| `tsc -p . --noEmit`, `tsc -p tsconfig.electron.json --noEmit`, `tsc -p tsconfig.consumer-browser.json --noEmit`, `npm run check:boundary` | clean |
| eslint on changed files | no new errors. `shared/matrix.ts` has one pre-existing `import()` type error that is also on `origin/main`. |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS (exit 0, checked directly) |

Not verified here: installed-app visuals (squircles, greyed muted rows), real push or alert delivery across two devices, and a live homeserver for `/threads` and `/notifications`. All of these belong to the acceptance stream.
