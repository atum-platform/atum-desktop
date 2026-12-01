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
5. Scheduled posts are delivered by the server only. No local timer and no client-side delivery, because delivery must be durable and checked by the server. "Send now" cancels the row and then sends through the ordinary path (the Shell has no send-now).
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
