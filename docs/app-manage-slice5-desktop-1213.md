# Integrated app panel: Connect, Reconnect and Agree again, slice 5 (desktop) · December 13, 2026

Owner request (2026-12-12): "yes let's do the account management and settings section too, make it
standard across all apps". Plan: account-settings plan revision 3 (coordinator session memory
`integration-seams-1212/account-settings-plan.md`, §4.4, §4.5, §5, §6, §7, §8.1, §8.6, R3 "P2
Recovery"). Desktop lane L3, slice 5, on top of slices 1–4 (#359, #366) and the copy lock. Built,
not live: local commit only, no push, PR, CI or release from this lane.

Nothing names an app. Every branch reads a declared field (`bot`, `intake_profile`, `link.mode`,
`bot.guest_enabled`, `bot.disclosure_version`) or the bot status read.

## Adopted, not rebuilt

- **The chat's setup card is the only flow.** The panel adds no OAuth, link or consent call. Its
  Connect, Reconnect and Agree again buttons use the panel's existing hand-off to the chat
  (`onBackToChat`, the same action as the home's single Connect button and the page view's
  `onConnect`), which closes the workbench onto the chat where `AppBotSetupCard` runs.
- **One reachability predicate, shared.** `src/matrix/app-bots/setup-reach.ts` (new):
  - `appBotSetupMounted({ hasBot, botApiRoom, directIntake })` is the exact condition `app.tsx`
    mounts the setup card on (`recipientApp?.bot && (!botApiRoom || directIntakeApp?.app_id ===
    recipient)`). `app.tsx` now calls it at that mount, and the panel calls it with the panel's
    `botApiRoom` and `intake_profile !== undefined` (the panel's app is the bot of this exact
    direct room, which is how `app.tsx` selects the direct-intake app).
  - `appBotSetupGuest(app)` and `appBotSetupUpdateOnly(app, consentAccepted)` are the card's own
    guest path and its "update Atum, nothing to press" branch. `setup-card.tsx` now reads both
    helpers instead of inline copies, so the card and the panel cannot drift.
  - `appBotSetupReach({ app, status, mounted })` says which card step is reachable, action by
    action: `consent` when consent at the current disclosure is missing (guest-enabled cards only
    while the guest state is `start_required`); `connect` for an `external_account` app not linked
    (guest-enabled cards only once the guest state is `ready`, which is when the card shows its
    optional Connect). Update-only and unmounted cards reach nothing.

## Display mapping (`account-state.ts`)

- `AccountView` (state rows) gains `connect: { action: 'connect' | 'reconnect'; reachable } | null`.
  It is set only in a confirmed, fresh, not-linked state: `connect` for `never_linked`, `reconnect`
  for `unlinked` (a guest row takes its action from the underlying link). Never in the linked rows,
  `loading`, `cantCheck`, `stale`, `unknown`, or while the reach is still being read.
- `PermissionView` (state rows) gains `agreeAgain: { reachable } | null`, set only for a fresh
  `notGiven` (required, or accepted at an older disclosure) or `withdrawn` (revoked).
- The reach comes from `useAppManage` (`setupMounted` input): unmounted card or failed status read
  → unreachable; status read in flight → unknown (nothing drawn); fresh status → `appBotSetupReach`.
- **Fresh state on return.** The hand-off calls `manage.handOff()`, which retires the last Disconnect
  or Withdraw outcome line (`announce: false`; clean-up facts are kept). Reopening the panel runs the
  existing reconciliation, so the screen shows only the new reads. A confirmed withdrawal's "done"
  line is also no longer drawn once the permission reads allowed again.

## Screens (`manage-sections.tsx`)

- Account: reachable → a primary **Connect** / **Reconnect** button with the hand-off line under it
  (`aria-describedby`); unreachable → the "can't connect from here" line, no button. A Bot API room's
  existing own-sign-in line stays.
- Permissions: reachable → **Agree again**; unreachable → the "can't allow from here" line.
- A disabled Connect, Reconnect or Agree again button is never drawn. The panel home and its single
  Connect button are unchanged.
- `panel.css`: `.app-panel-manage-actions--handoff` stacks the line under the button; the existing
  wrapping rules keep both inside 280 px.

## Copy

