# New-user flow NF-2: un-gate the first chat, de-ambush minute one (2026-12-08)

`REQ-NEW-USER-FLOW-LEAN-01`, slice `NF-2`. Owner decision **B2** (locked 2026-12-07 19:10 ICT), Astra
amendments **#1** (conditional server-side consent, honest persistent-scope copy) and **#6** (account
state vs device capabilities, Google fence before OAuth). Builds on NF-1 (#298). Platform prerequisites
were live before this slice: the `0605` backfill had 0 unbackfilled active owners, and `0616`
(`onlyIfUntouched` on `work_account_consent_set`) was live on the prod DB and `atum-shell-prod`.

## What changed for people

- **The launch opens on the live chat.** The launch screen waits only for sign-in and chat sync and the
  account steps that finish a sign-in (recovery key, unfinished account). The assistant roster, a
  starting assistant and Work's AI plans load inside the open app: their rows, chats and model chips
  say so and keep retrying. Before this slice the screen waited up to 20 s for assistants and 15 s for
  Work on every cold start. The 2.6 s brand hold stays, and a key or click skips it.
- **Minute one is two actions, from T=0.** Beside Atom's welcome, from the first frame, never
  waiting for the welcome:
  1. *Only when an AI plan is found and the account's consent is untouched:* "Let Atom and your
     routines use your Claude plan?" The line under it says the choice holds for the whole account,
     every connected plan, all Macs and scheduled routines, until it's turned off in Settings ›
     Connections. Buttons: **Allow** · Not now.
  2. **Connect Google** (Gmail, Calendar and Drive) · Not now.
- **Nothing else is asked in minute one.** No Folders prompt, no Full Disk Access (and the app
  restart it needs), no browser import (Touch ID), no Mac admin password. Folders, Messages and
  "Let Atom use this Mac" stay in **Settings › Connections**. The Messages line there now says Atum
  has to restart after Full Disk Access is turned on.
- **No "Allow once" anywhere.** The consent is persistent and account-wide, so every surface says that
  (the chat card, the fallback-line button, the model picker, the first-chat opt-in) in all 5 locales.
- **No price on day one.** The check-ins first mention no longer shows "≈ N Protons a day".
- **Plain Mac copy.** Mac setup errors no longer mention "SSH files", tunnels or raw error codes.

## How the opt-in stays safe (Astra #1)

The first chat writes `work_account_consent_set` with `{ alsoWhenScheduled: true, onlyIfUntouched: true }`.
Platform `0616` checks account **and** legacy per-plan history under the owner advisory lock and refuses
any account that already decided, with PT409 / HTTP 409 `work_account_consent_already_configured`.

- Two Macs racing: one write wins; the other gets the 409, shows "Your account already has an AI plan
  choice…", refreshes the real record and never retries.
- A plan revoked earlier that this Mac does not detect (the account still reads revision 0): the server
  refuses, so it is never silently re-granted.
- An answer that lands after an account switch (success or refusal) is dropped (consent epoch + first-run
  account guard).
- An unreadable consent shows no opt-in and is never shown as "off" (`$workAccountConsent` keeps
  `record: null`, `status: 'error'`). A failed write says so, with Try again.
- Settings keeps the deliberate re-allow after a revoke (`onlyIfUntouched` omitted).

This server guard is what let the desktop **drop the legacy per-plan read loop** (`readPlanConsent` over
every connected plan) and the connected-plan atoms that fed it.

Wire: `WorkAccountConsentSetInput.onlyIfUntouched?: true` (`shared/matrix-work.ts`), strict IPC parser
(only `true`, never with `resumePlan`), preload forwards it, and the device-services client
(`electron/work/surface/platform.ts`) maps the 409 to an error whose **message** is the code, so it
survives Electron's IPC hop.

## Account state vs device capabilities (Astra #6)

- Unchanged and still covered by `shared/matrix-first-run-eligibility.test.ts`: a v1-only marker
  (`{"folders":"declined"}`, which the phone writes too) reads `existing`, so the account welcome is
  never replayed. Offline, degraded or partial sync reads `unknown`, so no marker is written.
- Minute one no longer asks for any per-device OS permission. A second Mac shares the account consent
  and gets its local permissions only in context or in Settings.
- Google Connect still awaits `io.atum.google_fence` publication before OAuth
  (`electron/matrix/google-connections.ts` `run(..., 'consent')`). New test: a failed publication, or
  an account switch while it is in flight, makes 0 browser opens and 0 provider calls.
- Cloud `admit` + local lease handoff are untouched.

## What was removed

| Area | Removed |
| --- | --- |
| Sure cascade | `FIRST_RUN_SURE_ORDER`, `FirstRunSureStep`, the runner registry (`registerFirstRunAskRunner`, `FirstRunAskRunner`), `FIRST_RUN_RUNNER_WAIT_MS` (5 s), `runFirstRunSure`, `runFirstRunGoogle`, `confirmFirstRunGoogle`, `firstRunNotNow`, `firstRunChoose`, `firstRunNextStep`; `firstRunPendingSteps`, `firstRunProgressLine`, the `AskRow`; ask phases `running`/`google` and `choosing` |
| Welcome gate | `firstRunStage` / `FirstRunStage` and the `hidden` presentation: the row no longer waits for the welcome or the quiet state |
| Legacy consent loop | `grantFirstRunWorkAccountConsentIfNeeded` (read + per-plan loop + write), `setFirstRunHasConnectedPlans`, `setFirstRunAccountHasConnectedPlans` and their atoms |
| Duplicate consent UI | `work-consent-picker-prompt.tsx`: the card, picker and first-chat opt-in all render one `WorkConsentPrompt` (`src/matrix/work-consent-card.tsx`) |
| Launch waits | `MATRIX_LAUNCH_START_WAIT_MS` (20 s), `MATRIX_LAUNCH_WORK_WAIT_MS` (15 s), the `$work` read and the wait clock in `startup-screen.tsx` |
| Copy | first-run `ask.{sure, choose, reading, fullDisk, next, thisMac, connected, aiPlans}`; `workConsent.firstRun.tryAgain`; `fallback.allowOnce` (now `allow`); check-ins `cost` + `matrixCheckInProtons` |

Kept dormant per Astra #5: upstream Hermes onboarding files, `first-run-greeting*` (NF-4 replaces
them with a server-authored welcome), `starter-*`.

