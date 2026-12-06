# Once-and-done Work consent: desktop UI (REQ-WORK-CONSENT-UX-01 Slice 2B)

Date: 2026-12-06 · Requirement: `REQ-WORK-CONSENT-UX-01` ("Once-and-done account-level Work subscription consent + zero silent
failure"), Slice 2B (UI/UX, copy and components).

Builds on the non-UI Slice 2A commit `fc7ef9a7` (account consent IPC + platform client, `$workAccountConsent` store,
`useWorkAccountConsent`, the `work_consent_required` presentation parser and `useWorkConsentAsk`, `consent_off` kept distinct in
`matrixSubscriptionFallbackWhy`, `WorkRelaySelection.needsConsent`, and the first-run auto-grant). This change adds no networking or
IPC of its own: every read and write goes through those stores and hooks.

Owner direction: simple, plain language for non-technical people, "just works like magic". One consent for the whole account (every
connected AI plan, every Mac, scheduled routines), asked at most once, and never a silent failure.

## What people see

### In chat: the one-click card (`src/matrix/work-consent-card.tsx`)

- When the agent posts a `work_consent_required` notice (S2), a native card sits above the box, in the owner's own assistant chat
  only (never a group, Team Space channel, company conversation, private CoS, app group or app bot). It is a sibling of
  `VideoConsentCard`, without the checkbox: the click is the whole consent.
- Title and sentence depend on `scope` (`all` / `scheduled` / `plan_paused`) and `trigger` (`chat` / `routine`) and name the plan
  by product name (ChatGPT, Claude, Antigravity, OpenCode Go).
- **Allow & Continue** → disabled "Allowing…" with a spinner → one calm "Allowed…" line (or "{Plan} is back on.") that leaves on its
  own after 1.6 s. **Not now** puts it away for that notice.
- A failed allow says "Couldn't reach Atum — try again." and the same button retries. It never reads as "not allowed".
- `app.tsx` feeds `useWorkConsentAsk` the unfolded messages (before `matrixFoldSubscriptionFallbacks`, which hides the notice from
  the transcript), and only while the snapshot belongs to the open room.

### Under a fallback answer: Allow once (`src/matrix/subscription-fallback-line.tsx`)

- `MATRIX_FALLBACK_WHY` is now the shared `MATRIX_SUBSCRIPTION_FALLBACK_WHY`, so `consent_off` gets its own tooltip ("{Plan} wasn't
  allowed for your assistants yet") instead of "unavailable". `model-picker-copy.ts` gained `fallbackWhy.consent_off` in all five
  locales.
- For `consent_off` in an owner-private assistant chat (`allowConsent`), a quiet **Allow once** sits beside "Answered with a
  fallback". One click calls `grantWorkAccountConsent({ alsoWhenScheduled: true, resumePlan: <that plan> })` (the click is on that
  plan, so it also turns that plan back on if it was paused), then shows "✓ Allowed". Saving and failure are said in place.
- An old line whose plan is allowed by now (a confirmed `ready` read, plan not paused) offers nothing.

### Connect sheet (`src/app/connections/connect-sheet.tsx`)

- One account-level sentence replaces the per-Mac one: "Once connected, your assistants can use your AI plans on all your Macs,
  including scheduled routines." (all five locales).
- When the account's consent is already `on` (a confirmed record, no error) and this plan is not paused, the sheet never shows:
  Connect goes straight to the plan's sign-in (`onLeave` + `continueAccountConnect`). An unread, loading or failed read, or a paused
  plan, shows the sheet as before. A device without Work still says where to connect.

### First run (`src/app/connections/first-run-connections.tsx`)

- Under the ask row, a note "Uses your AI plans on your Macs, routines included" shows when an AI plan is connected (on this Mac or
  the account) and the consent read is confirmed and never decided (off, revision 0, no grant, no revoke):
  `firstRunAiPlansPending()`. Revoked, already on, unread or failed: no line (it never promises what Sure won't do).
- The ask runner now reports `hasConnectedPlans()`, so Sure grants the account consent once through Slice 2A's
  `grantFirstRunWorkAccountConsentIfNeeded` (which also refuses to re-grant after a revoke).
- The line is under 60 characters in every locale (the first-run copy rule); the coordinator's longer sentence was shortened for it.

### Settings › Connections › AI plans (`src/app/connections/work-consent-master.tsx`)

- One switch first: **Let assistants use your connected AI plans**, "Across all your Macs and scheduled routines".
- States, each distinct (AGENTS.md §3 rule 4: an error is never shown as off):
  - checking: spinner + "Checking…", no switch;
  - couldn't check: "Couldn't check your AI plan settings." + Try again, no switch;
  - on / off (off says assistants use Atum's models instead);
  - on for chats only (`alsoWhenScheduled: false`): says so, with **Include routines**;
  - a plan paused on its own (`pausedPlans`): one quiet row per plan with **Resume** (keeps the current `alsoWhenScheduled`);
  - a write in flight disables the switch ("Saving…"); a failed write says so beside it and keeps the last confirmed state.
- Off → `revokeAccountConsent`; on → `setAccountConsent({ alsoWhenScheduled: true })`. After a confirmed change the plan rows
  re-read and the automatic pick re-runs.
- Per-plan **Stop using** stays, demoted to a plain secondary button; it now also re-reads the account consent so `pausedPlans`
  shows at once. The switch is hidden on a bridge without `readAccountConsent` (capability absent, not an error).

### Model picker (`src/matrix/work-consent-picker-prompt.tsx`, `model-picker.tsx`)

- `MatrixModelPickerRelay.select` now passes through `needsConsent` / `consentProblem` from `selectRelay`. A saved plan pick that
  still needs consent shows, under the list: one line on why (`revoked` / `plan_paused` / `unavailable`) and **Allow & use {Model}**.
  It resumes the plan when the problem is `plan_paused` or the account read shows it paused. Allowed → one calm line, then it
  clears. A reply that still lists the plan as paused counts as a failure, not "allowed".

## Copy

- New `src/app/connections/work-consent-copy.ts` holds the card, fallback, picker and Settings words in en, vi, ja, zh and zh-hant.
  No consent, provider, relay or subscription jargon. No prices. No internal model aliases (plain model names only).
- `vietnamese-copy-guard.test.tsx` now checks the Work consent copy against the glossary deny-list, checks that no English is left in
  the Vietnamese, and checks that every locale has every key and none is left in English.

## Verification (2026-12-06)

- New suites: `work-consent-card.test.tsx` (all scopes × triggers, every phase, hook end to end, room fence),
  `work-consent-master.test.tsx` (loading / error / on / off / chats only / paused / write failure / in flight, section order),
  `work-consent-picker-prompt.test.tsx`. Updated: `connect-sheet.test.tsx` (skip when on, paused, read failure),
  `subscription-fallback-line.test.tsx` (Allow once), `first-run-connections.test.tsx` (line + Sure grant + 60-char rule),
  `model-picker.test.tsx` (needsConsent prompt), `vietnamese-copy-guard.test.tsx`.
- `npm run typecheck`, `npx eslint --quiet` on touched files, the full desktop Vitest run, `python3 scripts/public_guard.py --base
  origin/main` and `git diff --check`. The commit message has the exact results.

## R2: Sol R1 P1 findings, UI side (on top of Neon's plumbing `5074a207`)

- **P1-1 / P1-6, model picker.** A `selectRelay` reply with `pendingSelection` (model pick or thinking-level change) is not saved:
  the pending pick is dropped from the shared agent-plans store (`failAgentPlansWrite`), the chip keeps naming what answers now,
  and the inline prompt asks. Its click runs `completePendingRelaySelection(pending, { resumePlan })`, which allows, checks the
  receipt covers the plan, and replays `selectRelay`. The saved selection is then acknowledged for every picker of that agent.
  The words differ by case: an account-level allow says it covers every Mac and routine ("Allow & use {Model}"). A paused plan
  says only that plan comes back and the rest stays the same ("Turn {Plan} back on & use {Model}").
- **P1-3, connect sheet.** The skipped sheet calls `completeAccountSignInOnly` and never writes consent, so a chats-only account
  stays chats-only and a revoke during sign-in stands. An `allow`-mode request with nothing to allow just closes. Continue on a
  shown sheet passes `acceptedConsentRevision` (the revision the owner saw).
- **P1-4 / P1-7, fallback line.** "Allowed" is derived from the live `$workAccountConsent` through `workConsentReceiptSatisfies`, so
  a later revoke brings the action back. On an `on` account with this plan paused, the button reads "Turn {Plan} back on" and
  sends `{ alsoWhenScheduled: <current>, resumePlan }`. Otherwise "Allow once" is account-level, says so in its tip, and sends
  `{ alsoWhenScheduled: true }`. A receipt that does not cover the plan is an inline, retryable failure.
- **P1-5, strict room check.** `useWorkConsentAsk` gets `ownerUserId` and the chat's assistant (`matrixAssistantChatUserId`), and the
  fallback line's `allowConsent` uses `isOwnerPrivateAssistantRoom(room, ownerUserId, assistantUserId)` and requires the sender to
  be that assistant. A room with a third person never shows either. A redacted source notice removes the card at once.
- **P1-6, first run.** When Sure's allow fails (`recordWorkAccountConsentError`), the ask row keeps "Couldn't allow your AI plans."
  with Try again. Try again reruns `grantFirstRunWorkAccountConsentIfNeeded`, the same never-re-allow-after-revoke rule.
- Tests: picker pending model pick + pending thinking level (no save before the allow, replay after), skipped sheet writes no
  consent (on and chats-only, revoke mid-sign-in), Continue honours a mid-sign-in revoke, fallback live revoke / resume keeps
  chats-only / unsatisfying receipt, 3-person room + redaction, resume keeps chats-only on the card, confirmed card reasks after a
  revoke, first-run visible retry.

## R3: Sol R2 P1 findings, UI side (on top of Neon's plumbing `99647431`)

- **P1-2, first-run Try again.** It now passes the first run's account guard:
  `grantFirstRunWorkAccountConsentIfNeeded(undefined, currentAccount)`. A Try again whose per-plan checks are still running when
  the first run moves to another account never writes. The regression test fails without the guard.
- **P1-3, first-run plan list.** Signing in from the onboarding list is sign-in only. The default `connect` calls
  `continueAccountConnect(request, undefined, { skipConsentGrant: true })`, so it never allows account-wide (scheduled) use. The
  consent step is Sure's, or the connect sheet's. The regression test fails without the fix.
- **P1-4, Stop using.** It calls `pauseWorkPlanConsent(plan, bridge)`, which records the mutation before re-reading. A read already
  in flight at the same revision cannot clear the new pause when it answers late. The regression test fails without the fence.
- **P1-5, fail-closed single-plan resume.** Card and picker tests now give a confirmed or freshly read `on` record. New card tests:
  a fresh read keeps a chats-only account chats-only, and a revoked or never-allowed account is refused with no write. With no
  record and no way to read one, the resume is refused too. A refused resume on an account that is off now says so plainly ("Your
  AI plans are turned off. Turn them on in Settings › Connections first."), never "Couldn't reach Atum" (`card.accountOff`, five
  locales; `WorkConsentCard` takes the hook's `error`). The picker's thinking-level test reads a chats-only account and checks the
  resume keeps `alsoWhenScheduled: false`.

## Deferred / known follow-ups

- The composer chip does not yet carry the picker's consent ask when the picker is closed. The in-chat card and the fallback line
  cover that path.
- iOS parity is Slice 3B (`atum-mobile-client`).
- Not pushed, no PR: the coordinator's cumulative cross-family review (Sol) runs next.
