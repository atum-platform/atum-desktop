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