## Judgment calls

- **Google already connected at T=0** (a reinstall): the prompt-free pass connects it and the row
  settles "Google · Connected" **without** starting first learning. Starting learning closes the welcome
  card before the welcome seed is sent. Learning still starts from the person's own answer: Connect
  Google, or Not now when something is connected. NF-4's server-authored welcome removes this
  constraint.
- **No Google row** (not offered, or the source read failed): the row settles, so the check-ins and Mac
  sources notices do not wait on it. The prompt-free pass still retries a failed read on focus. Only Not
  now stops that pass.
- **The opt-in's Not now is per window.** It isn't persisted, so a fresh first-chat mount asks again
  while the account is still untouched. It never writes.
- **No `includeHistory` read.** The opt-in shows from the plain record (revision 0, no timestamps). A
  legacy-revoked account can still see it, and clicking Allow gets the honest "already has a choice"
  line from the 409 rather than a grant. That saves an extra read and its parser on every first chat.
- Settings Mac copy still names macOS's own **Remote Login** setting where the person has to find it in
  System Settings. Only Atum-internal jargon was removed ("SSH files", "tunnel", raw codes).

## Verification (local, 2026-12-08)

- `npm --workspace apps/desktop run typecheck`: exit 0 (boundary + 3 tsconfigs).
- `eslint --quiet` on all 36 changed TS/TSX files: 0 errors.
- `vitest src/matrix/app.test.tsx`: 548/548.
- `vitest src/app src/i18n shared electron/work electron/matrix/google-* electron/matrix/main-work.test.ts src/matrix/{first-run,startup,work-consent,model-picker,subscription,check-in,native-mac,google,quiet-launch,launch}*`:
  4746 passed, 1 failed. The failure is `shared/setup-methods.test.ts`, environmental: local
  `python3` has no `dotenv`. It is pre-existing and NF-1 recorded it on base too.

## Follow-ups

- NF-4: server-authored welcome. It deletes `first-run-greeting-sender.tsx` and the greeting retry
  ladder, and lets learning start without waiting for the person.
- Just-in-time contextual cards for Folders, Messages and Mac control, asked when a request needs them
  (B2). Today they are reachable in Settings › Connections.
