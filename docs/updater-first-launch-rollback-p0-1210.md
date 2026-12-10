# Updater: a healthy first launch was rolled back (P0, 10 December 2026)

Owner request `REQ-UPDATER-FIRST-ATTEMPT-ROLLBACK-P0`: "If updater doesn't work reliably, we can't fix things for users."

## What happened

On the Mac mini (M2, 8 GiB), the in-app update 0.20.71 → 0.20.72 finished downloading. The person clicked Restart. Atum
reopened on 0.20.71 with an error in the rail's update control. They had to download again, and the second attempt
worked.

Timeline (UTC, from the Mac mini app log, the macOS unified log and source, verified by the coordinator):

| Time | Event |
| --- | --- |
| 08:43:01.33 | 0.20.71 exits after the swap; the launcher runs `open -n -W <target>` |
| 08:43:04.56 | 0.20.72's first app log line |
| 08:43:07.67 | Window shown; drive and device services start |
| 08:43:09.2 | Agents synced |
| 08:43:10.538 | 0.20.72 logs `[updates] restart phase=drain`: it is quitting itself |
| 08:43:10.811 | The OS reports 0.20.72 terminated, status 0 |
| after | The launcher opens `staged-swap/previous.app`. Its recovery decides `restore-failed-update` and records "Rolled back after launch failure (restore-failed-update)" |

The launcher's limits did not fire. They are 60 s when nothing has started and 300 s when a process has started and is
alive (`electron/atum-staged-swap/waiter.ts:91`). The new build quit itself about 6 s into a launch that was otherwise
healthy.

## Root cause

The update journal carried a paired Work runtime update (`work.pin = "0.1.39"`). At `bad4f52e` (0.20.72) the end of
start-up was a single `try` in `electron/matrix/main.ts` (lines 27994–28038 at that commit):

```ts
await startSdk()
...
if (plannedWork?.work && !work) {throw new Error('work_update_owner_unavailable')}
await work?.resumeUpdate()
confirmHealthyStart(...)               // the only writer of the `shown` marker
} catch {                               // error discarded, nothing logged
  publish({ ...state, state: 'error', error: 'matrix_vault_unavailable' })
  if (plannedWork?.work && !selectedWorkUpdate(...)) {app.quit()}
}
```

`work.resumeUpdate()` (`electron/matrix/main-work.ts:1733–1742` at `bad4f52e`) ran `resolveOwner()` once. It then
threw `work_update_owner_unavailable` unless `account()?.key === expected.accountKey && host.enabled()` and the shipped
pin matched.

`account()` is `workAccountFor(...)` (`electron/matrix/work-lifecycle.ts:25`). It is `undefined` until both of these
exist:

1. **The owner principal.** `resolveOwner` calls `account.readDomain(false)` (`electron/matrix/account.ts:2644`), a
   network read of the platform identity that can also rotate a token. `ownerPrincipal` turns any failure into
   `undefined` (`main.ts`, `createMatrixWork({ ownerPrincipal })`), so a slow or failed read leaves no owner and logs
   nothing.
2. **This Mac's active device enrollment** (`deps.deviceServiceId()`, from `MacDeviceIdentity.enrollment()`,
   `electron/matrix/device/cloud-agent.ts:1384`). It stays `null` until the first `bound()` /
   `activate()` (`cloud-agent.ts:1116`). That runs asynchronously after the account is ready and needs the Matrix
   `devices` command and the device registry. `startSdk()` does not wait for it. On an existing account with a ready
   roster, `startSdk()` returns early, before even `deviceReady` (`main.ts:18210`).

Both are slow at exactly that moment: about 6 s after a cold start on a loaded 8 GiB Mac, while 0.20.72's services
were still starting. Neither is slow a few seconds later.

**Which statement threw: `throw new Error('work_update_owner_unavailable')` in `resumeUpdate`, with `account()`
undefined. Confidence: high, about 80 %.**

Evidence:

