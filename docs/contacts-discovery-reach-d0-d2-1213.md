# Contacts auto-connect disclosure (D0) and assistant reachability (D2) — Desktop, 2026-12-13

Requests: `REQ-CONTACTS-AUTO-SIGNUP-01` (Track 1A) and `REQ-AGENT-DEFAULT-REACHABILITY-01` (Track 2A).
Plan: `plan-contacts-discovery-and-reachability-v1-20261213` Rev 3 (§4.6, §6.1–§6.9, §10, §13.1–§13.2).
Copy: `copy-contacts-discovery-reach-v1-20261213` (W4 lock, 196 keys × 5 locales).
Platform wire includes #1220 (migration 0643 at `0797073fb`) and #1229 (migration 0645 at `fb4e8af98`).

State: built, not live. Everything is dark-shipped: nothing is drawn until Shell answers with the reach
fields (`ATUM_MATRIX_CONTACT_REACH_ENABLED`), and the D0 notice only says what the account's own
Personal Contacts book shows.

## Copy

`apps/desktop/src/matrix/contacts-discovery-reach-copy.ts` carries all four sections of the lock (D0, D1,
D2, D3) verbatim, NFC, with the iOS positional tokens (`%1$@`, `%2$@`, `%1$lld`, `%2$lld`) kept as written.
`formatReachCopy` fills them by index. The fixture `src/matrix/__fixtures__/contacts-discovery-reach-copy-lock-v1.json`
is generated from the lock table and the test compares every key and locale to it, plus token parity,
jargon, exclamation, apostrophe and visitor-neutrality checks. D1 and D3 reuse the same module.

Labels the lock does not carry are reused from locked tables: "Cancel" from Personal Contacts copy
(`cancelAction`), "Dismiss" from this lock's `suggestionsDismissAction`, "Already saved…" from
`keepAlreadyKeptNotice`. No string is hardcoded.

`packages/mobile-design-exports/dist` was not regenerated in this change.

## D0 — invitation accept disclosure

Desktop accepts a ready personal invitation by itself (`contact-invites.ts`); the plan keeps that flow
unchanged (§4.6). The accept surface is therefore the chat it opens:
`src/matrix/contact-invite-accepted-notice.tsx`, rendered above the composer of the direct chat with the
inviter, for the account that accepted.

- A link is bound to the ready account before redemption. Only the current request can open a chat.
  Notices are kept separately by inviter for that account and cleared on sign-out. Dismissing one leaves
  the others alone.
- After an accept, the book is read again (waiting for any read already in flight, which may predate the
  accept). The outcome is recorded only after a successful, applied list in the same account generation.
  A failed refresh shows no notice. A later contact edit cannot change the recorded outcome. Possibilities include
  - `added`: post-accept line, the Personal Contacts-only disclosure (never a company or Team Space;
    remove or block anytime) and the Keep note for assistant reach;
  - `already`: the inviter was saved before;
  - `full`: the 500-contact book is full;
  - `skipped`: not added (server switch off, a refused direction, a replay).
- Provenance: `PersonalContact.origin` (`invite` | `manual`) is parsed when the v2 wire sends it and is
  absent on v1. Without it, a contact created at or after the accept (2-minute clock slack) counts as added
  by it. The chat info card shows "Added via invitation" (with the locked hint) only for `origin: 'invite'`.
- Desktop still sends v1 contact reads; D1 moves reads to `Accept-Version: 2` with Keep (W3).

`CONTACT_AUTO_CONNECT_ENABLED` may go on once W1 is live and this ships (§13.2).

## D2 — assistant reachability

The shared decoders and native client implement the following Shell calls.

| Call | Route | Body |
| --- | --- | --- |
| read | `GET /api/matrix/v1/agents/:assistantId/access-policy` | none |
| update | `PUT /api/matrix/v1/agents/:assistantId/access-policy` | `{expectedRevision, audienceMode, contactsReach, contactMonthlyMicroUsd?, contactsMonthlyBudgetMicroUsd?}` |
| block | `POST /api/matrix/v1/agents/:assistantId/contacts/block` | `{visitorMxid, blockAllAssistants, leaveRoom: true}` |
| list-blocks | `GET /api/matrix/v1/agents/:assistantId/contacts/blocks` | none |
| unblock | `POST /api/matrix/v1/agents/:assistantId/contacts/unblock` | `{visitorMxid, unblockAllAssistants?}` |

- The path parameter named `assistantId` takes the **agent principal UUID**. Platform
  `matrix-authority.ts` passes it to `matrix-strangers.ts` unchanged. Migration 0643 looks it up as
  `assistants.principal`. The roster's separate `assistantId` identifies the assistant record and
  indicates that this account has an authorized record. Tests use different UUIDs for the two fields.
- The limit fields round-trip six decimal places, preserving sub-cent amounts when another limit changes.
- Bearer only, no cookies, no redirects, no query string; bodies are rebuilt in main from validated fields.
- IPC: `kind: 'assistant-reach'`, `op: 'read' | 'update' | 'block' | 'list-blocks' | 'unblock'`, closed envelope, `userId`+`deviceId`
  fence (`ipc-policy.ts`, `main-assistant-reach.ts`, `ui-preload.ts` `assistantReach`).
