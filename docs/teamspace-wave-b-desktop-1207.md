# Teamspace Wave B · desktop board on the Wave A contract (7 December 2026)

REQ-TEAMSPACE-ARCH-01 Wave B, desktop stream. This builds the Teamspace board UI on top of the Wave A backend contract. That contract is live on `atum-prod` but flag-gated off. The board follows a keyboard-first issue-tracker grammar: lenses, grouped list and board layouts, an inspector drawer, saved views and inline triage/approval controls.

**Clean-room rule (AGPL-3.0).** Plane is cited only as a UX reference. Nothing was copied or adapted from it: no code, CSS, icons, assets or literals. Everything is original Atum code on `@atum/kit` tokens, Phosphor icons through `@/lib/icons`, the existing board surface classes (`company-board-*`, `[data-company-board-canvas]`) and the standard panel layout (REQ-UNIFIED-PANEL-LAYOUT-01, `ATUM_RIGHT_CARD` / `ATUM_RIGHT_HOST`).

Branched from Desktop 0.20.64 (`1f2afb0d`). The branch is local only. It has not been pushed and has no PR.

## Backend contract

The platform side is documented in atum-platform `docs/session-logs/2026-12-07-teamspace-wave-a-0614.md`. The route is `POST /api/matrix/v1/companies/{companyId}/board/wave-a`, which takes one closed JSON command per request. The desktop mirrors the Shell's command schema (`apps/shell/src/lib/company-board-wave-a.ts`) and the response documents written by migration 0614.

| Shell answer | Desktop error | UI |
| --- | --- | --- |
| 404 to the grouped `list` (flag off, or an older Shell), whatever its body | `missing` | The existing board (`company-board.tsx`) renders exactly as before, with no Wave A chrome. The result is remembered per account and company for the session. |
| 403 to the grouped `list` | `denied` | Tasks, groups and the open task are cleared; "You don't have access to this board." with Retry. |
| 404 to the open task's fresh read | `missing` | The seeded card is dropped and taken off the board; "This task was deleted or is no longer shared with you." |
| 404 to any other command | `missing` | "That task or document isn't available." |
| 409 with body `state: "expired"` | `expired` | "This approval expired or the task changed…" The card is re-read. |
| any other 409 | `conflict` | "This task changed since you opened it." with **Reload task**. Optimistic edits roll back. |
| 503, or an answer that fails parsing | `unavailable` | Retry |

## Architecture (native seams only)

The Wave A path reuses the existing native seams and adds no parallel plumbing. Each step:

- **`shared/matrix-team-space-board-wave-a.ts`** defines the closed command schema (zod) and the plain answer types. It holds one strict parser per operation (`parseWaveAAnswer`) and the `MatrixBoardWaveABridge` type with its accessor.
- **`electron/matrix/company-board-wave-a.ts`** sends `requestTeamSpaceBoardWaveA` through `matrixCompanyNativeFetch`, keeping the 409 body so it can tell an expired approval from a stale revision. It also defines `handleTeamSpaceBoardWaveA`, which applies the caller fence, validates the closed command, parses the answer and maps errors.
- **`electron/matrix/account.ts`** adds `teamSpaceBoardWaveA()`, which runs on `companyNative('board', …)`. That puts it on the same domain grant as the board's other calls, with one renewal on 401 and the account/company fence.
- **`electron/matrix/main.ts` and `ui-preload.ts`** add one IPC kind, `company-board-wave-a`. It surfaces in the preload as `atumMatrix.companies.boardWaveA.call({ companyId, command })`. Model wiring is not touched.
- **`src/matrix/team-space/board-wave-a/`** contains the renderer:
  - `client.ts`: the typed client, the per-account-and-company on/off memory, and the card fetch-order tokens.
  - `state.ts`: view preferences per scope, `useWaveABoard` (probe, lens and filter reads, per-group cursors, local card replacement) and view definition mapping.
  - `board.tsx`: `TeamSpaceBoard`, which is the gate, plus the board view: list and board layouts, J/K/Enter keyboard navigation, jump-to-key, saved views and Add task.
  - `toolbar.tsx`: the lens tabs (`role=tablist`, arrow keys), the layout toggle, the Display menu (group by, sort, display properties), Filters, the Views menu and the inline save-view form.
  - `inspector.tsx`: the task drawer.
  - `approvals.tsx`: on-card approval custody.
  - `parts.tsx`: the priority mark, ball chip, labels, due date, owners, key and countdown.
  - `copy.ts`: 5 locales (`en`, `vi`, `ja`, `zh`, `zh-hant`).