- `startSdk()` almost certainly returned. "Agents synced" was logged at 08:43:09.2, and the roster read in `startSdk()`
  needs the human host, so `startHost('human')` (`startSdk`'s only uncaught throw) had already succeeded. The
  agent-host start inside it is wrapped in its own `try`.
- The quit came about 1.3 s after the roster sync. That fits one `readDomain` round trip in `resolveOwner` followed by
  the precondition check.
- No `[atum-work] update …` line was logged, so `WorkSession.start()` never reached the update driver. A throw inside
  `session.start()` before its first log line was possible in principle (`work_restore_unfinished`, or
  `work_reset_home_running` from a stale `server-runtime.json`). But both are persistent conditions that would also
  have failed the second launch. Also, the swap only runs after every process from the old bundle, including the Work
  server, has exited (`stage.ts` `waitForBundleProcesses`).
- On the second launch the same code waited long enough, and the Work update ran at about 13 s.
- `readDomain` and the device enrollment are the only inputs to the precondition that change by themselves within
  seconds.

**Unproven:** whether the owner principal or the device enrollment was the missing half. 0.20.72 discards the error.
The new build logs `[atum-work] update resume_waiting reason=owner_unresolved|device_unenrolled` (see below), so the
next occurrence will name it.

The updater and staged-swap code is identical in 0.20.71 and 0.20.72. The defect was in the incoming build's first
launch. A fixed build therefore cures it on its own first launch: updating *into* the fixed build is already protected.

### Why it cost a full re-stage

- Recovery set the failed bundle aside as `<next>.failed-<ts>`. The swap had already removed `prepared.json`
  (`stage.ts` install). The next stage swept the directory and unpacked again (about 24 s), then normalised, ran
  prewarm and verified (about 17 s). The ZIP itself was reused.
- After the rollback, auto-download was paused by the install-failure circuit breaker (`electron/t3-updates/service.ts`
  `activeInstallFailure`). The rail showed the danger glyph, and its accessible text was the raw internal reason.

## The fix

### A and B: a healthy launch is never rolled back, and a genuine failure still is

The end of start-up is now `finishStartup` in `electron/atum-staged-swap/first-launch.ts`. `main.ts:27998` calls it
with the same steps as before, so the decision is tested on its own.

1. **Wait out the owner (`waitForWorkResumeOwner`).** `resumeUpdate` (`main-work.ts:1734`) re-reads the precondition
   with backoff (0.25 → 5 s) for up to 90 s (`WORK_RESUME_WAIT_MS`). That stays well inside the launcher's 300 s live
   limit and leaves room for the Work trial, which has a 20 s prepare and a 25 s commit deadline. Each block is named:
   - `owner_unresolved` and `device_unenrolled` are waited for.
   - `signed_out`, `account_changed` and `work_off` are the person's state. They fail at once, without waiting.
   - `pin_mismatch` means the build is inconsistent. It fails at once, as `work_update_pin_mismatch`.
2. **Decide the swap from what actually failed (`workResumeFailureOutcome`).**
   - **The chat engine failed to start:** nothing quits. The launch is simply not confirmed, so the launcher's own limit
     decides, the same as for an update without Work. Work is not resumed, so a rollback still restores a matching
     Desktop and Work pair. Before this fix, any startup error with a Work update pending quit at once and rolled back.
   - **The owner never became available** (`work_update_owner_unavailable`): keep this version and confirm it healthy.
     Work moves to the new pin the next time it starts (`session.ts` `applyShippedPin`). Nothing in the Work home was
     touched: no reset and no snapshot happen before the owner check. The home is in the same state as after an update
     prepared while Work was not running (`work: null`), which is already a supported path. A rollback would not help,
     because the previous version needs the same owner, network and enrollment.
   - **Work's own update failed** (trial failed or rolled back, restore unfinished, pin unverified, owner changed, pin
     mismatch): record the cause and quit. The launcher then restores both halves. The pairing invariant holds.
   - **Work already selected the new pin** (`selectedWorkUpdate`): keep this version. The previous version cannot run
     that home, and recovery already refuses to roll back in that case (`recovery.ts` `workSelected`).

Is Desktop N+1 with the previous Work pin a real state? Yes. `prepareUpdate` returns `null` when Work is not live
(`main-work.ts`, `prepareUpdate`), so the swap carries `work: null`, and Work updates lazily through `applyShippedPin` on
its next start. The swap's backup is kept until Work has moved to the new pin (`main.ts` `canRetireBackup` →
`workHomesReadCurrentPin`). The only direction the invariant forbids is the previous Desktop with the new Work pin.
Deferral never creates that, because Desktop is confirmed before Work can select.

