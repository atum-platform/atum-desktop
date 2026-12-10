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

**Leading explanation:** the single-shot owner check in `resumeUpdate` threw `work_update_owner_unavailable` with
`account()` undefined, and the bare `catch` quit. **Of the two halves, device enrollment is the cleaner timing fit**
(review note): `resumeUpdate` had already awaited the principal read before checking, so a principal that was merely
slow had resolved by then. A principal read that *failed* would also leave no owner. Confidence that it was the owner
check rather than another throw in that block is good, not certain.

What the evidence does and does not show:

- "Agents synced" at 08:43:09.2 shows the roster read inside `startSdk()` completed. It does **not** prove `startSdk()`
  had returned: more start-up work follows it (`main.ts:18186` onward, including a final `publish`, `:12551`). A
  `startSdk()` throw (`matrix_operation_failed`, a vault error) cannot be ruled out from the log alone. Both would have
  ended in the same silent quit.
- No `[atum-work] update …` line was logged, so the Work update driver never ran. A throw inside `session.start()`
  before its first line (`work_restore_unfinished`, `work_reset_home_running`) is possible in principle. But those are
  lasting conditions that would also have failed the second launch, which updated Work at about 13 s.
- The owner principal and the device enrollment are the only inputs to the check that change by themselves within
  seconds.

**Unproven:** which statement threw, and which half was missing. 0.20.72 discarded the error. The fixed build logs
each case separately:

| Case | Line |
| --- | --- |
| `startSdk` threw | `[Matrix] startup failed code=<code>` |
| owner not resolved | `[atum-work] update resume_waiting reason=owner_unresolved` |
| device not enrolled | `[atum-work] update resume_waiting reason=device_unenrolled` |
| Work switched off | `[atum-work] update resume_unavailable reason=work_off` |
| pin mismatch | `[atum-work] update resume_unavailable reason=pin_mismatch` |

The next occurrence will therefore name the cause.

The updater and staged-swap code is identical in 0.20.71 and 0.20.72. The defect is in the incoming build's first
launch, so a fixed build protects its own first launch, including hop 1 (see "Mixed-version first hop").

### Why it cost a full re-stage

- Recovery set the failed bundle aside as `<next>.failed-<ts>`. The swap had already removed `prepared.json`
  (`stage.ts` install). The next stage swept the directory and unpacked again (about 24 s), then normalised, ran
  prewarm and verified (about 17 s). The ZIP itself was reused.
- After the rollback, auto-download was paused by the install-failure circuit breaker (`electron/t3-updates/service.ts`
  `activeInstallFailure`). The rail showed the danger glyph, and its accessible text was the raw internal reason.

## The fix (round 2: smaller)

Round 1 also *deferred* the Work half: when the owner never arrived, it kept Desktop N+1, confirmed it healthy and
let Work update later. Review proved that this creates stranded states. If Work is off, the account changes, or the
deferred trial later fails before selecting the new pin, `shown` is written while the Work home stays on the old pin.
Backup retirement then refuses (`canRetireBackup`), and every later stage fails with `Rollback copy still retained`, so
the next Desktop update could not be delivered.

**Round 2 removes deferral.** An updater fix must not add a state that blocks future updates. Every outcome is one of
the two that already existed:

- keep this version, because Work has selected the new pin; or
- quit, so the launcher restores the previous Desktop and Work together.

### 1. A bounded, fenced wait, which is the fix for the incident

`waitForWorkResumeOwner` (`electron/atum-staged-swap/first-launch.ts:64`), called from `resumeUpdate`
(`electron/matrix/main-work.ts:1740`):

- **Absolute deadline.** 90 s (`WORK_RESUME_WAIT_MS`), counted from the first call and including reads that are in
  flight. Each owner read is raced against the deadline (`first-launch.ts:96`). A read that has not settled by then
  does not extend it, and its later result is never looked at. The deadline timer is cancelled when the read wins.
  90 s stays well inside the launcher's 300 s live limit, with room for the Work trial (20 s prepare and 25 s commit
  deadlines).