- **`src/matrix/company-workspace.tsx`** now mounts `TeamSpaceBoard` in place of `CompanyBoard`, with the same props plus `agents`. When Wave A is off, `TeamSpaceBoard` renders `CompanyBoard` unchanged.

Ordinary status moves (accept, To do, In progress, Blocked, Done) and **Add task** keep using the existing native board command (`companyDesktopAdapter().commandBoard(…, '1.1')`). Wave A keeps that path and its provenance. Wave A `patch` covers only cancel and restore, priority, labels, rank, snooze, duplicate, parent and the delegation contract.

## Features

- **Lenses:** Board, Triage, Needs me, Running, Waiting. Each group shows its visible count and has its own **Show N more** cursor. A next page asks for only that group's cursor and appends without duplicates. Empty lenses explain themselves. Snoozed cards stay out of Triage, as the Shell decides.
- **Layouts:** a dense list with sticky, collapsible group headers and container-query column trimming, and a board with lanes on the Atum board ground. Grouping is by status or priority. Sort options are manual, due date, priority or last updated.
- **Filters:** priority, label (taken from loaded cards), project and channel. **Display properties:** key, status, priority, owners, due, labels, bot and next up (the ball).
- **Saved views:** list, apply, save (personal, channel or company), update with the current settings, and delete. Each write uses `expectedRevision`. A 409 reloads the views and says so, and reaching the cap shows the limit message. Company scope is offered only to managers. Shared scopes are hidden while the current view has private filters (channel, project or bot), which the Shell refuses on shared views.
- **Inspector:**
  - The card is read fresh on open. It shows the key, status, ball and snooze state.
  - Editable fields: status, priority (the five writable values; older `normal` reads as Normal), labels, owners, due, bot, parent and sub-tasks. On triage cards, also duplicate-of and snooze (tomorrow 09:00, next Monday 09:00, or clear).
  - Cancel and restore.
  - **Blocks / Blocked by** by key. A "blocked by" write goes to the other card at that card's own revision, then this card is re-read.
  - Company GBrain documents can be linked and unlinked. Only canonical `/Shared/`, `/Leadership/`, `/OwnerAdmin/` and `/Channels/{id}/` paths are accepted. **Linked tasks** shows the document's backlinks.
- **Delegation:** `execution_options` provides the bot picker, with plain names from `agents` (e.g. Gemini 4 Neon, GPT-6 Luna), and the work-type picker. Assignment sends a fresh `dispatchId` at the card revision. Some work types need approval first: spend → `spend_override`, external send → `external_send`, a card flagged requires-approval → `workspace_tools`. For those, the panel requests the approval with `{ agentId, category }` and a summary. It assigns only once a matching **approved**, unexpired approval exists, and then sends `action: { approvalId, approvalKind, actionPayload }` with the exact approved payload.
- **Approval custody:** each approval shows:
  - its typed kind, state and summary;
  - the required tier;
  - the **exact payload** as pretty JSON, which is scrollable and keyboard-focusable (viewers who may not see it get "Only reviewers can see the payload");
  - its SHA-256 digest;
  - a live countdown with `role=timer`.

  **Approve** and **Reject** appear only when the viewer can decide and the approval is pending. A pending approval past its clock reads as Expired at once, before the server says so.

## Accessibility and layout

- Lens tabs follow the tab pattern with roving tabindex. Rows are focusable buttons: J/K or arrow keys move between them and Enter or Space opens one. Escape closes the inspector and returns focus to the row. Every control is a native button, select, input or menu.
- The toolbar wraps at narrow widths. Labels collapse to icons with sr-only text below 34rem, and the lens tabs scroll horizontally. Rows truncate titles, and the list's `grid-cols-1` stops long titles from pushing a row wider than its card. The inspector stacks label over value below 18rem of content width.
- Verified in the dev playground (`matrix-playground.html?view=teamspace-board` and `?view=teamspace-board-off`) at widths of 420, 760 and 1200 px, in light and dark. No page errors and no horizontal overflow (checked with headless Chrome).