The launcher and recovery are unchanged. A crash before the window, a bundle that cannot start, a launch that never
confirms within 60 s or 300 s, a tamper mismatch, or a genuine Work update failure all still roll back.

### C: never silent

Every branch logs its reason to main.log and contains only codes, never messages (`startupFailureCode` reduces anything
else to `unexpected_error`):

| Line | Meaning |
| --- | --- |
| `[atum-work] update resume_waiting reason=<block> waited_ms=<n>` | The owner was not ready; the launch is waiting (logged when the reason changes) |
| `[atum-work] update resume_ready waited_ms=<n>` | It became ready after a wait |
| `[atum-work] update resume_unavailable reason=<block> waited_ms=<n>` | It gave up (a lasting block, or the 90 s bound) |
| `[atum-work] update resume_failed code=<code>` | `session.start()` (the update driver) threw |
| `[Matrix] startup failed code=<code>` | The chat engine did not start (this used to be silent) |
| `[updates] first launch not confirmed: matrix:<code>` | That happened on the first launch after an update |
| `[updates] first launch: Work update failed code=<code>; quitting so the previous version is restored` | Genuine Work failure: rolling back |
| `[updates] first launch: Work update deferred code=work_update_owner_unavailable; keeping this version, Work updates when it next starts` | The owner never came: keeping Desktop |
| `[updates] first launch: Work update already selected code=<code>; keeping this version` | Work already on the new pin |
| `[updates] first launch confirmed healthy version=<v> ms=<uptime>` | `shown` written on the first launch after an update |
| `[updates] stage restored previous bundle (<decision>) cause=<cause> kept_for_retry=<bool>` | Recovery, in the restored version's log |

The launch writes its cause to `staged-swap/launch-failure.json` before it quits (`store.ts` `recordLaunchFailure`).
Recovery reads that file and deletes it (`takeLaunchFailure`). When the launch did not record a cause, recovery uses
what the markers show: `did_not_start`, `not_confirmed_healthy` or `swap_interrupted`. The install-failure record now
reads, for example, `Rolled back after launch failure (restore-failed-update: work:work_update_rolled_back)`.

### D: no re-staging of verified bytes

`stage.ts` install keeps `prepared.json` after the swap. When recovery rolls back and that record names this exact
version, target and staging path, and the path is free, recovery puts the failed bundle back at `journal.next` instead
of `<next>.failed-<ts>` (`recovery.ts` `canKeepForRetry`). A retry then takes the existing
`tryReusePreparedStage` path (`stage.ts:633`).

That path takes a fresh content seal, runs the full pinned `codesign --verify --deep --strict --all-architectures`
and `spctl`, seals again and compares the two. Install still compares the seal after the swap. The tamper checks are
therefore exactly those of an ordinary reuse. Only `ditto`, normalise and `gktool` prewarm are skipped. Disk use is
unchanged: the same copy used to sit there as `.failed-<ts>` until the next sweep. When the record does not match,
recovery keeps the old behaviour.

### E: the rail after a rollback

`src/matrix/updates/sidebar-pill.tsx`. The breaker's rolled-back state is detected as error, `install`, nothing
downloaded and a `notAppliedVersion` (`rolledBack`). It draws a calm `retry` glyph (Refresh, no danger tone) instead of
`error`. Its label and its screen-reader status say what happened, using placeholder copy instead of the raw internal
reason. The one click is the existing `checkUpdates` → `checkNow` manual retry, which lifts the breaker for that
version, downloads (the ZIP is cached) and stages through the reuse path above. The Settings row was already plain (it
says `installFailed` and offers Try again) and is unchanged.

Placeholder copy keys (no new user-visible strings were written):

| Key | Meaning | Wired to now |
| --- | --- | --- |
| `UpdateCopy.rolledBack` (`src/matrix/updates/copy.ts`) | Rail label and status after a Restart came back on the previous version (the update was rolled back); the click retries | each locale's `installFailed` ("The update didn't finish. Please try again.") |

### G: what was reused, and the custom gap

Reused:

- the launcher and its markers: `waiter.ts:11`, `store.ts` `markStarted` / `markShown`
- the recovery lock, journal, decision and install-failure record: `recovery.ts`, `state.ts` `launchDecision`,
  `store.ts` `recordInstallFailure`