- Dark-ship: `404/405/501` → `unsupported`; bare `503 matrix_503` → `disabled`; a policy without the five reach
  keys → `supported: false`. All three draw nothing. Any other failed read shows the locked
  `reachReadErrorBanner`, including 403 and detailed 503 responses. Shell uses the same bare 503 for a
  closed flag and some internal failures, so those cases cannot be distinguished. A write answered
  without the reach keys is reported as not applied.
- Errors: `409` `funding_required`, `payment_selection_required`, `assistant_not_ready`,
  `budget_below_allocated` (with `allocatedMicroUsd`), other `409` → `conflict` (the panel re-reads);
  `429` with `Retry-After`.
- `only_me` with `contactsReach: true` is refused by Shell, so turning reach on from `only_me` writes
  `audienceMode: 'friends'` (the "saved contacts" audience). Turning off keeps the stored audience.

Owner surfaces:

- Assistant card → "Who else this assistant talks to" → **Contacts reachability**
  (`assistant-card/contacts-reach-row.tsx`). Off by default. The switch opens a confirmation with the
  per-contact cap and monthly total (OD-6 defaults US$0.50 / US$10), prepaid-Protons-only billing (OD-2),
  friends-style answers, the Keep requirement for invitation contacts (OD-7), and that saved people can tell
  they are saved (§6.8). Turning off has its own confirmation. When on: limit fields, reserved and spent
  this month, and the non-recycling note; a cap above the total is refused locally.
- Person card (chat info, `contacts/assistant-access-section.tsx`): status badge for the primary assistant
  — blocked here, access off, keep first (invitation contact), or allowed with its monthly cap — and
  **Block from assistant** with "Also block from all of my assistants", via the native `Dialog`.
  Without contact provenance, an enabled policy alone cannot confirm eligibility. The card keeps
  Block available and omits the positive badge. An all-assistants receipt applies across primary changes.
- New contact saves show the locked disclosure only after the policy and block list confirm access.
  An unavailable read displays the locked error and leaves contact saving available.

### Persistent blocks and unblock, 2026-12-14

The person and assistant cards share the Shell list for each signed-in account, device and assistant.
The last subscriber leaving drops that list. Reopening fetches it again. When 0645 returns both local
and global rows for a visitor, the cards show one global entry. A local unblock can leave a global
block active. In that case the dialog requires another confirmation to clear all assistants. Only a
confirmed unblocked receipt shows success. A global unblock reporting any residual block is invalid.

The renderer allows one pending write per account and visitor. A successful receipt updates affected
ready lists. A concurrent refresh or remount triggers a fresh read so an older response cannot erase
other visitors or restore stale state. Disabled routes hide block controls and suppress access claims.

Local verification covered 294 tests across 18 suites, including overlapping reads, account changes,
duplicate submissions, disabled writes, both cards, locked copy and the overlay inventory. The desktop
client boundary passed. No rollout changes were made.

## Decisions and known limits

- **"Block contact"** (block the person from you and your assistants) is not wired: it is a different
  action (Matrix ignore plus all assistants) with its own copy; the existing chat Block stays as is.
- Visitor-facing refusal copy (3C) and the visitor "Message their assistant" start belong with the
  visitor start route (`ownerMxid`), not built here; the copy is in the module for that slice.
- `contactsReach` shown is effective reach (`contactsReach && audienceMode !== 'only_me'`, plan §6.1).

## Review verification (local, 2026-12-13)

The independent comparison against the W4 Markdown tables matched all 196 keys and 980 strings.
Focused regressions passed in eight suites (105 tests), covering distinct roster identifiers, money
precision, disclosure, account and request changes, overlapping reads, failed refreshes, dismissal,
late writes, block scope and person changes. No server switches or deployment changes were made.

## Builder verification (local, 2026-12-13)

From `apps/desktop`:

- `npx vitest run` on the contacts, copy, D0 notice, contact-invites, assistant-card, person-info-panel,
  invite-join-flow, shared contacts, Electron contacts, assistant-reach, ipc-policy, ui-preload,
  account-domain, main-owner-device-repair, bot-comms-ipc-account and overlay-inventory suites:
  32 files, 771 tests passed.
- `npx tsc -p tsconfig.json --noEmit`, `npx tsc -p tsconfig.electron.json --noEmit`,
  `npx tsc -p tsconfig.consumer-browser.json --noEmit`: clean.
- `npm run check:boundary`: passed.
- `npx eslint` on every new and modified file: 0 errors; no warnings in new files or in changed hunks.
- Broader sweep (`vitest run src/matrix electron/matrix shared src/components`): 1183 files passed,
  21074 tests passed; 18 failures in 5 files unrelated to this change and environmental: the worktree has no
  `.venv` (`mac-job-runner`, `mac-job-startup`, `conversation/jobs`: python spawn `ENOENT`;
  `setup-methods`: `No module named 'dotenv'`), and `message-time` (ICU Vietnamese weekday `Th 2` vs
  `Thứ 2`) fails identically on the unmodified base checkout.