## Verification

| Check | Result |
| --- | --- |
| `npm --prefix apps/desktop run typecheck` (boundary + renderer + consumer-browser + electron) | pass |
| `npx eslint` on every new file | 0 errors, 0 warnings |
| `npx eslint` on edited existing files (account, main, ui-preload, ui-preload.test, matrix-company, company-workspace) | 0 errors; the warnings are on pre-existing lines only |
| Vitest: Wave A suites (`board.test.tsx` 16, `inspector.test.tsx` 16, `company-board-wave-a.test.ts` 8, `matrix-team-space-board-wave-a.test.ts` 6) | 46/46 pass |
| Vitest: all `src/matrix/team-space`, plus the legacy board, live refresh, company workspace (v1 and v1.1), ui-preload, company-desktop-preload, Team Space Wave 2 transport, panel layout and playground | 68 files, 987 tests pass |

The suites cover:

- the 404 fallback: flag off, remembered off, no preload bridge, and the bridge path when on;
- an unavailable read with retry;
- lens switching from the keyboard;
- per-group cursor pagination;
- grouping, layout and filters;
- J/K navigation and jump-to-key;
- saved views (apply, save, update, delete) with a 409 reload, and the scope rules;
- optimistic patch with 409 recovery and the retry at the fresh revision;
- labels, cancel and restore, snooze, duplicate by key, and native status moves;
- block and unblock in both directions;
- doc link and unlink with backlinks, and path refusal;
- execution options with plain names and assignment;
- approval-gated assignment carrying the exact action;
- approval inspection: payload, digest, countdown, reject, client-side expiry, live countdown expiry, the Shell's 409 expiry, and a payload hidden from non-reviewers;
- the main-process closed-command refusals and error mapping;
- the 5-locale copy.

## Round 2 fixes (Codex Sol R1 P1s)

| Finding | Fix |
| --- | --- |
| P1-1 · an HTML 404 read as `unavailable`; a missing preload bridge flashed the loader | `shared/matrix-company-ai.ts`: a non-200 error body that is oversized or unreadable is dropped, so the status alone decides (404 stays `missing`, for every native caller). `board.tsx`: the bridge is checked synchronously and `useWaveABoard` starts `off` without probing, so the existing board is frame 1. |
| P1-2 · a conforming page above 2 MiB bricked the board | `matrixCompanyNativeFetch` takes an opt-in `maxBodyBytes`, bounded by `MATRIX_COMPANY_MAX_BODY_CEILING` (32 MiB). Only the Wave A route opts in (`WAVE_A_MAX_BODY_BYTES`); every other route keeps 2 MiB. |
| P1-3 · a refused Refresh kept old tasks; a fresh 404 kept the seeded card | `state.ts`: `denied` clears the page and becomes its own status; `board.tsx` closes the open task and shows the refusal. `inspector.tsx`: a 404 on the fresh read clears the card, shows a gone state and calls `onGone`, which takes the card off the board. |
| P1-4 · a same-revision approval decision stayed Pending after Refresh | `client.ts` stamps every card answer with the order it was issued in (`nextWaveAFetchToken`). The inspector accepts a higher revision, or the same revision issued later, and refuses an older answer that arrives out of order. |
| P1-5 · edits left cards in the wrong lens or filter | `state.ts` `cardInView` mirrors 0614's lens and filter predicates. `replaceCard` drops a card that no longer matches and adjusts counts. Where membership depends on the viewer and no viewer ref is known, it re-reads the list. |
| P1-6 · task links did not open; owner and due editing was gone | The Wave A selection is now the workspace's own `selectedCardId` (`company-space-store`), so board links open the inspector. Owner and due edits are restored in the inspector. 0614's Wave A `patch` has no owner or due fields, so these go through the existing native board command, the way status moves do: the full ownership set (participants included, now parsed from the card document) or a dated due, at the card revision. |

P2 cleanups: remembered availability is keyed by the workspace scope (account + company); an unnamed fleet bot reads "Company bot" (localized) instead of an id fragment; the trailing blank line in `memory-server.ts` is gone.

