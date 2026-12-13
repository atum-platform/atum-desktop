# Personal vs Team Space Work split, Desktop Phase 1 (REQ-SPACE-WORK-SPLIT-01)

Date: 2026-12-13 · Desktop renderer only. Base `origin/main` `cd8893fe`. No Platform, main-process, IPC or
`public-boundary.json` change; no new endpoint.

The locked decision (2026-12-13): **Personal mode** holds Personal Chats, Personal Contacts and **Personal `T3 Work`**
(owner-private Mac repos, threads, approvals). **Each Team Space** holds Channels, the Company Bot, Team Roles and
**Team Space Work** (Company Board, Projects, Company Agents, Files), already `company_id`-isolated on Platform.
Phase 1 makes the Desktop shell, pickers and caches keep that split. Phase 2 (company-bound Work host, member
read/approval ACLs, revocation, company payer) is **not** started: Desktop shows no shared or company-scoped Work.

## Audit: boundaries that already held

| Boundary | Evidence |
|---|---|
| Work holds no company state | No `companyId`/`company_id` anywhere in `electron/work`, `src/app/work`, `shared/matrix-work*.ts` (except a consent-ask test proving company rooms are refused). Team Space UI (`company-workspace.tsx`, `team-space/**`, `team-space-sidebar.tsx`) never imports Work. |
| Phase 2 line | No Work toggle, tab, session or approval in any Team Space surface. |
| Work is per account | `electron/matrix/main-work.ts`: Work is bound to `account.appScope()` (`accountKey` + `generation`); the model-proxy key is dropped on every retirement; sign-out / account switch tears Work down. |
| Work approvals stay personal | `useWorkConsentAsk` → `latestWorkConsentRequiredMessage` accepts only the owner-private assistant DM (`isOwnerPrivateAssistantRoom`), refusing company channels, conversations and private-CoS rooms. |
| Hidden Work guest | `WorkScreen` keeps the `<webview>` mounted but `invisible`, `inert`, `pointer-events-none` when not active; its header, Google write proposals and preview render only when active. |
| Chat side panel under Work | `chatWorkspaceShown` / `chatWorkspaceOverFrame` / `chatInfoShown` mask it (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01). |
| Per-screen room memory | `last-chat.ts` never restores a `teamSpacePresentation` room into Chats; `screen-selection.ts` restores Team Space only a joined Team Space room of the company on screen; both keyed by account. |
| Chats roster and cold-start cache | `projectMatrixRoster` drops every `isTeamSpaceRoom`; `cached-roster.ts` writes from that projection. |
| Company caches on switch / loss / sign-out | `company-workspace.tsx` clears channels, conversations, private-CoS, admin, self-refs and standing per `accountKey` on account change and on unmount (leaving Team Space), and per company on denied/missing access; store keys are `account\u0000company`. `$companyChannelOrder` / `$companyChannelCompanyId` are withdrawn on unmount; `$teamSpaceIntent` notes left while the workspace is unmounted are ignored on mount. |
| Main company IPC | `main-company*.ts` hold no cache: each request re-authorizes the caller and the signed-in account. |
| Forwarding | `forward-targets.ts` lists a company room only when that company's directory validates it, labelled with the company name. An explicit choice, not a leak. |

## Gaps found and fixed

| # | Leak | Root cause | Fix | Test (fails before, passes after) |
|---|---|---|---|---|
| G1 | Personal **Start chat** listed company channels (and a company's notes) as personal groups; picking one opened the Team Space room from Personal mode | `groupConversations` (`src/matrix/people.ts`) excluded only `isCompanyConversationRoom` | Exclude every `teamSpacePresentation` room (channels, company DMs, the company bot's DM, company notes) | `people.test.ts` › "lists no company channel or company notes as a personal group" |
| G2 | A quarantined company-bot DM (private-CoS marker that does not parse) made the company bot a **Personal contact** in Start chat, New Group, person search, the friend picker and `directRoomWith` | `directPartner` excluded only `isCompanyConversationRoom`; bound private-CoS rooms were caught only by their assistant room type | `directPartner` excludes every `isTeamSpaceRoom` | `people.test.ts` › "lists no company bot as a known person, and opens no Team Space room for one" |
| G3 | **Team Space re-armed under Personal Work**: with a Team Space room still selected, every fresh snapshot ran the Team Space re-entry effect and set `workplaceActive` while Work was on screen, so `workplaceOnScreen` was true behind Work and Team Space's ⌘⌥1–9 / ⌘⌥↑↓ company shortcuts, channel steps and ⌘N routing were live on the Work screen | `room` is a fresh object per snapshot; the effect had no Work guard; `workplaceOnScreen` ignored Work | `workplaceOnScreen` is false while Work is on screen; the effect does not re-arm Team Space while Work is on screen (leaving Work re-runs it, so a notification into a company room still lands in Team Space) | `app.test.tsx` › "keeps Team Space and the chat behind Personal Work…" |
| G4 | **Rooms behind Work were read**: a personal chat (and, after G3, a company channel) selected under Work kept `attend(roomId)`, so incoming messages were acknowledged while the owner looked at Work | `useMatrixReadAttention`'s `onScreen` had no Work term | `onScreen` requires `!workOnScreen` (`workOnScreen` moved above it) | same app test: `attend` goes to `null` on Work and stays there across fresh snapshots |

## Files

- `apps/desktop/src/matrix/people.ts`: G1, G2.
- `apps/desktop/src/matrix/app.tsx`: G3, G4.
- `apps/desktop/src/matrix/people.test.ts`, `apps/desktop/src/matrix/app.test.tsx`: regressions.

## Verification

- Focused Vitest: `app.test.tsx`, `people.test.ts`, `team-space/conversation-rooms.test.tsx`,
  `group-picker-model.test.ts`, `group-picker-directory.test.tsx`, `person-search-directory.test.tsx`,
  `screen-selection.test.ts`, `last-chat.test.ts`, `forward-targets.test.ts`, `cached-roster.test.ts`,
  `roster-filter.test.ts`, `app/work/work-screen.test.tsx`, `app/work/store.test.ts`, `workplace.test.tsx`,
  `company-workspace.test.tsx`, `team-space-sidebar.test.tsx`, `workbench.test.tsx`, `read-attention.test.ts`:
  18 files, 912 tests passed.
- Each new test was run against the original source and failed (G1/G2: 2 failures in `people.test.ts`; G4: `attend`
  last called with the personal room; G3 with G4 applied alone: a `switch-company` intent posted from Work).
- `tsc -p tsconfig.electron.json --noEmit` and `tsc -p . --noEmit`: exit 0. `check:boundary`: passed. `eslint` on the
  four touched source files: 0 errors (remaining warnings are pre-existing, none on new lines). `git diff --check`:
  clean. `scripts/public_guard.py --base origin/main --head HEAD`: run on the commit.

## Deferred (not Phase 1)

- Phase 2 company-scoped Work (company-bound host, member ACLs, revocation, company payer): blocked on Platform's
  contract. Desktop must not fake it.
- A Team Space room the account just lost may stay joined in Matrix until the server removes it; the workspace already
  refuses it on the directory's denied/missing answer. No client change needed.
