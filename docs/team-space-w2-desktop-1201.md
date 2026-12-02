# Team Space wave 2 · desktop sidebar, search, drafts, scheduling and reactions (1 December 2026)

Wave 2 of the Team Space and Mattermost parity programme, desktop stream. Owner direction (2026-12-01): "All features, all behaviors need to be parity". Behaviour follows Mattermost, visuals follow Slack, and people avatars in Team Space are squircles. The gap numbers come from the 2026-12-01 Team Space and Mattermost audit: gaps 7, 10, 11, 13 and 14, plus the reaction picker (row 28), slash shortcuts (row 45) and bookmarks (row 60) from the remaining backlog. Gap 15 (moderation and granular grants) needs a server-owned review role first, so this stream did not build it. See "Platform dependencies" below.

Branch `feat/team-space-w2-desktop`, stacked on `feat/team-space-w1-desktop` at 97c258c4. Nothing has been pushed.

## 1 · Custom sidebar categories (gap 10, rows 17, 18 and 66)

Mattermost reference: docs `end-user-guide/preferences/customize-your-channel-sidebar.rst`, webapp `components/sidebar/sidebar_category/sidebar_category_menu/index.tsx` (menu items, Mute is not offered on Direct Messages, Sort offers Manually only outside Direct Messages), `mark_as_read_menu_item.tsx` (it asks first when more than one channel would be read), and `sidebar_channel/sidebar_channel_menu`.