New strings in all 5 locales: `boardDenied`, `taskGone`, `chooseOwners`, `clearDue`, `unnamedBot`.

Regression tests: `board-wave-a/regressions.test.tsx` (13) and two transport cases in `electron/matrix/company-board-wave-a.test.ts` (a >5 KB HTML 404, with and without Content-Length, maps to `missing`; a 2.31 MB five-card page parses).

## Round 3 fixes (Codex Sol R2 P1s)

| Finding | Fix |
| --- | --- |
| P1-2 · a valid grouped read past 32 MiB failed as `unavailable`, and Retry asked for the same size forever | `shared/matrix-company-ai.ts`: a 200 body past the cap (declared or streamed) throws `unavailable` with `errorCode: 'too_large'` (`MATRIX_COMPANY_TOO_LARGE`), which other routes ignore. The Wave A route maps it to a new `WaveAError` `too_large`. `state.ts` `readList` steps the per-group `limit` down `[25, 10, 5, 2, 1]` and asks again; the size that fitted is kept for Refresh, Retry and Load more on that view, and a new lens, grouping, sort, filter or company starts at 25 again. Past one card per group it shows `unavailable` with Retry. A single-card read is at most about 0.5 MiB, well inside the cap. |
| P1-3 · a delayed list answer brought back a card the inspector's 404 had removed | Every grouped read takes a sequence number. `removeCard` (and an edit that takes a card out of the lens) records the newest number issued. An answer to a read issued at or before that number leaves the card out and lowers its group's count. The first answer to a read issued later is the Shell's truth again. |
| P1-4 · Refresh left a linked task that is off the list showing Pending | `useWaveABoard` exposes `refreshTick`, which counts Refresh and Retry presses. `board.tsx` passes it to the inspector, which re-reads its open card whenever it changes. The re-read is stamped later than anything on screen, so a same-revision decision replaces Pending, and Assign is enabled. |
| P1-5 · unsnoozing from the open inspector left Triage short a row and a count | `replaceCard` for a card not on the page re-reads the grouped list when the card is back in view after an edit had taken it out, or when its group is fully loaded but lacks it. The Shell's read then sets the sort position and counts. A move between groups of the active lens still moves the card and both counts locally. |
| P1-6 · owner edit and inactive-channel participants | Kept as is. The inspector uses the same `toggleCompanyBoardOwner` command as the existing board (`company-board.tsx:900`), and 0324 decides participant admission on the server. Changing this needs a backend change. |

Regression tests: six new cases in `board-wave-a/regressions.test.tsx`, five of which fail on the R2 code: step-down 25→10→5 with the size kept for Refresh and Load more and reset on a lens switch; stop at 1 with Retry; a delayed Refresh after a 404; a linked task's same-revision approval on Refresh; snooze then unsnooze in Triage. The sixth covers a move between groups. Two new transport cases in `company-board-wave-a.test.ts`: `too_large` for a declared 33 MiB page and for a streamed one, both through the IPC handler. A plain `unavailable` stays `unavailable`.

## Known gaps / follow-ups

- **Bot names.** Today `agents` is filled only from the shared Chief of Staff. Fleet bots (`company_bots`) show "Company bot" until a roster read exists on the desktop. The follow-up is to pass the Team Space bot fleet roster into `TeamSpaceBoard.agents`.
- **Not exposed yet:** the delegation-contract fields `executorBot`, `acceptanceCriteria`, `spendCeilingMicroUsd`, `executionCategory` and `requiresApproval` are owner/admin writes. They are accepted by the schema but have no UI in this slice. Drag-to-rank (`sortRank`) is also not exposed.
- **No live refresh on the Wave A board.** It has no revision poller yet, so the Refresh button and lens changes re-read. The legacy board keeps its own live refresh.
- **Not checked against prod.** No end-to-end run against `atum-prod` has been done, because the flag is off. Before activation, verify the board against staging with the flags on: `ATUM_TEAM_SPACE_BOT_FLEET_ENABLED`, `ATUM_MATRIX_COMPANY_WORKSPACE_ENABLED`, `ATUM_MATRIX_COMPANY_BOARD_ENABLED`, and `…_EXECUTION_ENABLED` for delegation.