- **Local state first, every round, before any network I/O.** `quitting`, `signed_out`, `account_changed`, `work_off`
  (the account home's `work-disabled` marker, readable without an owner: `host.ts:942`) and `pin_mismatch` fail at
  once.
- **Fenced.** `localBlock()` is read again after each read, so a quit or an account change during the read wins over its
  result. `resolveOwner` already fences a late answer by account generation.
- **No parallel read.** The owner read is the same in-flight read that `activate()` uses (`resolveOwnerShared`,
  `main-work.ts:399`, now also called from `activate()` at `:1600`).
- **What it waits for.** Only `owner_unresolved` and `device_unenrolled` are waited for, with backoff from 0.25 s to
  5 s.

### 2. No deferral

When the deadline passes (or a local block appears), `startupCompletion` (`first-launch.ts:167`) records the exact
cause and quits. The shipped behaviour for an unrecoverable paired update is unchanged, but it is no longer silent.
Example cause: `work:work_update_owner_unavailable reason=device_unenrolled waited_ms=90000`.

- `startingUpdate` handling: round 1 added none, so nothing was removed. It is still cleared only on a successful
  resume, and every failure now quits, so it cannot outlive a failure.
- `finishStartup` returns nothing; tests assert outcomes (quit, `shown`, journal, records).

### 3. A failed chat-engine start, then Try again

A `startSdk()` failure still neither quits nor resumes Work. `finishStartup` (`first-launch.ts:205`) hands its
single-flight completion to `chatFailed`, and `main.ts` keeps it in `pendingStartupCompletion` (`main.ts:2207`,
`:28038`). When the person's Try again (`case 'retry'`, `main.ts:27885`) starts the engine, the same completion runs:
the Work resume, then healthy or rollback. The launcher therefore does not undo a launch that has become healthy. If no
retry ever succeeds, the launcher's limit decides, as for any update.

### 4. The backup launched during the wait

The wait runs before `shown`. That widened the window in which a launch of `previous.app` (for example a Dock bookmark
that followed the rename) rolled back a healthy, running new version, from about 6 s to as much as 90 s.

- **The waiter now writes `gave-up`** (`waiter.ts:70`, next to `started` and `shown`) immediately before it opens the
  backup, whether on its timeout or because the app exited unshown.
- **Recovery restores unless the new version is verifiably still starting** (`state.ts:257`). It restores when
  `gave-up` exists, and when the recorded start is not verified (see Round 3).
- **Otherwise it leaves the new version alone.** The decision is `leave-starting-target`: bring the new version
  forward and exit, without the recovery lock (`recovery.ts:182`, Round 3).
- **The launcher's own timeouts are unchanged**, and the marker is cleared with the others when a swap starts
  (`store.ts` `clearMarkers`).

**Person-initiated quit during the wait: shipped behaviour kept, and documented as a known gap.** Confirming the launch
on quit would write `shown` while the Work home is still on the old pin, which is exactly the stranded state described
above. So a quit during the wait still ends unconfirmed:

1. The wait sees `quitting` (Work's `closing()`) and records
   `work:work_update_owner_unavailable reason=quitting waited_ms=…`. It does not ask for a second quit.
2. The launcher sees the exit, writes `gave-up` and opens the backup.
3. The person comes back on the previous version with Desktop and Work consistent.

This is a surprise, but a recorded one, and it is not a new state. A healthy launch normally leaves this window within
seconds.

### 5. Mixed-version first hop: accepted and tested

On hop 1 (0.20.72 → fixed) the swap, the launcher and the backup's recovery are all 0.20.72 code:

- the swap deletes `prepared.json`
- the launcher writes no `gave-up`
- recovery ignores `launch-failure.json`, renames the failed bundle `.failed-*` and restores whenever the backup runs

There is no compatibility handoff into the old build. The table shows what is provable on each hop:

| Behaviour | Hop 1 (0.20.72 → fixed) | Hop 2 (fixed → next) |
| --- | --- | --- |
| Bounded, fenced wait; no self-rollback of a healthy launch | yes (the new process's own code) | yes |
| Logging of each block and of `startSdk` failures | yes | yes |
| Try again after a chat-engine failure completes start-up | yes | yes |
| Cause in the install-failure record | no (0.20.72's recovery writes the generic reason) | yes |
| Re-verified stage reuse after a rollback | no (0.20.72 removed `prepared.json`) | yes |
| `gave-up` guard against a backup launched during the wait | no (0.20.72 waiter and recovery) | yes |
| Calm retry rail state after a rollback | no (the rolled-back app is 0.20.72) | yes |

The fixed build tolerates what an old-side swap leaves behind. `first-launch.test.ts` covers each item under "(6)":

- **A stale `launch-failure.json`.** A healthy start clears it. A failing start overwrites it. A recovery that is
  fixed code ignores one recorded for another version.
- **A missing `prepared.json`.** The rollback renames the bundle `.failed-*`, as before.
- **Leftover `.failed-*` directories.** They are retired with the swap's staging directory, or swept by the next stage.

### 6. Cause record hygiene

The cause file is `staged-swap/launch-failure.json`, a code string with no paths or messages.

- **It is cleared** at the start of every swap (`stage.ts:952`) and on every healthy start (`cleanup.ts:142`).
- **Recovery reads it without deleting it** (`recovery.ts:217`) and clears it only after the restore and its record
  (`recovery.ts:244`). An interruption therefore keeps it.
- **No diagnostic file operation can throw out of recovery.** `readLaunchFailure` and `clearLaunchFailure`
  (`store.ts:185`, `:194`) never throw, and the prepared-record removal is guarded.
- **The specific Work code is kept.** A rolled-back trial throws `WorkSessionError('work_update_rolled_back', <reason>)`
  (`session.ts:173`), so a trial timeout is recorded as `work:work_update_rolled_back cause=work_trial_deadline`
  instead of collapsing into the summary code.

### 7. Kept from round 1

- **Verified-stage reuse after a rollback.** The swap keeps `prepared.json`, and recovery puts the bundle back at
  `journal.next`. The retry re-verifies it with a fresh seal, codesign, spctl and a second seal.
- **The calm retry rail state.** It appears when the status is error with an `install` context, nothing is downloaded
  and a `notAppliedVersion` is set. One click runs the existing manual retry.

### 8. Copy (locked, applied verbatim)

`UpdateCopy.rolledBack` in `apps/desktop/src/matrix/updates/copy.ts` now carries the five locked strings, and the
placeholder mechanism is gone. The rail never prints this label inline. It is the button's accessible name and its
tooltip; `sidebar-pill.test.tsx` asserts the rail itself contains no text. Rail-width truncation therefore does not
apply. The tooltip's own wrapping has not been checked on a real display.

## Round 3: the redirect, narrowed

Review of round 2 found holes confined to the `leave-starting-target` redirect. Fixed narrowly:

1. **The redirect takes no `recovery.lock`.**
   - **Why.** Holding the lock while awaiting `open` caused two failures:
     - Work's durable pin selection, which takes the same lock strictly (`work-selection.ts:48`), failed with
       `work_update_recovery_in_progress`, and a Dock click undid a healthy update.
     - A waiter-opened backup that found the lock held left quietly, so a hung update never rolled back.
   - **Now.** The redirect is decided read-only, from the journal, the markers and the process, before any lock. The
     `open` of the target and the `exit` both happen outside the lock (`recovery.ts:168`, `:182`).
   - **Re-check under the lock.** The locked re-check remains only for decisions that restore. If, under the lock,
     the decision turns out to be the redirect, the lock is released first (`recovery.ts:202`).
   - **A waiter-opened backup always restores.** It has `gave-up`, which never yields the redirect, so it always
     reaches the locked restore.
2. **The live-pid guard is bounded and verified** (`startingTarget`, `recovery.ts:215`). The redirect applies only
   when all three hold:
   - **(a) Recent start.** The recorded start is within the launcher's live limit (`LIVE_LIMIT_SECONDS` = 300 s,
     `waiter.ts:80`), measured from the `started` marker. `markStarted` now writes `pid` then a timestamp line
     (`store.ts:243`); older readers still parse the pid. `readStartedAt` falls back to the marker's mtime for an older
     writer (`store.ts:275`). This covers a hung manual launch after a reboot, with no waiter left to write `gave-up`.
   - **(b) Verified pid.** The pid is alive, and its executable lies inside the journal's target bundle. This uses the
     same `ps -ww -axo pid=,ppid=,comm=` listing and `parseProcesses` recovery already uses, so a recycled pid is not
     taken for the new version.
   - **(c) Otherwise, restore.** Anything that cannot be verified takes the restore path: a stale start, an unreadable
     process table, or a pid outside the bundle.
3. **P2s done.**
   - **Strict deadline.** A read that settles after 90,000 ms is rejected even though its promise beat the timer
     (`first-launch.ts:121`).
   - **Quit during a pending read.** While a read is pending, local blocks are re-checked every 250 ms
     (`watchLocal`, `first-launch.ts:99`). A quit committed during a hung read ends the wait as `reason=quitting`
     within a quarter second instead of at the deadline. Whether the cause write lands before the process exits
     depends on the quit handler's own drain; it is not guaranteed.
4. **Test name fixed.** The "interruption" test now throws after the cause is read and before either rename (in
   stopping the new version's processes). It no longer claims to cover the window after the renames, which is
   deferred (see Known gaps).

## State walk (final design)

| Situation | On disk afterwards | What happens next |
| --- | --- | --- |
| Success (owner ready) | `shown`; journal and backup kept; cause cleared | The backup and staging directory retire about 10 min later, once Work is on the new pin; the journal is removed |
| Wait, then success | as above | as above |
| Deadline (or local block) | cause file; no `shown` | App quits → launcher writes `gave-up` and opens the backup → restore: target is the previous version, the failed bundle is kept at `journal.next` for re-verified reuse (or `.failed-*`), the install-failure record names the cause, the journal is removed, the breaker pauses auto-download, and the rail offers retry. No loop: a retry is a click |
| Crash during the wait | no `shown`, `started` pid dead | Launcher writes `gave-up` and opens the backup → restore, cause `not_confirmed_healthy`. A power loss is the same: the next launch of the target sees the dead `started` pid and restores |
| Person quits during the wait | cause `…reason=quitting`; no `shown` | As for a deadline: the previous version reopens, with Desktop and Work consistent (known gap, see 4) |
| Second instance during the wait | unchanged | Its recovery sees a live `started` pid and decides `none`. It loses the instance lock and quits; the first instance raises its window |
| Backup launched during the wait (hop 2) | unchanged | When the start is recent and the pid is verified inside the target: `leave-starting-target`, without the lock; the new version is brought forward and the backup exits, and Work's selection and the launcher's own backup are unaffected. Otherwise: restore |
| Reboot after the renames, then a manual launch that hangs | `started` (with timestamp) | A later backup launch: once the start is older than 300 s, or the pid is no longer the new version, restore |
| Backup launched during the wait (hop 1) | — | 0.20.72 recovery restores (accepted hop-1 limitation) |
| Power loss between the renames | target missing, backup present | Any later launch: `restore-missing-target`, cause `swap_interrupted` |

Every row ends with a runnable app. The journal clears on retirement or on restore. The backup retires once Work is on
the new pin, and no path writes `shown` while Work is still on the old pin. No row loops.

## History: is this an earlier failure again?

- **Stock Squirrel / ShipIt on the Mac mini.** Qualification of the stock updater failed on the slow Mac mini. The
  stock-only harness was retired, and the prepared staged swap became the default (`eb05313b`;
  `docs/desktop-update-graft-2026-11-27.md`). That was the install mechanism failing: ShipIt kept the old app. Today
  the swap worked.
- **T3 updater graft, #149 (`4c2c5704`).** It introduced the paired Desktop and Work update and `resumeUpdate` on the
  first launch. The single-shot owner check has been there since then. It went unseen because on a fast Mac the owner
  and enrollment are usually ready in time.
- **0.20.62 reliability overhaul, #261–#265 (`548d2ae7`).** It fixed staging, cache and progress failures before the
  swap. That is a different stage of the update.
- **0.20.64 (`1f2afb0d`).** It fixed restart loops and added the attempt-counting breaker. A different mechanism.

**Verdict: a new mechanism.** A correctly installed build's own first launch turned a transient Work-owner
precondition into a silent quit-and-rollback.

## Why a DMG release smoke cannot catch it

A DMG install has no swap journal and no Work plan, so `resumeUpdate` returns at once. The defect needs all of the
following together:

- an in-app update from a previous version
- Work live at Restart, so the journal carries `work`
- a Mac slow enough that the owner read or device enrollment lands after start-up reaches the check

## Acceptance on the Mac mini (coordinator)

Prerequisites:

- The fixed build, and a fixed-plus-one test build, are published to a disposable or beta feed
  (`docs/desktop-update-graft-2026-11-27.md`).
- Work is open and running before each Restart, so the swap is paired.
- Logs are in main.log. Staging state is in `~/Library/Caches/com.atum.matrix-candidate/staged-swap/`.

### Provable on hop 1 (0.20.72 → fixed)

Run it 3 times, reinstalling 0.20.72 from its DMG between runs.

1. Start 0.20.72, open Work, let the fixed version download, and click Restart.
2. Expect: the app reopens on the fixed version and stays there.
3. In main.log, in this order:
   - `[atum-work] update resume_waiting reason=…` and `resume_ready waited_ms=…`, **only if a wait happened**: neither
     appears when the owner was ready at once.
   - `[atum-work] update update_reset_before_snapshot`, then `update_snapshot_taken`, `update_trial_prepared`,
     `update_committed`.
   - `[updates] first launch confirmed healthy version=<fixed>`.
4. About 10 min later: `[updates] stage backup retired after healthy launch`.
5. There is no `install-failure.json`.

Not provable on hop 1, because 0.20.72 code runs those parts: a recorded cause, stage reuse, the `gave-up` guard and
the new rail state.

### Provable on hop 2 (fixed → fixed+1)

**A. Success.** Run it 3 consecutive times, alternating a freshly booted mini with a busy one (for example, a build
running). Expect the same lines as on hop 1.

**B. Deadline.** Gate the Work readiness signal only, not the whole network: pulling the network can break Matrix
before the Work check, which tests the wrong path. The wait needs two signals:

- the owner principal: `readDomain`, the platform identity read
- this Mac's active device enrollment: `deviceServiceId`, from the device registry

Block the platform host that serves one of them, and leave the Matrix homeserver reachable. Do this with a
`pf`/Little Snitch rule or an `/etc/hosts` entry added just before Restart and removed afterwards.

**Not verified here:** which hostnames serve the platform identity and registry calls on this build. Read them from
the build's config, or from main.log's request lines, before the run. If they share a host with Matrix, this gate
cannot be made specific without a test build. Do **not** revoke the device: a revocation runs the device-revoke flow,
not a transient delay.

1. After Restart, expect `resume_waiting reason=device_unenrolled`.
2. About 90 s later: `resume_unavailable reason=device_unenrolled waited_ms=900…`.
3. Then: `[updates] first launch: Work update could not resume (work:… reason=device_unenrolled waited_ms=…); quitting
   so the previous version is restored`.
4. The previous version reopens. Its log says `[updates] stage restored previous bundle (restore-failed-update)
   cause=work:work_update_owner_unavailable reason=device_unenrolled waited_ms=… kept_for_retry=true`.
5. The rail shows the calm retry glyph with "Still on previous version. Click to retry."
6. Restore the device enrollment and click the rail. Expect `stage reused verified bundle version=…` with no
   `stage phase=unpack` line, then a successful update.

**C. Backup launched during the wait.** During B's wait, open the old copy from a Dock bookmark that points into
`staged-swap/previous.app`. Expect `[updates] stage backup launched while the new version is still starting; leaving it
alone`, and the new version stays.

**D. Genuine Work failure (optional).** Use a signed, unpublished test build with a valid pin digest whose Work trial
exits before `prepared`. A wrong shipped SHA-256 fails `prepareUpdate()` while the old app is still running, so it
never reaches a rollback.

1. Expect `update_trial_failed`, then `resume_failed code=work_update_rolled_back cause=<child code>`, then
   `Work update could not resume (work:work_update_rolled_back cause=…)`.
2. The rollback's log names that cause.

## Verification

Run from `apps/desktop`, with `apps/desktop/node_modules` linked to the shared-deps checkout's `apps/desktop/node_modules`
and the repo root's `node_modules` linked to the shared-deps root. Nothing was installed. The load average was 100–230
from other agents.

| Command | Result |
| --- | --- |
| `npx vitest run --project electron --testTimeout=180000 electron/atum-staged-swap/ electron/t3-updates/ electron/work/session/` | round 3: 244 passed, 3 skipped, 0 failed (18 files) |
| `npx vitest run --project ui --testTimeout=120000 src/matrix/updates/ src/app/settings/about-settings.test.tsx` | 50 passed |
| `npm run typecheck` (boundary + `tsc` for `.`, consumer-browser, electron) | exit 0 |
| `npm run lint -- --quiet` | exit 0 |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS (run after committing) |

Mutation checks (do the new tests fail without the change?):

- Reverting the `leave-starting-target` decision fails "(5) leaves a live, starting new version alone".
- Removing the deadline race fails "(2) a read still in flight at the deadline…" (it hangs to the test timeout).
- Round 3, each run with that one change reverted:

  | Change reverted | Failing test |
  | --- | --- |
  | Redirect back under the lock | R3-1 and R3-2 |
  | No time bound | R3-3 |
  | No pid check | R3-4 |
  | No strict deadline | R3-6 (read at 90,001 ms) |
  | No local watch during the read | R3-6 (quit during a pending read) |

  R3-5 (a verified, recent start is still redirected) is the keep case.

The other new tests assert behaviour that did not exist before round 2, so they fail on round 1 by construction:

- the absolute deadline
- local blocks before the read
- the completion after a retry
- a cause read without deleting
- clearing at the swap
- `gave-up`
- the trial-timeout detail

## Known gaps and deferred work

- **Hop 1 limitations** (table above). A backup launched during the wait on hop 1 rolls back a healthy new version,
  and that window is now up to 90 s instead of about 6 s. Hop-1 rollbacks record the generic reason and re-unpack on
  retry.
- **A person quitting during the wait** comes back on the previous version (see 4).
- **A chat-engine failure that is never retried successfully** still ends in a rollback at the launcher's 300 s limit.
- **The second automatic retry** (`attempts >= 2`) still shows Settings' "Download Atum" escalation.
- **The root cause is inferred, not observed.** The new logging will name it on the next occurrence.
- **Deferred by the coordinator (P2).** If recovery dies between the restore renames and the install-failure write,
  the installed app is correctly restored, but the cause and the retry breaker's entry are lost. The window is two
  synchronous filesystem steps wide, and the shipped code has the same window. No rollback-intent persistence was
  added.

## Round 3 final-review fix (coordinator, 2026-12-10)

The final review found a P0 in round 3: `markStarted` had started writing `pid` then a timestamp line. Every update
waiter, including the one an already-running 0.20.72 spawns, checks liveness with `kill -0 "$(cat started)"`; with two
lines that check fails for a live process, so the waiter opens the backup and a healthy launch rolls back (reproduced by
the reviewer with both the 0.20.72 and round-3 waiter scripts). Fix: `started` holds only the pid again, and the start
time is the marker file's own modification time (`markStarted` sets it, `readStartedAt` reads it). Regression test:
`electron/atum-staged-swap/started-marker.test.ts` asserts the file content is exactly the pid and that the shell
`kill -0 "$(cat started)"` check succeeds for a live pid; it fails against the round-3 two-line writer.