- the Work selection: `work-selection.ts` `selectedWorkUpdate`, `stagedWorkSelection`
- the owner and enrollment signals as they are: `main-work.ts` `resolveOwner` and `sameScope`, `deps.deviceServiceId`,
  `host.enabled`
- `confirmHealthyStart`: `cleanup.ts:127`
- the prepared-stage reuse and its full re-verification: `stage.ts:633`
- the circuit breaker and manual retry: `service.ts:80`, `297`
- the rail control and its copy table: `sidebar-pill.tsx`, `copy.ts`

The custom gap is small:

- a bounded re-check loop over the existing precondition, plus a three-way outcome rule (`first-launch.ts`)
- one small cause file (`store.ts`)
- keeping `prepared.json` and choosing the restore destination (`stage.ts`, `recovery.ts`)
- one rail branch

There is no new state machine and no wrapper layer.

## History: is this an earlier failure again?

- **Stock Squirrel / ShipIt on the Mac mini.** Qualification of the stock updater failed on the slow Mac mini. The
  stock-only harness was retired, and the prepared staged swap became the default (`eb05313b`
  `fix(desktop): make prepared updates the default`; `docs/desktop-update-graft-2026-11-27.md`). That was a failure of
  the install mechanism: ShipIt kept the old app. Today's swap worked: the new bundle ran.
- **T3 updater graft, #149 (`4c2c5704`).** It introduced the paired Desktop and Work update, the journal's `work` plan
  and `resumeUpdate` on the first launch. The precondition that fails today has been there since then. It went unseen
  because on a fast Mac the owner and enrollment are usually ready by the time `startSdk()` returns.
- **0.20.62 reliability overhaul, #261–#265 (`548d2ae7`, "harden macOS auto-updater staging, cache containment,
  progress UX, and logging").** It fixed staging, cache and progress failures before the swap, and added the
  install-failure record. That is a different stage of the update.
- **0.20.64 (`1f2afb0d`, "eliminate macOS updater restart loops, 4x full-bundle hashing").** It fixed restart loops
  and added the attempt-counting circuit breaker that paused auto-download here. Again, a different mechanism.

**Verdict: today's failure is a new mechanism.** The first launch of a correctly installed build quit itself, and its
own startup turned a transient Work-owner precondition into a quit-and-rollback, discarding the error. None of the
earlier fixes touched that block.

## Why a DMG release smoke cannot catch it

A DMG install has no swap journal and no Work plan, so `plannedWork` is `undefined`. `resumeUpdate` returns at once and
the quit branch is never reached. The defect needs all of the following together:

- an in-app update FROM a previous version
- with Work live at Restart, so the journal carries `work`
- on a Mac slow enough that the owner read or device enrollment lands after `startSdk()` returns

## Acceptance on the Mac mini (coordinator)

Prerequisites:

- The fixed build is published to a disposable or beta feed, as in `docs/desktop-update-graft-2026-11-27.md`.
- Work is open and running before each Restart, so the swap is paired.
- Logs are in `~/Library/Logs/Atum/main.log`, or the path the build reports. Staging state is in
  `~/Library/Caches/com.atum.matrix-candidate/staged-swap/`.

**1. INTO the fixed build** (from 0.20.72 or earlier). Run it 3 times, reinstalling the old version from its DMG
between runs.

1. Start the old version, open Work, and let the fixed version download. Click Restart.
2. Expect it to reopen on the fixed version with no rollback. In main.log, in this order:
   - `[atum-work] update resume_waiting reason=…` (may be absent if the owner was ready at once)
   - `[atum-work] update resume_ready waited_ms=…`
   - `[atum-work] update update_reset_before_snapshot`, then `update_snapshot_taken`, `update_trial_prepared`,
     `update_committed`
   - `[updates] first launch confirmed healthy version=<fixed>`
3. Then:
   - `staged-swap/install-failure.json` is absent.
   - About 10 minutes later: `[updates] stage backup retired after healthy launch`.

**2. FROM the fixed build** to a fixed-plus-one test build. Run it 3 times in a row, alternating a freshly booted Mac
mini with one that is busy (for example, a build running). Expect the same lines as in step 1.

**3. Deferral path.** Disconnect the network right after clicking Restart (from the fixed build).

