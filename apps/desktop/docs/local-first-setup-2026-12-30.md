# First chat and Connections on the Mac

First chat and Settings share the plan list, service choices and connection
status. A person can skip either step. No second Mac is required.

## Plan status

Work supplies the local provider state. Use the existing login for each
installed provider. Signing in to Atum leaves plan access unchanged. The
separate opt-in applies across the account, including other Macs and routines.
Keep secrets, machine paths and provider responses out of chat and the UI.

- A verified plan identifies its Mac. An explicit sign-out offers sign-in.
- Loading, a failed read and a missing provider give distinct states.
  Keep confirmed rows during a partial read and drop stale actions.
- When Work is unavailable, direct the user to Devices & Macs. A failed
  probe must never start a paid fallback or report a plan as disconnected.

## Google

`shared/matrix-google-connections.ts` projects grant metadata into the
same view for first chat and Settings. The main process verifies the
account and browser handoff in `electron/matrix/google-connection-boundary.ts`.

- The first press during a pending account read only checks status. Always
  disclose the requested access before opening Google. An unavailable source
  or a failed read cannot prove that an account is disconnected.
- If Google says the app isn’t verified, first chat and Settings tell the
  person to go back. Never explain how to continue past that warning.
- A hosted `atum.google-connection/1` server requires the full grant. Show
  the full-access notice. Service switches in the app control usage separately.
- Offer read-only service selection only after an explicit
  `atum.google-connection/3` response with `readOnlyConnectEnabled` set to
  true. Verify the selected Gmail, Drive and Calendar scopes against the
  browser request. No extra grants or automatic fallback to full access.
  Disabled setup still allows inspecting and disconnecting existing grants.
- Confirm a disconnect against the displayed revision. A stale response
  cannot replace the active account. Disconnect a full grant before switching
  to read-only. Unconfirmed revocation remains retryable.
- A browser launch cannot establish a grant. Recheck the revision on return.
  If it stays unchanged, retain the previous grant and preserve source
  opt-outs. Keep local legacy Google status separate from hosted permissions.

## Verification

Use Node 24 and a clean install with the repository lockfile. From the
repository root run the following with an isolated test home.

```sh
npm run typecheck --workspace apps/desktop
cd apps/desktop
node scripts/check-client-boundary.mjs
vitest_local() {
  node ../../node_modules/vitest/vitest.mjs run --maxWorkers=1 --no-file-parallelism "$@"
}
vitest_local electron/matrix/google-connection-boundary.test.ts electron/matrix/ui-preload.test.ts electron/work/surface/local-plans.test.ts shared/matrix-google-boundary-copy.test.ts
vitest_local electron/work/surface/plan-capabilities.test.ts
vitest_local --project ui src/app/connections src/matrix/google-connection-settings.test.tsx src/matrix/settings-index.test.tsx src/matrix/settings-revamp.test.tsx src/matrix/first-run-card.test.tsx src/matrix/playground src/matrix/vietnamese-copy-guard.test.tsx src/matrix/native-mac-reach.test.tsx
vitest_local --project ui src/matrix/app.test.tsx -t 'Company AI honesty and Turn into task in a company channel|Google|welcome|first run|first-run'
```

The type and boundary checks passed. The four selections passed 158, 9,
511 and 48 tests respectively. The last command selects part of the App
suite, including Teams. The tests use synthetic role addresses and browser
and provider fixtures. Live consent, actual subscription login, packaged
startup and cross-device use require separate acceptance.

The current mobile design export is a reviewed snapshot. Refresh it via
its producer and review the resulting pin before using new copy on mobile.
