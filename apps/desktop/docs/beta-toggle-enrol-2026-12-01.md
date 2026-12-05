# Settings Beta switch enrols the account (2026-12-01)

**Owner, 2026-12-01:** beta features (Team Space, hires, skill purchases) are for beta-enrolled
accounts, and the Settings Beta switch should enrol the account. The owner had switched Beta on and
expected Team Space to appear; before this change the switch only picked the update channel.

Follows `beta-features-2026-11-25.md` (how beta is read). Platform contract:
`spec/account-beta-features.md` on the platform branch `feat/account-beta-features`.

## What changed

Settings › General › Updates has one Beta switch, "Get new features and builds early."

| Action | Result |
|---|---|
| Turn on | Picks the beta update channel and sends `PUT /api/matrix/v1/account/beta {"beta":true}`. The answer is applied at once, so Team Space and hiring switch from "Coming soon" to active without a restart. |
| Turn off | Picks the latest channel and sends `{"beta":false}`. |
| Account enrolled elsewhere (phone, operator) | The switch shows on. Turning it off writes only the account, because the channel is already latest. |
| Platform refuses (400/403) | The channel choice stands. `/me` is read again, the last confirmed value stays, and a quiet note says "Could not change beta features for your account." with "Try again". Not retried on its own. |
| Paused (503), offline, lapsed sign-in | The same note. The choice is kept per profile and sent again after the next sign-in or refresh `/me` read. |
| First sign-in after this update with the beta channel already on | Enrols the account once per profile. Later mismatches (for example, an opt-out on the phone) are not undone by this Mac's channel. |

The switch is disabled while the account write is in flight (10 s timeout). It never shows a
spinner.

## Code

- `electron/matrix/domain.ts` `writeAccountBeta`: the PUT, using the domain bearer, `redirect: 'error'`,
  and a 1 KiB response bound. It returns `{betaFeatures}` or `{failed: 'refused' | 'retry'}` (type in
  `shared/beta-features.ts`).
- `electron/matrix/account.ts` `setBetaFeatures`: gets the grant, writes, and drops an answer that
  outlived the sign-in.
- `electron/matrix/ipc-policy.ts` `parseMatrixBetaFeaturesSet`: the `betaFeaturesSet` UI request
  carries exactly `{kind, enabled: boolean}`. The bearer never leaves main.
- `electron/matrix/main.ts`, `ui-preload.ts`, `shared/matrix.ts`: `setBetaFeatures(beta)` on the UI bridge.
- `src/matrix/beta-enrolment.ts`: `setAccountBeta` (send, apply, or refresh `/me` on failure) and
  `reconcileAccountBeta` / `reconcileAccountBetaOnRead`, which run after each landed `/me` read and
  wait for the update status if it has not arrived.
- `src/store/beta-features.ts`: `$betaEnrolment` (idle, saving or failed, per profile), plus the
  persisted unconfirmed choice and the one-time channel check, stored beside the atom.
- `src/matrix/surface-sources.ts`: a `/me` read that a write overtook is dropped. A read that lands
  goes on to the reconcile.
- `src/matrix/updates/presentation.tsx`, `desktop-settings.tsx`: one switch, `checked = channel beta || enrolled`.
- Copy: new keys `earlyAccess`, `earlyAccessHelp` and `earlyAccessFailed` in five locales. They are
  not in `phone-export-keys.json`, so `packages/mobile-design-exports/dist` does not change. The
  old `beta` and `betaHelp` keys stay for the phone's update row.

## Verification

- `npm run typecheck` (check:boundary plus the three tsc projects) passes.
- `eslint --quiet` on the changed files reports one error, at `shared/matrix.ts` (`agentScreen`
  `import()` type, line 2177). It was already there, and that line was not touched.
- vitest: `beta-enrolment.test.ts` (new), `updates/presentation.test.tsx`, `surface-sources.test.ts`,
  `electron/matrix/domain.test.ts`, `ipc-policy.test.ts`, plus the neighbouring Settings, app and
  account suites: 15 files, 1044 tests, all passing.

## Not done / follow-ups

- The phone needs its own switch against the same route (atum-mobile).
- The desktop release must ship after the platform Shell with migration 0585 and the PUT route.
  Until then the PUT fails, the note shows, and the choice is retried at each sign-in.
