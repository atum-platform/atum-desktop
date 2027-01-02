# Device hub 4401 reconnect without redundant epoch rotation

## Behavior

- In `apps/desktop/electron/matrix/device/cloud-agent.ts`, automatic hub close
  `4401` recovery now calls `enrollment.ensure(bound.owner, signal, { verifyRegistry: true })`
  instead of passing `refreshPins: true`. When the live controller keys and
  registry list confirm an active, matching registration, it is adopted in place
  without submitting a redundant `EnrollDevice` rotation.
- Genuine registration drift (missing active controller key pin, server-side
  revocation, missing registry row, changed Matrix device or fingerprint, or
  changed local keys) continues to rotate or re-enroll via the existing
  `DeviceEnrollment.ensure` path. Explicit `repairConnection()` semantics remain
  unchanged.
- `refreshRegistration` returns `true` only when the live registry check
  completes and the same bound device, account epoch, Matrix device, and active
  enrollment still match afterward. Refused bindings, sign-out/device changes
  during the wait, timeouts, or unavailable registry responses return `false` or
  throw and do not trigger a redial.
- In `apps/desktop/electron/matrix/device/connection.ts`,
  `DeviceConnection.authenticationRejected` allows exactly one automatic redial
  after an explicit `true` live confirmation even when enrollment facts did not
  rotate. An explicit `false` result suppresses immediate redial and holds the
  current stale registration key across unsolicited periodic `start()` and
  sleep/wake (`suspend()`/`resume()`) even if enrollment rotated during the
  wait, while still allowing a subsequent legitimate registration update or
  explicit `repair()`. Legacy `void` refreshes preserve existing changed-fact
  redial and unchanged-fact quiet behavior; a second `4401` before an accepted
  `Status` exchange remains quiet, and the one automatic refresh re-arms only
  after `status_exchanged` or explicit `repair()`.

## Verification

Run from `apps/desktop` using Node 24 and local workspace dependencies:

```sh
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  electron/matrix/device/enrollment.test.ts \
  electron/matrix/device/connection.test.ts \
  electron/matrix/device/cloud-agent.test.ts \
  electron/matrix/device/native-ssh.test.ts \
  electron/matrix/device/native-ssh-session.test.ts \
  electron/matrix/device/device-key.test.ts \
  electron/matrix/device/epochs.test.ts
```

- **Vitest:** 7 test files passed, 295 tests passed (reproduced red before the
  fix on redundant `device-enroll` submission after `4401`, then green across
  registration, connection, cloud-agent, native SSH, device-key, and epochs).
- **Typecheck, lint, diff hygiene, and public guard:**
  `tsc -p tsconfig.electron.json --noEmit`, ESLint on modified device files
  (0 errors; 0 warnings on added/modified lines), `git diff --check`, and
  `scripts/public_guard.py --base main --head HEAD` exited 0.

## The local Work session follows the same device boundary

Work now binds to a Matrix account generation, principal, storage root and
enrollment. A change of device invalidates even a session with an unchanged
account. Sign-out, local device removal and account changes detach the old
surface and refuse model access immediately. A slow lookup or native startup
can no longer attach the old account after that point. An explicit sign-out
holds until Matrix supplies a new generation or a different account.

The existing Work session queue serializes startup and cleanup. An unsuccessful
stop retains the original binding privately, including its device ID, so the
next activation must finish that cleanup before opening another account.
First-run preparation observes the same rule. Ordinary quit drains an in-flight
start and stops once without revoking the signed-in account. This covers the
existing local runtime in one app process. Recovery of a persistent service
across process restarts is a separate test.

### Reproduction on macOS

From `apps/desktop` with Node 24, the workspace dependencies and the packaged
Python test dependencies available to the device tests, run in a test home:

```bash
../../node_modules/.bin/vitest run --no-cache --maxWorkers 1 \
  --testTimeout=25000 --hookTimeout=30000 \
  electron/matrix/{work-lifecycle,main-work}.test.ts electron/work/ \
  electron/matrix/device/{enrollment,connection,cloud-agent,native-ssh,native-ssh-session,device-key,epochs}.test.ts
../../node_modules/.bin/tsc -p tsconfig.electron.json --noEmit
../../node_modules/.bin/eslint electron/matrix/{main-work,work-lifecycle}{,.test}.ts
```

The two lifecycle suites passed 93 tests. The wider run passed 1,078 tests
with five opt-in runtime cases skipped. Electron types passed, with no ESLint
errors or warnings on changed lines. The opt-in cases also ran separately
against the 0.1.56 packaged binary with disposable homes and loopback-only
networking. Three real-server cases passed. Two sidecar cases passed with
access to the packaged runtime resources and both temporary-directory
prefixes redirected inside the test sandbox in a disposable source copy.
That compatibility run preceded the last model and revocation checks.
It did not install, replace or activate a user's runtime.

The integration base includes the reduced runtime and room participation
changes from Desktop #479. No package pins or release settings change here.

## 0.20.102 release input and sign-out

Sign-out blocks new Work requests immediately. Before that gate closes, Desktop
identifies the running personal Work child for the same account and generation.
It uses that child only to send owed peer revocations and withdraw the managed
link. The early sign-out notification starts cleanup. Retirement waits for it
before stopping the child, even when there was no early notification. Repeated notifications do not unlink
twice. Company link ownership and the normal owner pairing flow stay separate.

A missing child or an unconfirmed revocation leaves the journal entry for the
next matching child. At sign-out, native unlink uses the existing owner session
only. A rejected session records an unlink failure and never opens a new owner
view. This is a best-effort request. Only a successful response counts as a
confirmed unlink. Retirement still closes local access.

The package and root lockfile both select Desktop 0.20.102. Work stays at
0.1.59, commit `004ab6df7ebdc36f796e4a16204e19faf9674406`. This source change
does not sign or install an app.

From `apps/desktop` with Node 24, the focused run exercises the real host and
sidecar access checks with a simulated child and loopback responses.

```sh
../../node_modules/.bin/vitest run --no-cache --maxWorkers=1 \
  --testTimeout=25000 --hookTimeout=30000 \
  electron/matrix/{main-work,work-lifecycle}.test.ts \
  electron/work/sidecar/{managed-link,t3-mcp,host}.test.ts electron/work/peer/ \
  electron/matrix/device/{connection,cloud-agent}.test.ts \
  electron/desktop-version-header.test.ts \
  scripts/{stage-work-runtime,verify-work-runtime-signatures}.test.mjs
../../node_modules/.bin/tsc -p tsconfig.electron.json --noEmit
../../node_modules/.bin/eslint electron/matrix/main-work{,.test}.ts
```

The original gate hid the child from cleanup. Two regression tests reproduced
the missed revoke and unlink. The fixed run passed 433 tests in 16 files,
including delayed responses and a 401 during direct retirement. Electron type
checking passed.

The same command with the entire `electron/work/` directory and the seven
device suites listed above passed 1,093 tests. Five opt-in packaged-runtime
cases were skipped. Lint reported 231 existing warnings across the two files,
with no errors or warnings on changed lines.