- Expect `resume_waiting reason=owner_unresolved`, then about 90 s later
  `resume_unavailable reason=owner_unresolved waited_ms=9…`.
- Then `[updates] first launch: Work update deferred code=work_update_owner_unavailable; keeping this version, Work
  updates when it next starts`, then `first launch confirmed healthy`.
- No rollback.
- Reconnect and open Work. Expect `[atum-work] update update_committed`.

**4. Genuine rollback still works.** Use a signed, unpublished test build whose Work update fails. For example, its
shipped Work pin manifest names a wrong `sha256` for `work-runtime/t3`. A corrupted binary would fail codesign at
staging instead. This one is optional if no such build is at hand.

- Expect `[updates] first launch: Work update failed code=work_update_pin_unverified; quitting …`.
- The previous version reopens, and its log says
  `[updates] stage restored previous bundle (restore-failed-update) cause=work:work_update_pin_unverified
  kept_for_retry=true`.
- `install-failure.json` has that reason.
- The rail shows the calm retry glyph.
- Click it. The log shows `stage reused verified bundle version=…`, with no `stage phase=unpack` line.

## Verification

Run from `apps/desktop`, with `node_modules` (and the repo root's) symlinked to the shared-deps checkout, as the other
recent docs did. The Mac's load average was about 110 because of other agents.

| Command | Result |
| --- | --- |
| `npx vitest run --project electron electron/atum-staged-swap/ electron/t3-updates/` (default 15 s timeout) | 127 passed, 9 failed. All 9 were timeouts in pre-existing tests (background-priority `rm` under load); the set changed between runs |
| the same command with `--testTimeout=180000` | 136 passed, 0 failed (6 files) |
| `npx vitest run --project ui --testTimeout=120000 src/matrix/updates/ src/app/settings/about-settings.test.tsx` | 50 passed |
| `npm run typecheck` (boundary + `tsc` for `.`, consumer-browser, electron) | exit 0 (with `apps/desktop/node_modules` linked to shared-deps `apps/desktop/node_modules`; linking it to the root `node_modules` instead fails to resolve `@assistant-ui/react-streamdown`, which is environmental) |
| `npx tsc -p tsconfig.electron.json --noEmit` (re-run after the last `main-work.ts` edit) | exit 0 |
| `npm run lint -- --quiet` | exit 0 (warnings only: `padding-line-between-statements`, as in the surrounding code) |

New tests:

- `electron/atum-staged-swap/first-launch.test.ts`:
  - (1) an owner not ready for 6 s → no quit, confirmed, Work commits
  - (2) a genuine Work failure, or a pin mismatch → rollback with the real recorded cause
  - (3) a chat-engine error with Work pending → no quit and no Work resume, and the cause is named if the launcher
    rolls back
  - deferral, keep-after-select, bounds, the closing state, and code sanitising
- `stage.test.ts`: (4) a retry after a rollback re-verifies the kept bundle without `ditto` or `gktool`; without a
  record, the `.failed-` copy is kept and the cause comes from the markers
- `sidebar-pill.test.tsx`: the rolled-back rail state

## Known gaps and deferred work

- **A transient chat-engine failure on the first launch** still ends in a rollback after the launcher's 300 s limit,
  because nothing confirms the launch later. This behaviour predates the fix, applies to every update, and is not
  today's mechanism. A follow-up could confirm on the first `ready` snapshot. Now the reason is at least logged and
  recorded.
- **A deferred Work update** keeps the swap's backup until Work moves to the new pin. Until then a later staged update
  refuses with `Rollback copy still retained`. This is the same pre-existing behaviour as any `work: null` update whose
  home has not moved yet.
- **After deferral, Work stays down** until the owner resolves. If Work's own trial later fails on N+1, Work stays
  unavailable until the next Desktop update. Before the fix, that pair would have been rolled back.
- **The second automatic retry** (`attempts >= 2`) still shows the Settings "Download Atum" escalation
  (`recovery: 'manual_download'`). It is unchanged.
- **A stale `launch-failure.json`** written by a launch that later confirms is left behind. It only matches the same
  `toVersion` and is consumed on the next rollback, so it is harmless.
- **The root cause is inferred, not observed.** The first occurrence on the new build will name the missing half of the
  owner.