- **Storage.** Each person has one private Matrix account-data record per company. The event type is `com.atum.team_space.sidebar.<sha256(companyId)>`, the same opaque per-target convention drafts use, so no company id appears in the type. The record holds the categories in order, with each one's sorting, mute, collapse and rooms, plus the Direct Messages "Show" limit. The record is keyed by Matrix room id, which the phone already knows, so the mobile client can read the same record. The schema, strict parser and pure changes live in `shared/matrix-team-space-sidebar.ts`.
- **Writes never overwrite another device's change.** The renderer sends one change (`teamSpaceSidebar` command), not a whole record. The SDK (`src/matrix/team-space-categories.ts`) reads the record the server holds, applies the change, writes it, and confirms it by reading it back. The renderer shows the change at once and lets the synced record replace it. A record that a newer client wrote and this one cannot read is never overwritten.
- **Behaviour, as in Mattermost:**
  - The default sidebar is Favorites, Channels (A–Z, with #general first as before) and Direct Messages (most recent first). Favorites shows only when it has something in it.
  - **Create category** comes from any category's "…" menu, or from a row's **Move to › New category**. A new category goes to the top.
  - **Rename** and **Delete** apply to custom categories only. Delete asks first. Its channels and DMs return to Channels or Direct Messages, and membership never changes.
  - **Move to** is in each row's "…" menu, with a check beside the current category. Rows can also be dragged onto a category heading (to file them at the end) or onto another row (to place them above it). A drop in front of a row turns the category to Manually, as Mattermost does. A channel never lands in Direct Messages, and a DM never lands in Channels.
  - `m.favourite` stays the source of Favorites. Moving a room into Favorites sets the tag, moving it out clears it, and a favourite set on the phone or in the channel menu appears in Favorites wherever it was filed.
  - **Sort** offers Alphabetically, Recent activity and Manually. Direct Messages offers only the first two. Manual order puts rooms not yet placed at the top.
  - **Mute category** applies the existing per-room mute to every room in the category. A room moved into a muted category is muted, and a room moved out of one into an unmuted category is unmuted (Mattermost's rule). The section draws at reduced opacity. Direct Messages cannot be muted.
  - **Mark category as read** appears when something in the category is unread. It asks first when more than one conversation would be read. It uses the existing private Mark as read path (`markMatrixRoomUnread(…, false)`) through a new `companyMarkRead` command, which reads only joined Team Space rooms.
  - **Collapse** is saved on the account. A collapsed category keeps its unread rows and the open room visible.
  - **Show** (Direct Messages) offers All, 10, 15, 20 or 40. Unread and open conversations always show.
  - **Move category up / down** is available in the menu. Mattermost reorders by dragging; the menu is the keyboard-reachable form.
  - Rows also offer Mattermost's **Mark as read** (when unread), **Favorite** and **Mute**.
- **Wiring.** `team-space/sidebar-categories.tsx` provides the hook (`useTeamSpaceCategories`), the menus, the name dialog and the section for Favorites and custom categories. Channels and Direct Messages keep their own components, which now take the category's chrome (`categorized` prop). `company-workspace.tsx` renders one keyed list in the person's order. Before channel admission arrives, it renders the same list with only the default sections, so nothing remounts and no click is lost when the directory loads.
- **Visuals (Slack).** The category "…" appears on hover or focus beside the heading. The row "…" takes the badge's place on hover. A drop target is shown as a 2px accent line.

Not done: multi-select dragging (Ctrl/⌘/Shift), and Mattermost's optional "Group unread channels separately" setting.

## 2 · Search (gaps 7 and 11, rows 38–40)

Mattermost reference: docs `end-user-guide/collaborate/search-for-messages.rst`, and server `public/model/search_params.go` (`GetAfterDateMillis` starts the next day, `GetBeforeDateMillis` ends the previous day).

- **Grammar** (`shared/matrix-company-search-query.ts`):
  - `on:YYYY-MM-DD` matches that local day.
  - `after:` is now **exclusive** of its day and starts the next day, as in Mattermost. It was inclusive before, which is an intentional behaviour change; the tests were updated with the reason. `before:` was already exclusive.
  - Exclusions: `-word`, `-"phrase"`, `-in:#channel` and `-from:@person` / `-from:me`, any number of each.
  - Wildcards: `rea*` matches words that begin with `rea`. A leading or middle `*` is refused, as in Mattermost.
  - The older Atum forms still work: `from:@handle`, `from:me` and `in:#channel`.
- **SDK** (`company-message-search.ts`): `-in:` removes those rooms from the target set. `-from:` becomes Matrix `not_senders` on `/search` and is also filtered in the answer. Searches that only exclude use loaded history, as other filter-only queries already do.
- **Search box** (`team-space/company-search.tsx`):
  - The empty box offers recent searches, then the modifiers.
  - `from:` suggests company people by handle and name. `in:` suggests channels. A hyphen offers `-from:` and `-in:`.
  - The box is an ARIA combobox: arrow keys move through suggestions, and Enter or Tab picks one.
  - Recent searches (5, newest first, per account and company) can each be removed.
  - The Messages and Files tabs, the file-type filter and jump-to-message already existed and are unchanged.
- **Recent searches stay on this device** (`team-space/recent-searches.ts`, localStorage). They are a convenience and never leave the Mac. Mattermost syncs them as a preference. Syncing them would need one more account-data record, which is listed as a follow-up.
- **Server.** Superseded by the Wave 2 contract: see "Rebase onto wave 1 round 2" below. Where the Shell advertises message or file search, those tabs search there; otherwise Matrix `/search` over the joined rooms main authorizes carries on. The box and grammar are unchanged.

## 3 · Drafts (gap 13, row 49)

Mattermost reference: webapp `components/drafts/*` and docs `send-messages.rst` ("Draft messages").

What already existed: account-data drafts per room and thread, synced across devices, cleared on send, and hidden once the directory withdraws the room (`authorizedCompanyDrafts` plus the purge of inaccessible drafts).

Added:
- Mattermost's row actions: **Delete draft** (it asks first, then clears the record on every device), **Edit** (opens the room or thread), **Send now** (the same `send` command as the composer, then the draft is cleared), and **Schedule** where scheduled posts exist.
- The Drafts sidebar row shows the count.

## 4 · Scheduled posts (gap 14, row 50), capability-gated

Mattermost reference: `api/v4/source/scheduled_post.yaml`, `server/public/model/scheduled_post.go` (error codes), webapp `send_button/send_post_options/core_menu_options.tsx` (quick times), `drafts/scheduled_post_list/*` and `edit_scheduled_post/*`.

- **Contract.** Now the Shell's `C/scheduled-posts` (Wave 2, wire 1.13); see "Rebase onto wave 1 round 2" below. Every scheduling surface shows only while the Shell advertises `scheduledPosts`.
- **Composer.** Slack and Mattermost's split Send: an arrow beside Send in Team Space rooms. Its quick times follow `core_menu_options.tsx` exactly: Sunday offers tomorrow; Monday offers tomorrow and next Monday; Friday and Saturday offer Monday; Tuesday to Thursday offer tomorrow and Monday. All are at 9:00 local time. **Choose a custom time** opens a date and time dialog that refuses past times. Scheduling clears the box and the draft.
- **Drafts view.** Drafts and Scheduled tabs, with counts. Each scheduled post shows its destination and "Send on …", or the reason it failed (Mattermost's error codes, worded). Its actions are Edit (inline), Reschedule, Copy text, Send now (it asks first) and Delete (it asks first). A failed post can't be rescheduled or sent now, as in Mattermost. A post whose room the directory no longer admits is not shown.

## 5 · Full reaction picker (row 28) and slash commands (row 45)

**Reaction picker** (`emoji.ts`, `emoji-picker.tsx`, `emoji-data.ts`):
- The quick reactions gain Slack's "add reaction" button, which opens the full picker.
- The picker has search by CLDR name and familiar shortcodes (`:+1:`, `thumbsup`, `tada`, `white_check_mark`, …), Recently used, the nine standard groups with a jump bar, a skin tone that applies everywhere, a name preview, and arrow-key and Enter navigation in results. A reaction already given shows pressed, and picking it again takes it back.
- The data is generated from Unicode's `emoji-test.txt` 16.0 (Unicode License v3) by `apps/desktop/scripts/generate-emoji-data.py`. It holds 1,870 emoji up to E15.0, so every supported system draws them, and 202 of them take skin tones. It is about 40 KB and loads on first open. No dependency was added.
- Recent emoji and the skin tone are kept on this device. Mattermost and Element sync them; a follow-up could use Element's `io.element.recent_emoji` account data.
- Skin tones apply to single-character emoji only. Multi-person ZWJ sequences show their default tone.

**Slash commands** (`team-space/slash-commands.ts`) are Mattermost's built-ins, Team Space only, each running a path the window already has:
- `/dnd` turns on Do not disturb, keeping the person's status emoji and words.
- `/online` ends Do not disturb.
- `/mute` toggles the room's mute.
- `/leave` opens the existing confirmed Leave channel, or hides a DM.
- `/join` opens Browse channels.
- `/header`, `/purpose` and `/rename` open channel details on that field, prefilled with the words typed. The person still presses Save, so the platform's generation-checked mutation stays the authority.
- `/search` opens the search pane with the words typed.
- `/msg` opens New message.
- `//text` sends `/text`. An unknown command keeps the text in the box and says so (Mattermost).
- Typing `/` offers the commands above the box.
- **`/away` and `/offline`** are read but not offered. They explain that availability follows the Mac, because main owns presence on purpose (`setOwnPresence` is "native lifecycle only: renderer commands cannot select another availability state"). A manual availability override would be an owner or platform decision.
- `/msg @person text` does not preselect the person or send the text, because the New message dialog has no preselection yet.

**Bookmarks (row 60): not built.** Channel bookmarks are shared channel state that every member sees. Team Space rooms are manager-owned, so members cannot write room state, and who may edit bookmarks is a permission decision. This needs the platform first (a bookmark list per channel, with an edit grant). Doing it in room state from the client would bypass that authority.

## Platform dependencies (used / stubbed)

| Need | Status here |
| --- | --- |
| Matrix account data, `/search`, read markers, `m.favourite`, room mute push rule | **Used.** Standard Matrix only. |
| Company directory and channel admission (existing 1.4/1.5 wires) | **Used** for every authorization filter: categories, drafts, scheduled posts and search targets. |
| Full-history message search and file search (gaps 7 and 11) | **Used when advertised:** `POST C/search` and `GET C/files/search` on wire 1.13. Matrix `/search` otherwise. |
| Scheduled posts (gap 14): durable delivery, edit, cancel, failure reasons | **Used when advertised:** `C/scheduled-posts` on wire 1.13. Hidden otherwise. |
| Channel bookmarks (row 60) | **Not built.** Needs a platform list and an edit grant. |
| Moderation and granular grants (gap 15) | **Not built.** Needs a server-owned reviewer role first. |
| Manual availability (`/away`, `/offline`) | **Not built.** Presence is main-owned by design. |
| Mobile reading the same category record | **Ready on this side.** The schema is keyed by room id. The mobile repo must read `com.atum.team_space.sidebar.*`. |

## Decisions

1. Categories are one account-data record per company, keyed by room id and changed through single operations applied to the stored record. Per-category records were rejected: category order needs one list, and Mattermost's own model is one ordered list per team.
2. `m.favourite` remains the source of Favorites (owner direction from wave 1 and the audit's Matrix-primitives table).
3. `after:` is exclusive (Mattermost's `search_params.go`). This is a behaviour change from earlier Atum and is noted in the tests.
4. Recent searches, recent emoji and skin tone are kept on this device. Syncing them is listed as a follow-up.
5. Scheduled posts are delivered by the server only. No local timer and no client-side delivery, because delivery must be durable and checked by the server. "Send now" reschedules the row to ten seconds from now, so the Shell's publisher sends it (review round 3). It used to cancel the row and then send it through the ordinary path, which could lose the message.
6. `/header`, `/purpose` and `/rename` open the prefilled details dialog rather than writing directly, so the platform's metadata mutation (with its generation check) stays the only write path.
7. `/away` and `/offline` respect main's ownership of presence.
8. The emoji data is generated in-repo from Unicode data. No new npm dependency was added, because the lockfile and supply-chain policy make that a larger change.

## Verification

Run from `apps/desktop`, with `node_modules` symlinked to the shared-deps checkout (no `npm ci`; the disk was low).

| Check | Result |
| --- | --- |
| New behaviour tests: `shared/matrix-team-space-sidebar.test.ts` (11), `src/matrix/team-space-categories.test.ts` (4), `team-space/team-space-categories.test.tsx` (7), `team-space/company-search.test.tsx` (4), `team-space/scheduled-posts.test.tsx` (7), `team-space/slash-commands.test.ts` (4), `emoji-picker.test.tsx` (4), plus additions to `company-search-query.test.ts`, `company-message-search.test.ts`, `ipc-policy.test.ts` and `channel-intro.test.tsx` | pass |
| `npx vitest run src/matrix electron/matrix/ipc-policy.test.ts shared` | 8471 passed, 1 skipped, 3 failed. None of the failures is from this change. `shared/setup-methods.test.ts` needs Python `dotenv`, which this interpreter lacks (also noted in wave 1). `presence-store.test.ts` "@here recipients" fails the same way on the wave 1 checkout. `app.test.tsx` "goes to the Nth company on ⌘⌥N…" fails under full-suite load and passes on its own. |
| `tsc -p . --noEmit`, `tsc -p tsconfig.electron.json --noEmit`, `tsc -p tsconfig.consumer-browser.json --noEmit`, `npm run check:boundary` | clean |
| `eslint --quiet` on every changed file | no errors from this change. `shared/matrix.ts` keeps its one `import()` type error, which is also on `origin/main`. |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS (exit 0, checked directly) |

Intentional test updates: the search input is now an ARIA combobox, so tests query `combobox` rather than `textbox`; `after:` is exclusive; and the Drafts row keeps "Drafts" as its accessible name next to the count.

Not verified here: installed-app visuals (hover menus, drag feedback, picker layout, squircles), real cross-device convergence of the category record, and any scheduled-post flow against a server, which does not exist yet.

## Rebase onto wave 1 round 2 (1 December 2026)

Wave 2 now sits on wave 1 round 2 (`feat/team-space-w1-desktop` at `ac32a6e1`): `git rebase --onto ac32a6e1 97c258c4`.

### Conflicts and how they were resolved

Both sides' behaviour is kept in each.

| File | Resolution |
| --- | --- |
| `electron/matrix/ipc-policy.ts` | Kept round 2's `companyThreadsMore` (company plus admitted room IDs through `companyRoomIds()`), and added wave 2's `teamSpaceSidebar`. `companyMarkRead` now takes the same shape as the other company reads: `companyId` plus the renderer's admitted room IDs. |
| `electron/matrix/ipc-policy.test.ts` | Kept round 2's scoped-read, `@here` and `roomMention` cases, and added the sidebar change case, plus `companyMarkRead` with and without a company. |
| `shared/matrix.ts` | Round 2's `companyMentions` (with `roomIds`) and `companyThreadsMore` (with `companyId`), plus wave 2's `teamSpaceSidebar` and the company-scoped `companyMarkRead`. |
| `src/matrix/team-space/channel-dialogs.tsx` | One union: round 2's `visibility` dialog, and wave 2's prefilled `details` fields (`purpose`, `topic`, `name` and `value`, used by `/header`, `/purpose` and `/rename`). |

The `slash-commands.test.ts` status stub was typed against `MatrixCustomStatus`, because round 2's presence types reject a bare `object`.

### Wave 2 inside Shell admission

Round 2 made the current Shell directory the only authority for what a Team Space room may show. Wave 2 follows it:

- **Categories.** Rows come only from the directory's ready rooms: no invitations, archived channels or hidden conversations, and nothing before the directories answer, whatever the stored record names. A group DM converted moments ago, still named by both directories, is one channel row (`teamSpaceCategoryEntries`, tested in `sidebar-category-entries.test.ts`). **Mark category as read** sends the company and the room IDs of those rows. The SDK reads only rooms this window still projects as that company's rooms.
- **Search.** Main already takes its targets from the Shell directory and re-reads it after the search (`main-company-search.ts`). Wave 1 round 2 did not change that, and the Shell path below keeps it.
- **Drafts.** The view and its count use `authorizedCompanyDrafts` over the admitted rooms. Each action re-checks `companyDraftFence` first.
- **Slash commands.** They run only in an open, admitted room's composer. `/join` opens Browse, the Shell directory's own list, and never a room directly. `/leave` and the metadata commands go through the existing workspace intents.
- **Scheduled posts.** Main places each row in the room that the current directory gives its target. It refuses to schedule into a room the directory does not admit, and does not list rows whose target the directory no longer admits.

### Contract alignment (Atum-Company-Wire 1.13)

Source: `atum-platform` `spec/team-space-authority/v1/wave2.md` and `apps/shell/src/lib/team-space-wave2.ts` (`ts-w2-platform`, `4a8f27faa`).

- **Transport.** `electron/matrix/company-team-space-wave2.ts` holds the routes, strict parsers and the scheduled-posts handler. `MatrixAccount.teamSpaceWave2` sends each call on the native domain grant, with one renewal on 401, as the other native families do. Message search also sends `X-Atum-Matrix-Authorization` with this session's Matrix token.
- **Capabilities.** Main reads `GET /team-space/capabilities` at most every five minutes. A 404 from an older Shell, a 503, or a malformed or failed read counts as advertising nothing for one minute. A feature that answers 404 or 503 on a first page clears the cache and falls back.
- **Message search.** When `messageSearch` is advertised, the Messages tab posts `{query, timeZone, limit, cursor}` to `C/search`. `from:me` is rewritten to the session's Matrix user ID, because the Shell has no `me`. Hits are kept to the directory's rooms, where target ID and room must match. The SDK then re-reads each hit with the new `companySearchHits` command, which gets the thread root, sender and time from the event itself and the text from the Shell's latest edit, so opening a result works as before. Shell cursors are marked `atum~…`, so a page always continues on the search that started it. Capabilities that changed between pages restart the search (`cancelled`).
- **File search.** When `fileSearch` is advertised and the query has words, the Files tab uses `GET C/files/search`. A v1 hit names its message. A v2 hit names only its file and audience, so it is mapped to the audience's directory room and found in loaded history by `io.atum.company_file.file_id`. A v2 hit outside loaded history is not shown, and the coverage is marked truncated.
- **Fallback.** Without the capability, or after a 404 or 503 on a first page, both tabs use Matrix `/search` exactly as before.
- **Scheduled posts.** The bridge is now `available`, `list`, `schedule`, `update` and `cancel` over `C/scheduled-posts`. Edits and cancels name the row's `revision`, and an edit sends the whole draft again. Rows carry `state` (`scheduled`, `sending` or `failed`). A `sending` row offers no actions. The Shell's failure reasons are shown in the Mattermost wording the list already has: `destination_unavailable` as channel not found, `posting_denied` as no permission, `thread_unavailable` as thread deleted, and `encrypted_room` or `expired` as unable to send. The body limit is 12,000, as on the Shell. "Send now" cancels at the read revision and then uses the ordinary `send`. A refused cancel, such as a row already being delivered, sends nothing. The renderer shows scheduling only once `available()` answers true (`team-space/scheduled-availability.ts`, a nanostore re-checked every five minutes).
- **Not used yet.** `channelModeration` (`H/moderation`) has no desktop surface in this round.

### Verification (rebase round)

Run from `apps/desktop`, with `node_modules` symlinked to shared-deps.

| Check | Result |
| --- | --- |
| `npx vitest run electron/matrix/ipc-policy.test.ts electron/matrix/main-company-search.test.ts electron/matrix/company-team-space-wave2.test.ts electron/matrix/company-team-space-wave1.test.ts shared/ src/matrix/team-space/ src/matrix/team-space-categories.test.ts src/matrix/emoji-picker.test.tsx src/matrix/company-search-query.test.ts src/matrix/company-message-search.test.ts src/matrix/company-workspace.test.tsx src/matrix/company-mentions.test.ts src/matrix/threads.test.ts` | 2180 passed, 1 skipped, 1 failed: `shared/setup-methods.test.ts`, because this interpreter lacks Python `dotenv` (environmental, as before) |
| `npx vitest run src/matrix/app.test.tsx` (on its own) | 492 passed |
| `npx vitest run electron/matrix/company-desktop-preload.test.ts electron/matrix/account.test.ts electron/matrix/company-ai-contract.test.ts` | 77 passed |
| `npm run typecheck`: `check:boundary`, plus `tsc` for `.`, `tsconfig.consumer-browser.json` and `tsconfig.electron.json` | clean |
| `eslint` on every changed file | no errors from this change. The `import()` type error in `shared/matrix.ts:2208` predates it. |

New tests: `company-team-space-wave2.test.ts` (wire and token headers, capability cache, scheduled list, schedule, edit and cancel, admission refusal, closed shapes), the Wave 2 block in `main-company-search.test.ts` (Shell search kept to the directory, `from:me`, cursor continuation, fallback on no capability and on 503, file hit mapping), the "Wave 2 Shell search hits" block in `company-message-search.test.ts` (re-read, edit text, purged and outside-directory hits dropped, v2 file lookup), `sidebar-category-entries.test.ts`, and the scheduled-posts test updated to revisions and send-now-as-cancel-then-send.

Needs live verification against a 1.13 Shell: message search with the Matrix token header, file search on v2 files outside loaded history, scheduled delivery, `failed` reasons, and capability flips between pages.

## Review round 3 (1 December 2026)

Source: `_research/team-space-mattermost-1201/REVIEW-DESKTOP-W1W2.md` (Codex, reviewed at `ead95b2e`). Every finding is listed below with what changed. The branch has to ship against both the current older Shell (wave 1 directories, no 1.13) and the wave 2 Shell (1.13), so each wave 2 surface stays behind its capability and falls back cleanly.

### Release blockers

1. **Stale admission (P1.1).**
   - **One fail-closed decision.** `team-space/presentation-admission.ts` decides whether anything private may be shown. Content is shown only when three things are current: the company list (answered live in this window, no failed read, younger than three minutes), the channel directory (on the wire discovery expects, not stale, answered within three minutes), and the conversation directory where that family is on.
   - **Pending is not withdrawal.** A restored list, a list kept through a failed read, an answer from before sleep, or an answer older than the window is pending. Its rows stay in the stores for recovery, but `company-workspace.tsx` draws nothing from them. That covers the sidebar, categories, transcript, Activity, Threads, drafts, scheduled posts, search and Saved.
   - **Reconnects.** `online` marks both directories as unverified (`markCompanyChannelsUnverified`, `markCompanyConversationsUnverified`) before the re-read. A clock (`useAdmissionClock`) ages answers while nothing else re-renders. The window still refreshes quietly every minute, so a connected window never blanks.
   - **Confirmed withdrawal.** When a current directory omits the open room, the room's info pane, thread and pins close, and the window moves to the default channel.
   - **Owner-side checks.** Main now checks the room lists of older mentions, Mark category as read and older threads itself (`electron/matrix/company-room-admission.ts`). It keeps only rooms that its own recent directory reads list (`listsCurrently` on both confirmation classes), both before the homeserver is read and again on the answer. The renderer's list is a request, not authority.
2. **Search and Saved keep withdrawn content (P1.2).**
   - **Search.** `CompanySearch` takes `admittedRoomIds`, the directory's ready rooms, and filters results on every render. It shows nothing while admission is pending.
   - **Recent searches.** A recent search that names a withdrawn channel (`in:` or `-in:`) is hidden and then removed from this device. While admission is pending, no recent searches are offered.
   - **Saved.** `SavedMessagesView` checks each row on render. The selected company's rows need the current directory; another company's rows need a joined room bound to that company. A row that fails the check shows as an unavailable pointer, which can still be removed. The rows are read again whenever admission changes. Main also checks `savedMessagesRead` against its own directory reads and strips the name and text from any room it does not admit.
3. **Drafts deleted on uncertain state (P1.3).** A draft is deleted only on a definitive withdrawal tied to its room:
   - the current 1.4 channel directory, or the conversation directory, no longer names the channel or conversation, or
   - Matrix says this account left the room or was banned from it.

   A room this window does not hold yet, a Shell row still preparing, a pending directory and a 1.1 directory all leave the draft in place. A 1.1 directory does not list private channels at all, so it proves nothing about them. The SDK prune no longer deletes drafts for rooms that are missing or not joined. Every clear now carries the `updated_at` it saw (`expectedUpdatedAt` on the `draft` command). The SDK does not clear a draft that another device has since edited. Private Chief of Staff drafts are deleted only when that same company's current, served view names a different room. Switching to another company no longer deletes them.
4. **Scheduled Send now (P1.4).**
   - **Send now.** It now reschedules the row to ten seconds from now at its revision, and the Shell's publisher delivers it like any other scheduled post: durably, exactly once, and as the author. Nothing is cancelled, so if the answer is lost, the permission is refused or delivery fails, the post and its text stay on the Shell to try again. The Shell accepts any future time (`0582_team_space_scheduled_posts.sql`, `due_at > clock_timestamp()`).
   - **Room check.** Edit, reschedule and Send now name the room the row was shown in, and main refuses the change when the current directory no longer admits that room. A dialog confirmed after its room left the list sends nothing.
   - **One request ID per attempt.** Scheduling from the composer or from Drafts goes through `scheduleAttempts`: one attempt at a time, and a retry after an ambiguous failure reuses the same request ID, so the Shell replays it rather than creating a duplicate.
   - **Composer.** The composer clears only if it still holds exactly the words that were scheduled.

### P2

| Finding | Resolution |
| --- | --- |
| Search grammar and large workspaces | The grammar follows the Shell: `in:"Release Planning"`, target UUIDs, room IDs, `#name` or the hyphenated name, `from:` with or without `@`, full user IDs, and repeated `from:`/`in:` as an OR. More than 100 rooms means partial coverage (`truncated`), never a refusal. If a later page is cancelled because capabilities or admission changed, the search starts again from the first page. If a later page fails, the earlier pages stay on screen. Channel suggestions with spaces are inserted quoted. |
| File search | A v2 file is mapped by target ID alone, so a group DM's file still maps after the group became a private channel. `from:` and `-from:` now narrow Files. Cold hits are fetched four at a time. The partial-coverage line also shows on an empty page. A v2 file outside loaded history still cannot be opened at its message: that needs a server-supplied event locator. |
| Older conversation directory failure in main search | A conversation directory that fails or is not served leaves conversations out of the search scope, and channel search still runs. |
| Threads ceiling | `companyThreadContinuation` pages at most eight rooms per click, rotating through them and skipping rooms that have run out. Each page raises that company's followed-thread budget by 100, up to 1,000. The company inbox keeps followed threads past a room's 100-newest cap. |
| Thread read and follow races | `readMatrixThread` acknowledges whichever is newer: the reply held here or the server's bundled latest reply. It does so even when the SDK has no thread loaded, and fails when there is nothing to acknowledge. Follow writes are serialised per room and carry this device's changes that sync has not reflected yet. Mentions that arrived while away are reconciled at `PREPARED`: an unread mention re-follows its thread, and a mention read before an Unfollow does not. Across devices, account data is still last-write-wins. |
| Mark as unread across devices | Writes are serialised per room on this device. After a clear on visit, the server's return point is read. If another device has since set a newer one, the mark goes back. If another device clears the mark, the line disappears here too; this visit's own clear keeps the line until the person leaves the room (`matrixUnreadLineAfterSync`). The two records are separate Matrix writes and are not atomic. |
| Older mentions | Older rows drop when their message is deleted. The SDK publishes a bounded `redactedEventIds` for this. They also drop when their room leaves the directory, and do not come back on re-admission. |
| Muted badges with `@here` | A direct mention spelled out in plain text (`@localpart` or the full user ID) counts, even without a link. |
| Category bulk actions | The sidebar filter only narrows what is drawn. Mute category and Mark category as read act on the whole category. Each room write is attempted even if an earlier one failed, and failures are reported together. Mark as read is checked against the current entries when it is confirmed. A same-revision write from another device is detected by comparing the whole record, and the change is applied again. |
| Scheduled recovery and availability | A failed row offers Edit, Reschedule and Send now (retry). List reads are ordered, so an older answer cannot replace a newer one. Availability is checked again every five minutes and on focus, per account. A feature refusal (`unavailable`) hides scheduling at once. Formatted text from another client is kept across a reschedule. |
| Conversion readiness | A channel just created or converted waits for its own room (`waitForPreferred`), and never for the default channel. |
| 1.8 continuation | No change needed. The 1.8 contract caps a company at 100 channels, 100 conversations and 100 current memberships, and predecessor responses list live rows first. The single-shot reads therefore return every current row; 1.8 paging adds only history. |
| Channel invite Decline | **Platform dependency.** `H/decline` needs the recipient's `invitationId`. Neither the 1.4 admitted directory row nor `GET H` carries it for the recipient. The platform needs to expose it before the desktop can offer Decline. |
| Moderation | **Not built in this round.** The `channelModeration` capability is parsed but nothing uses it. The server enforces announcement posting rights through power levels. A management UI for owners and channel creators is a follow-up. |
| `/join`, `/msg` | `/join name` opens the channel when the person is already in it, and otherwise opens Browse channels with the name already searched. `/msg @someone words` opens that direct message and sends the words. If there is no direct message yet, New message opens with that person chosen, and the words are sent once the conversation opens. Closing the dialog sends nothing. |
| `/dnd`, `/online` | Unchanged: these are the person's status with an expiry. The Wave 1 account-wide master override is a platform setting the desktop does not expose yet. |
| Mentions history source | **Platform dependency.** A direct mention in a muted room that has left the live tail needs an admission-filtered history source on the server. `/notifications` follows push delivery. |

### P3

- **Squircles in portals.** While Team Space is mounted it marks the root (`data-team-space-faces`), so faces in its dialogs and menus, which render outside the workspace, are squircles too.
- **Emoji notice.** The emoji table is attributed in the app's open-source notices (`third-party/app-components.json`, `unicode-emoji-data`, Unicode-3.0, "Copyright © 1991-2024 Unicode, Inc."). The generator writes the same attribution into the file header.

### Compatibility

- **Older Shell (no 1.13).** The capability probe answers all-off. Search uses Matrix `/search` (now with partial coverage above 100 rooms), and scheduling stays hidden. Admission, drafts and Saved rely only on the wave 1 directories, and main's bulk-room checks use the same reads.
- **1.13 Shell.** Shell search, file search and scheduled posts follow their capabilities. A refused feature (404 or 503) or a capability that changes falls back or starts the search again. Scheduling hides at once on a refusal.

### Verification (round 3)

Run from `apps/desktop`, with `node_modules` symlinked to shared-deps.

| Check | Result |
| --- | --- |
| Focused suites: wave 1 and wave 2 transport, main search, room admission and guard, conversation confirmations, preload, account, `shared/`, `src/matrix/team-space/`, categories, emoji picker, search query, message search, workspace, mentions, threads, drafts, message commands, room previews, activity | 2422 passed, 1 skipped, 1 failed: `shared/setup-methods.test.ts`, because this interpreter has no Python `dotenv` (environmental, as before) |
| `npx vitest run src/matrix/app.test.tsx` (on its own) | 492 passed |
| `npx vitest run src/matrix/team-space/ src/matrix/company-workspace.test.tsx` (after the final changes) | 745 passed |
| `npm run typecheck` (boundary, plus `tsc` for `.`, consumer-browser and electron) | clean |
| `eslint --quiet` on every changed file | clean, apart from the `import()` type in `shared/matrix.ts:2218`, which predates this branch |
| `scripts/third-party-notices.test.mjs` | 34 passed, 1 failed: `package_not_installed: react-router-dom`, because shared-deps `node_modules` has no such package (environmental) |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS, exit 0 checked directly (10 commits). A test UUID ending in twelve digits tripped the account-ID pattern; the fixture was changed and the round 3 commits folded into one |

New behaviour tests:

- **Main.** `company-room-admission.test.ts`; `listsCurrently` in `company-room-guard.test.ts`; the scheduled room check and formatted text in `company-team-space-wave2.test.ts`; the draft version in `ipc-policy.test.ts`.
- **Admission and drafts.** Reconnect and aged answers in `team-space-channels.test.tsx`; draft preservation in `team-space-drafts.test.tsx` and `drafts.test.ts`.
- **Search and Saved.** Search admission, recents, quoting and restart in `company-search.test.tsx`; Saved after withdrawal and while pending in `team-space-saved.test.tsx`; the Shell grammar in `company-search-query.test.ts`.
- **Scheduling.** Send now, room checks, failed rows, list ordering, formatted text and attempts in `scheduled-posts.test.tsx`.
- **Threads and unread.** Continuation, followed budget, read, follow and offline mentions in `threads.test.ts`; unread races and the cross-device line in `message-commands.test.ts`.
- **Everything else.** Older mention invalidation in `activity.test.tsx`; muted `@here` provenance in `room-preview.test.ts`; categories under a filter, partial failure and same-revision conflicts in `team-space-categories.test.tsx` and `team-space-categories.test.ts`; `/join` and `/msg` in `slash-commands.test.ts` and `team-space-conversations-fences.test.tsx`; the root mark for portals in `team-space-channels.test.tsx`.

Updated tests: three tests that asserted "a stale list stays readable" now assert the fail-closed behaviour. One `app.test.tsx` test used to jump nine minutes in a single step. That now reads as a Mac that slept, which closes every transcript until the directory answers, so the test advances a minute at a time, as an open window does. The workspace's minute re-read timer now reads `quietRefresh` through a ref, so a re-render (the admission clock ticks every 15 seconds) never restarts the timer. "Hides a draft when Matrix membership is lost" no longer expects a workspace delete. Send now no longer expects cancel-then-send. Two workspace search fixtures now name their result's room in the directory, because results show only for admitted rooms.

Not verified here: the installed app (visuals, portals), two real devices, and a live 1.13 Shell (search, Send now through the publisher, capability changes).

## Review round 4 (1 December 2026)

The follow-up review of `cff71655` (`REVIEW-DESKTOP-W1W2.md`, "Follow-up review") found four release items. This round fixes each one. Nothing else changed.

### Release findings

1. **Stale admission at a reconnect.**
   - **Renderer.** Marking a directory unverified (`markCompanyChannelsUnverified`, `markCompanyConversationsUnverified`) now also moves the store's attempt number on. A read already in flight started before the reconnect, so its answer is discarded and can't clear the stale mark. Only a read started after the reconnect can.
   - **A new round at once.** `quietRefresh` runs in rounds. A reconnect starts a new round with `restart`, even while an older round is busy, and the older round's answers no longer apply. Before, the reconnect's re-read returned early because the earlier refresh was busy.
   - **Listener during a change.** The `online` listener now has its own effect and stays attached while a change is being sent or the pending journal loads. Directories are marked unverified at once. The re-read waits until the change settles, then runs.
   - **Main.** Each bulk command (older mentions, Mark category as read, older threads) and each Saved read takes an admission fence. `CompanyChannelConfirmations.fence` and `CompanyConversationConfirmations.fence` read that company's directory again for this command. `listsCurrently(…, since)` counts only that read or a later one. Reads may overlap, and a read that started later and has answered always wins (`seq`). A confirmation from before a reconnect, or from before the window saw an omission, therefore never admits a room for the command. `runAdmittedCompanyCommand` in `company-room-admission.ts` narrows the room list before the homeserver is read, and narrows an older-mentions answer again after it.
2. **Search, Saved and late Mentions after a withdrawal.**
   - **Saved from another company.** Main checks every company's rows against a fresh read of that company's own directories on each `savedMessagesRead`, whatever company the window shows. The Saved view reads again every minute. Another company's row needs that answer to be inside the admission window (`crossCompanySavedRowAdmitted`), and the room must still be that company's joined room. A withdrawal in company B therefore reaches the screen within a minute. A row is never kept on the strength of its binding and Matrix membership alone.
   - **Search recents.** Every `in:` and `-in:` selector is checked, by name, target ID or room ID, and a recent search shows only while all of them are admitted. Before, only the first positive `in:` was checked.
   - **Search results.** Results and requests belong to one admission round. When the admitted rooms change, the request in flight is discarded, the shown results are dropped, and the same search is asked again under the new admission. Nothing is asked while admission is pending.
   - **Late Mentions pages.** A page of older mentions is checked when it lands: if admission changed while it was being read, the whole page is dropped. Otherwise each row needs its room admitted now and its message not deleted. Deletions are also checked on every render.
3. **No automatic draft deletion.**
   - **Hidden, never deleted.** The workspace's withdrawal purge is gone, and so is the SDK's `prune` of drafts for rooms the account left. A draft whose room was withdrawn, left or is pending is hidden by `authorizedCompanyDrafts` and comes back with the room. Deleting a draft from Drafts is still the person's own action, at the version it saw.
   - **Queued words win.** The native pending journal refuses a conditional clear (`expectedUpdatedAt` or `expectedText`) that would replace other words this device has queued for the same target (`matrix_draft_revision_conflict`). The queued words stay and are delivered.
   - **After scheduling.** The composer still empties its box, but the synced draft is cleared only if it still holds exactly the scheduled words. The draft command has a new optional `expectedText`, accepted only on a clear. `MatrixDraftWriter.clearIf` writes this box's pending words first, then the conditional clear. Another device's newer words are kept. Once the clear settles, the window bridge is dropped, so the next mount shows what account data holds.
   - **`/msg` words are never lost.** The command now carries where it was typed (`origin`). If the person is unknown, New message is dismissed, the direct message can't be opened, or the conversation never becomes ready, the command goes back into the box it was typed in. If sending fails, the words go into the direct message's box. `$composerRestore` holds them until that room's composer is on screen, and they go after anything already in the box. New message now calls `onOpened` before `onClose`, so the opening takes the words before the close can return them. `openRoom` and `openConversation` now report whether the room opened.
4. **Scheduled-create request IDs.** `scheduleAttempts` keeps unresolved attempts per account in local storage (at most 50, for seven days), shared by every composer and the Drafts pane. An attempt is saved before it is sent. It is keyed by company, room, thread and words, not by the time. Scheduling the same words again resends the original request, at its original time and with its original ID, so the Shell replays it (`0582`, the same input digest) rather than creating a second post. Closing the composer, switching rooms or scheduling another draft in between no longer loses the ID. While a request for the same words is in flight anywhere in the window, a second one is refused. A success or a definitive refusal ends the attempt.

### Known limits (deferred)

- A Matrix account-data clear is a read followed by a write, not a compare-and-set. The only clears left are the person's own Delete and Send now in Drafts (version-checked) and the post-schedule clear (word-checked), so the window for a lost concurrent edit is the few milliseconds between the read and the write.
- Drafts for rooms the account has left are no longer pruned, so they stay in account data, hidden. A cleanup that is safe across devices can come later.
- A retry after a lost scheduling answer uses the original time. If that post never landed and its time has passed, the Shell refuses it, and the next try is a new request.
- A late older-mentions page that is dropped because admission changed has to be asked for again.

### Verification (round 4)

Run from `apps/desktop`, with `node_modules` symlinked to shared-deps.

| Check | Result |
| --- | --- |
| Reviewer's focused files: room admission, guard, wave 2 transport, main search, drafts, channels, search, Saved, scheduling, Team Space drafts | 10 files, 157 passed (146 before this round, plus new tests) |
| Main admission, confirmations, pending drafts, IPC policy, drafts SDK, composer writer, all of `src/matrix/team-space/`, `company-workspace.test.tsx` | 63 files, 886 passed |
| Wave 1 and Team Space main, conversations, dispatch, main company, preloads, `shared/`, search query, message search, mentions, threads, message commands, room previews, activity, categories, sidebar, daily, emoji picker, workspace, v1.1, thread fence | 1869 passed, 1 skipped, 2 failed. `shared/setup-methods.test.ts` fails because this Python has no `dotenv` (environmental, as before). `electron/matrix/ui-preload.test.ts` "keeps company avatar media on the closed Company IPC surface" fails because its list of Company bridge keys predates wave 2's `scheduledPosts`. Neither file nor its source is touched by this round. |
| `npx vitest run src/matrix/app.test.tsx` | 493 passed |
| `npm run typecheck` (boundary, plus `tsc` for `.`, consumer-browser and electron) | clean |
| `eslint --quiet` on every changed file | clean, apart from the `import()` type in `shared/matrix.ts:2220`, which predates this branch |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS, exit 0 checked directly (12 commits at `6c4d4c71`) |

New behaviour tests:

- **Main fence.** `company-room-guard.test.ts` and `company-conversation-confirmations.test.ts`: a fence read counts, an earlier one doesn't, and an older read that answers late never replaces a newer one. A fence taken while signed out admits nothing. `company-room-admission.test.ts`: one fresh fence per command and per Saved company.
- **Renderer reconnect.** `stores.test.ts`: a channel or conversation read from before a reconnect is discarded. `team-space-channels.test.tsx`: a reconnect starts a new read while an older one is busy, and the older answer never makes the list current.
- **Search and Saved.** `company-search.test.tsx`: every `in:`/`-in:` in a recent search is checked, a request in flight is discarded on an admission change, and nothing is asked while pending. `team-space-saved.test.tsx`: another company's rows count only while main's answer is recent, and the view reads again on its own.
- **Mentions.** `activity.test.tsx`: a page that lands after a deletion, or after admission changed (even back again), shows nothing.
- **Drafts.** `team-space-drafts.test.tsx`: a withdrawn draft is hidden, never deleted, and returns with its room. `draft-pending.test.ts`: a conditional clear never replaces queued words. `drafts.test.ts`: the post-schedule clear keeps another device's newer words. `composer-draft.test.ts`: `clearIf` writes pending words first. `ipc-policy.test.ts`: `expectedText` is accepted only on a clear.
- **`/msg`.** `team-space-conversations-fences.test.tsx`: words are sent once New message opens a new direct message, returned to the origin box when the dialog is dismissed or the direct message can't open, and put in the direct message's box when sending fails. `app.test.tsx`: the composer takes returned words after what is already in its box.
- **Scheduling.** `scheduled-posts.test.tsx`: an unresolved attempt survives a closed composer and another draft scheduled in between, and the retry resends the original request. A second view can't send the same words while the first request is in flight.

Updated tests: the SDK drafts test "purges a draft only for a room Matrix says was left" was removed with `prune`. The round 3 test "deletes it … when the current 1.4 directory no longer names the room" now asserts the draft is hidden, never deleted, and returns with its room. The `/msg` slash-command mapping now includes `origin`.

Not verified here: the installed app, two real devices, and a live 1.13 Shell.

## Review round 5 (1 December 2026)

The final review of round 4 (`b65fec2c`) found six blocking items. Each fix closes the whole class by removing machinery where it could, rather than patching each interleaving.

### Findings and fixes

1. **Reconnect left other companies' cached directories current.** `markCompanyChannelsUnverified(accountKey)` and `markCompanyConversationsUnverified(accountKey)` now take the account only. They move one reconnect generation for the account and mark every company's cached list stale, not just the one on screen. A read started under an older generation is dropped when it lands, for any company. The per-company attempt bump in the mark is gone. The workspace's `online` listener calls both once per reconnect. Stale lists already draw nothing private (`channelDirectoryCurrent`), so switching back to company B shows nothing private until B's own post-reconnect read answers.
2. **Saved: a failed removal restored an earlier read's array.** The array snapshot is gone. A failed removal puts back only the removed row. If a newer read landed while the removal was in flight, that read is the authority: its version of the row stays, and if it dropped the row, only the row's pointer (no name, no text) comes back. Admission is still checked on every render against the current read's time.
3. **Mentions: a page passed when admission returned to the same rooms.** The view now fences on an admission generation that moves on every change of the admitted rooms and never goes back. A page read under one generation is dropped if any change happened before it landed. Main no longer reuses the first fence for the final check. `runAdmittedCompanyCommand` takes a second fence after the homeserver answers, so the page is checked against a directory read made after it was read.
4. **`/msg` lost or leaked words.**
   - **Hand-off.** Words now travel only through `handOffTeamSpaceIntent`, and exactly one side owns them. The workspace either takes them (`settle(true)`) or refuses them: conversations off, a change being sent, or a person not in the company. With no answer within 1.5 s (no workspace on screen), they are refused, and a late acceptance is refused too. The composer empties its box only when the words were taken. Otherwise it keeps them and says so (`notTaken`, in all five locales).
   - **Origin.** The workspace no longer writes refused words back into the origin box.
   - **Restored words.** `$composerRestore` is keyed by account, room and thread (`composerRestoreKey`). A thread box takes back its own words, and another account signed in to the same room never takes them.
5. **The post-schedule clear erased another device's words.** `clearIf` no longer flushes this box's unsent words first. Those words are the ones just scheduled, so they are dropped, never written. The conditional clear then removes the synced draft only if it still holds exactly the scheduled words. A leftover draft beats lost words.
6. **Duplicate scheduled post.**
   - **When an attempt ends.** An attempt now ends only on success or on a refusal that judges this very request (`invalid`, `conflict`). `authentication`, `denied`, `missing`, `limit`, `unavailable` and no answer keep the request ID, because none of them says whether an earlier send landed.
   - **Drafts.** `scheduleAttempts.run(payload, afterSuccess)` keeps the ID until the draft is deleted too. If deletion fails, scheduling the same draft again replays the original request.

### Machinery removed

- The per-company unverified mark and its attempt bump, replaced by one account generation.
- The Saved array snapshot (`before`).
- The room-ID string fence in Mentions (`roomKey` split back into a set).
- The workspace's write-back of refused `/msg` words, and the room-only restore key.
- `clearIf`'s flush-then-clear.
- `authentication`, `denied`, `missing` and `limit` as attempt-ending answers.

### Known limits (deferred)

- A held scheduling attempt refused for access (`denied`, `missing`) is retried with the same ID while the same words are scheduled again, until it ages out after seven days. New words always start a new request.
- `/msg` typed where no Team Space workspace is mounted waits up to 1.5 s before the words are kept.
- The Mentions generation counts changes the view renders. Main's second fence remains the authority for any change between renders.

### Verification (round 5)

Run from `apps/desktop`, with `node_modules` symlinked to shared-deps.

| Check | Result |
| --- | --- |
| New regression tests against the `b65fec2c` sources (sources swapped back temporarily, tests kept) | all fail: stores (×3), Saved, Mentions, main fence, slash commands, `/msg` file (import), composer writer, scheduling (×2) |
| `src/matrix/team-space/`, main admission, guard, confirmations, pending drafts, IPC policy, drafts, composer writer, workspace | 61 files, 876 passed |
| Every test file importing a changed module, plus `main-company*` and `workspace*` | 25 files, 879 passed |
| `npx vitest run src/matrix/app.test.tsx` | 493 passed |
| `npm run typecheck` | clean (exit 0) |
| `eslint --quiet` on every changed file | clean (exit 0) |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS, exit 0 checked directly (15 commits at `2e0f7deb`) |

New behaviour tests:

- `stores.test.ts`: a reconnect marks another company's list unverified and drops its read in flight.
- `team-space-saved.test.tsx`: a failed removal never brings back another row a newer read withdrew.
- `activity.test.tsx`: a page is dropped when admission leaves and returns to the same rooms in the same order.
- `company-room-admission.test.ts`: the older-mentions answer is checked under a fence taken after the homeserver answered.
- `slash-commands.test.ts`: `/msg` keeps its words when not taken, and the origin carries account and thread.
- `team-space-conversations-fences.test.tsx`: refused when conversations are off and for someone not in the company. No answer means not taken, and a late answer can't take the words.
- `app.test.tsx`: a box takes back only its own account's and thread's words.
- `composer-draft.test.ts`: the post-schedule clear never writes pending words, so another device's newer words survive.
- `scheduled-posts.test.tsx`: the ID survives authentication, limit and denied answers after a lost success. In Drafts, a failed deletion replays the original request.

Not verified here: the installed app, two real devices, and a live 1.13 Shell.

## Review round 6 (1 December 2026)

The verify review of round 5 (`b71bce9e`) found three remaining interleavings. Each fix is the simplest one, and where it could, it deletes machinery.

### Findings and fixes

1. **Saved: a failed removal could restore private text.** The round 5 rollback chose between the row and its pointer by comparing `readAtRef` with the read the row came from. A newer read without the row could land, and the removal could fail, both before React rendered. `readAtRef` was then stale, so the old name and text came back under the newer read's time.
   - **Fix.** The optimistic rollback is gone. A failed removal starts a fresh Saved read, because the server is the truth. When that read settles, it shows the existing error line. The view never re-inserts its cached copy of a row (`src/matrix/team-space/saved-messages.tsx`, `remove`).
   - **Failed reads.** A failed read still clears the rows. Nothing restores from them any more, so the stale `readAt` it leaves can't put text back.
2. **A timed-out `/msg` overwrote newly typed words.** The runtime empties the box on Send. On refusal or timeout, `keep()` wrote the command back over anything typed meanwhile.
   - **Fix.** For a slash command, the words go straight back into the box, and they stay there while the command runs. On `done`, the box empties only if it still holds exactly the submitted command. On refusal or timeout, the box is left alone and only the notice shows (`src/matrix/app.tsx`, `submitBox`). `keep()` is gone.
   - **Timeout.** The 1.5 s hand-off timeout stays. Without it, `/msg` typed where no workspace is mounted would wait forever with no notice. It also refuses a late acceptance, which now matters more, because the words are still in the box.
   - **Notice band.** The slash notice was never shown on its own: the composer's top band ignored `slashNotice` in its open condition. The band now opens for it too.
3. **Drafts duplicated while the deletion was pending.** Offline, main queues the draft deletion and answers `{ status: 'pending' }`. `purgeCompanyDraft` dropped that status, so the scheduling attempt ended and the request ID was lost while the draft stayed listed. Scheduling it again sent a new request.
   - **Fix.** `purgeCompanyDraft` returns `'saved' | 'pending'` (`src/matrix/workspace.tsx`). The Drafts view passes `afterSuccess` as "the deletion is confirmed" (`src/matrix/team-space/drafts.tsx`). `scheduleAttempts.run` ends an attempt after a success only when `afterSuccess` answers `true` (`src/matrix/team-space/scheduled-attempt.ts`). While the deletion is pending, scheduling the same row replays the same ID.

### Machinery removed

- The Saved optimistic rollback, the `readBefore` capture and `readAtRef`.
- The composer's `keep()` overwrite helper.

### Known limits (deferred)

- After a failed Saved removal, the error line shows the generic "couldn't load" copy with Retry, not a removal-specific line.
- While a draft deletion stays queued, the draft remains in Drafts until main's queue delivers it on the next ready edge.

### Verification (round 6)

Run from `apps/desktop`, with `PATH=$HOME/.local/bin:/opt/homebrew/opt/node@22/bin:$PATH`.

| Check | Result |
| --- | --- |
| New regression tests against the `b71bce9e` sources (sources swapped back temporarily, tests kept) | all 4 fail: Saved (private text visible), `/msg` (×2), Drafts pending deletion |
| `src/matrix/team-space/`, `app.test.tsx`, main admission, pending drafts, composer writer, drafts, workspace, company workspace | 61 files, 1324 passed |
| `npm run typecheck` | clean (exit 0) |
| `eslint` on every changed file | 0 errors (exit 0), only existing-style warnings |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS, exit 0 checked directly (17 commits at `e55c9516`) |

New behaviour tests:

- `team-space-saved.test.tsx`: a newer read without the row and the removal's failure land in the same tick. The text never returns, Saved is read again, and the error line shows.
- `app.test.tsx`: `/msg` keeps its words in the box until taken. A refusal leaves words typed meanwhile alone. Acceptance empties the box only if it still holds the command.
- `scheduled-posts.test.tsx`: while the draft deletion is pending, scheduling the same row replays the same request ID, and once it is confirmed the next schedule is new.

Not verified here: the installed app, two real devices, and a live 1.13 Shell.

## Review round 7 (2 December 2026)

The verify review of round 6 (`6154fa6e`) confirmed the three round 5 fixes and found one new blocker that round 6 created.

### Finding

- **A second `/msg` could carry the first one's private words.** Send `/msg @bao first` while Bao's direct message is slow to open, then `/msg @lan second` from the same box. When the workspace took Lan's command, it pushed Bao's pending command back into the composer, which appended it to Lan's still-visible text. The success guard then skipped the clear, because the text had changed. Lan got "second", and pressing Send on the leftover box sent "second" again with Bao's line attached.

### Fix (owner rule: cut glue, remove machinery)

Since round 6, a command's words stay in the box until the workspace takes them, so the separate "put returned words back" path was redundant. It is deleted.

- **Refused or timed out:** the notice shows and the box is untouched. **Taken:** the box empties only if it still holds exactly that command (`src/matrix/app.tsx`, `submitBox`).
- **One `/msg` at a time.** The composer refuses a second `/msg` while its first hand-off is unanswered (`messageInFlight`, `src/matrix/app.tsx`). The workspace refuses words while an earlier `/msg` still waits for its conversation to open, and answers `busy` (`src/matrix/company-workspace.tsx`, `runIntent` `new-message`). Either way the new line "Finish the first message before starting another. Your words are still here." shows and the box is left exactly as typed. The hand-off answers `'taken' | 'not_taken' | 'busy'` instead of a boolean (`src/matrix/team-space/intents.ts`).
- **The interleaving cannot recur:** nothing writes into a composer from outside any more, so Lan's box can only hold what the person typed. Lan's command is refused as busy, and only "first" is ever sent.
- **Words that cannot be delivered after they were taken** (the direct message does not open or become ready, or its send fails) are no longer put back into any box. The workspace shows its existing "This conversation is still being set up." line. Closing New message drops the pending words, because the person closed it. A plain New message that replaces a dialog still holding words shows the same line.

### Machinery removed

- `src/matrix/team-space/composer-restore.ts`: the `$composerRestore` store, `restoreComposerText`, `takeComposerRestore`, `composerRestoreKey` and the `ComposerPlace` type.
- The composer's recovery effect that appended returned words to the box.
- The workspace's `returnPendingMessage` and every call that pushed a pending command back into a composer.
- `origin` (account, room, thread and command text) on the `new-message` intent and on `/msg`, plus `accountKey` and `threadRootId` on `TeamSpaceSlashRoom`. They existed only to address the restore.
- Tests that only covered the restore path: the composer "takes back words" test (`app.test.tsx`), "returns the command when New message is dismissed", and the restore-key assertions in `team-space-conversations-fences.test.tsx` and `slash-commands.test.ts`.

### Known limits (deferred)

- Words that were taken and then could not be delivered are gone. The person sees the "still being set up" line and retypes. That is the owner's chosen trade for removing the restore path.
- One `/msg` per window while a conversation is opening, not one per composer. That is the simplest rule.

### Verification (round 7)

Run from `apps/desktop`, with `PATH=$HOME/.local/bin:/opt/homebrew/opt/node@22/bin:$PATH`.

| Check | Result |
| --- | --- |
| New regression tests against the `6154fa6e` sources (sources swapped back temporarily, tests kept) | all 3 fail |
| `src/matrix/team-space/`, `app.test.tsx`, `company-workspace.test.tsx`, `company-workspace-v1-1.test.tsx` | 56 files, 1282 passed |
| `npm run typecheck` | clean (exit 0) |
| `eslint` on every changed file | 0 errors (exit 0), only existing-style warnings |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS, exit 0 checked directly (20 commits at `6029f7c1`) |

New regression tests:

- `team-space-conversations-fences.test.tsx`: the reviewer's interleaving at the workspace. `/msg @bao first` is taken while Bao's direct message is slow to open. `/msg @lan_nguyen second` is answered `busy`. Once Bao's conversation opens, only "first" is sent, and "second" never is.
- `app.test.tsx`: at the composer, Bao's command is taken and the box empties. Lan's command answered `busy` shows the notice, and the box holds exactly `/msg @lan second`, with nothing appended. A second `/msg` sent while the first hand-off is unanswered is refused in the box, without a second hand-off.

Not verified here: the installed app, two real devices, and a live 1.13 Shell.