Six locked keys from `account-settings-copy-l0.md` (slice 5), EN/VI verbatim, `ja`/`zh`/`zh-hant`
reading English: `account.connect` (Connect / Kết nối), `account.reconnect` (Reconnect / Kết nối
lại), `account.connectUnavailable`, `account.connectInChat`, `settings.consent.agreeAgain` (Agree
again / Đồng ý lại), `settings.consent.agreeUnavailable`. Asserted verbatim in `panel-slices.test.tsx`.

## Verification (Node 24, apps/desktop)

| Check | Result |
| --- | --- |
| `vitest run src/matrix/app-bots` | 22 files, 391 tests, all pass (new: `setup-reach.test.ts`; slice 5 blocks in `account-state.test.ts` and `panel-slices.test.tsx`) |
| Slice-5 component tests without the panel wiring | 5 fail (the tests detect a missing hand-off) |
| `tsc -p tsconfig.electron.json --noEmit` | clean |
| `tsc -p . --noEmit` | 9 errors, all pre-existing (`@assistant-ui/react-streamdown` missing, shiki/markdown); 0 in touched files |
| `tsc -p tsconfig.consumer-browser.json --noEmit` | clean |
| ESLint on touched files | 0 errors; 0 findings on changed lines |
| `bash scripts/pre-push-public origin/main HEAD`, `git diff --check` | pass |

Not run here: `src/matrix/app.test.tsx` cannot load in this checkout (same missing
`@assistant-ui/react-streamdown`); the `app.tsx` change is a call to the extracted predicate,
pinned by a source test. Real-Chromium screenshots of the Account and Permissions screens at 280
and 380 px were not produced (the existing `app-panel.browser-proof.mjs` covers the home only);
CSS wrapping is asserted in `panel-slices.test.tsx`. Electron suites that need the Hermes runtime,
Python `dotenv` or `launchctl` fail in this environment independent of this change.

## Review R1 fixes (Sol, two P1s)

- **P1-1, Agree again returned to a card that still read "allowed".** Withdraw changes consent
  without changing anything the already-mounted `AppBotSetupCard` reads by, so a completed card kept
  its old answer and drew nothing. New `setup-refresh.ts`: a hand-off generation keyed by the card's
  own scope (owner, device, room, app id, app version) through React `useSyncExternalStore`.
  `manage.handOff()` (Connect, Reconnect, Agree again) raises it; the card's existing first-read
  effect depends on it, so that exact card resets and reads again from the start. Another account,
  device, room or version keeps its own generation and never reads on someone else's hand-off.
- **P1-2, direct-intake reach ignored the setup read the card needs.** A direct-intake card reads
  `botIntakeSetup` together with the status (`Promise.all`) and shows nothing if it fails; it draws
  Connect only for `connect`. `useAppManage` now reads the same scoped setup in the same
  reconciliation (same ticket), at the card's target (`appBotIntakeTarget`, now shared by both).
  Reach: setup read in flight → unknown (nothing drawn); failed, refused or unavailable → known
  unreachable (the locked unavailable lines, no button); answered → `appBotSetupReach` with
  `directSetup`, where Connect needs `connect` and Agree again needs only the answer (the card's
  Start chat). Non-direct-intake apps, guest cards and ordinary Bot API rooms are unchanged.
- **Seam tests** (`setup-seam.test.tsx`) mount the production panel beside a continuously mounted
  production `AppBotSetupCard`: Withdraw → Agree again → the same card offers Start chat; a failed
  setup read → both unavailable lines; current consent with `waiting` → no Connect; healthy direct
  Connect → the card's Connect starts the link; healthy direct Agree again → Start chat. Against the
  pre-fix sources 4 of the 5 fail (the fifth is the healthy-path no-regression check).

| R1 check (Node 24) | Result |
| --- | --- |
| `npm run --workspace apps/desktop typecheck` | exit 0 (renderer, Electron, consumer browser, client boundary) |
| `vitest run src/matrix/app-bots` | 23 files, 397 tests, all pass |
| Seam tests against pre-fix sources | 4 of 5 fail |
| ESLint on touched files | 0 errors |
| `bash scripts/pre-push-public origin/main HEAD`, `git diff --check origin/main..HEAD` | pass |

## Not in this slice

iOS slice 5 (lane L4; needs slice 2 live per app). Live acceptance (two accounts, second device).
