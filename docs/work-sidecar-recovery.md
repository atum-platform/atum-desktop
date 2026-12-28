# Work sidecar recovery

## Main process freeze and native consent (2026-12-28)

REQ-WORK-RELAY-DESKTOP-FREEZE-PERMANENT-FIX-01. Local source checkpoint; installed validation pending.

The two hung-process samples land at Electron Framework 44.12.2 offset `0x7262c0`.
The matching ARM64 image shows a function prologue after an indirect call at `0xacb94c`.
The caller at `0xac9248` enters the dispatcher labeled `V8.InstallOptimizedFunctions`
in its tracing branch. This identifies the optimization job cleanup path reached during
Node callback processing. The captures do not identify why execution stopped there.
In the hour ending at the incident, only two of 18 stall warnings had plan logging in
the preceding ten seconds. The config subscription and explicit refresh both projected
all four plans before deduplication. Log only transitions and drain tagged logs
asynchronously with bounded buffering. A crash may lose a batch already being written.

The packaged Mac runs `supervisor.py --watch-main` independently of the sidecar.
Three-second heartbeats name every launched personal and company home. Sleep skew or
a delayed observer resets the 60-second window. Check `main-watchdog.log` and the last
`main-watchdog.sample` in the app log directory. A restart requires another 15 seconds
of idle Work projections. Active, queued or unknown runs defer it. The observer signals
only its own parent and uses kqueue to confirm exit before opening the same app bundle.
The persistent restart marker allows at most one attempt per 15 minutes. Normal quit
closes the pipe. A restart also closes the existing idle child pipes, so sessions may
briefly reconnect. This check does not lock out a new run racing with termination.

The Work grants store publishes a mode-0600 detached HMAC in `native-forward.json.policy`
alongside the legacy array. The per-child key travels through the existing connector
pipe; the account's encrypted store holds a separate key to authenticate rows on later
boots. The first upgrade imports validated legacy grants. Rotation, revoke, sign-out
and account replacement invalidate old file identities. Updated Work checks the signed
pair before and after calls; old Work still uses the listener. A torn pair denies access.
Consent mutations retain synchronous durable writes for immediate revocation. Ordinary
MCP requests do no Desktop file I/O. Peer authorization and company scope stay separate.

Verification: Electron tests cover real Python watchdog logic with intercepted signals,
sleep and recovery, SQLite activity, plan log deduplication, grant rotation and sign-out.
An accelerated disposable-parent probe with bundled Python 3.14 also exercised real
TERM, KILL and kqueue exit confirmation, intercepting only sampling and app launch.
The Work HTTP regression uses a hanging connector and the cross-repository pipe check
uses the real writer and verifier. No installed process was killed or replaced.

Review pass (2026-12-28, one stacked commit). Sampling the installed main process took
18.4 seconds cold and 2.4 to 3.3 seconds warm. The first build gave `sample` four seconds
and counted that pause as a suspended observer, so each diagnosis reset the 60-second
window: a virtual-clock run looped for 30 minutes with 26 failed samples and no restart.
Sampling now has 30 seconds, keeps the window unless the Mac slept meanwhile, and removes
its temporary file on failure. Opening the bundle is retried twice, two seconds apart,
because LaunchServices can still be retiring the instance that just exited. The watchdog
test compared an unresolved macOS temp path and failed as committed; it now resolves it.
Updated Work re-reads a half-replaced grant pair for up to 150 ms (see its session log).
Not changed: a restart budget spent on an attempt that is then called off still waits
15 minutes, and a failed spawn of the observer leaves the app without one until relaunch.

## Headless startup and low disk space (2026-12-26)

Before the first successful launch, the Work surface retries after 15, 30, 60, 120 and 240 seconds, then every five minutes. Wake and network recovery can bring forward a pending retry. Repeated first-run activation respects the timer. Opening a view, switching accounts or turning Work off cancels the retry. An old startup result cannot restart Work after it is turned off and back on. The `headless_start_failed` log records a Work code, a system error name or `unknown`.

Update preflight reads the existing volume without creating directories. The update driver reserves the account before checking the pin and disk space. On low disk space it runs the system's physical directory traversal from the verified npm cache directory, skips special files, and checks free space again. The `update_reclaimed_npm_cache` event reports a drop in cache disk usage. If the volume still lacks room, the driver leaves views, credentials and the running server alone.

After stopping Work, the driver copies and syncs the SQLite files and streams their digests before publishing the manifest and advancing the recovery marker. Restore stages and verifies the complete file set before replacing live files. A failed restore retains the snapshot and marker for the next recovery attempt. Account retirement waits for the update, stops any host that committed during sign-out and finishes recovery before clearing the reset marker.

Local verification used the Electron session, surface and Matrix lifecycle tests, including the pinned Work 0.1.53 binary in temporary homes. A synthetic 168 MiB database round trip through a failed trial preserved its digest. The Node event loop recorded a maximum delay of 22 ms in that run. This measurement covers local file I/O with a simulated trial. Installed-app recovery still needs release validation.

## Sidecar recovery after launch (2026-11-24)

The owner requested recovery from a dead local server without restarting Atum. At this checkpoint, the local build awaited release and installed-app validation.

## Diagnosis and existing mechanisms

Baseline: desktop main eaaec3c94590d8fd717f4293802424315212e66c. The supervisor is owned here: `apps/desktop/scripts/stage-work-runtime.mjs:36` copies `electron/work/sidecar/supervisor.py` into the packaged runtime. No runtime-fork change is needed.

In the baseline supervisor, `processes():22` runs ps with a one-second timeout. `Children.scan():67` does not catch that timeout; the steady-state loop calls it at line 191 every 200 ms. An exception unwinds through `main():279-280` into `Children.stop()`, whose line 94 calls `Popen.terminate()` (SIGTERM) on the server and gateways. The exception handler discards the reason and exits 1. The tagged-process scan already catches subprocess failures; the primary process scan did not. There is no steady-state HTTP health probe or heartbeat watchdog in this wrapper. Gateway discovery probes are startup-only.

This is a verified failure mechanism consistent with the reported heavy-load incident; the supplied gateway SIGTERM log alone cannot prove which supervisor exit condition fired. Other existing termination conditions include stdin EOF, child death, process/RSS limits, trial startup failure and lock contention. Electron ends stdin on abort/stop (`process.ts`); account retirement and app shutdown deliberately use that stop. We preserve those paths. The old Electron exit callback only cleared credentials and process state, so every unexpected wrapper exit was permanent until another explicit start.

## Fix

Extend the existing scan and lifecycle rather than introducing another supervisor. Allow five seconds for ps, sample at two-second intervals and retain the last ownership/RSS snapshot on a failed observation. Successful scans still enforce the existing tree budgets. Forced shutdown scans and token-based detached-helper cleanup remain intact.

After an activated incarnation exits unexpectedly, WorkSidecar clears its credentials and retries with delays of 1, 2, 4, 8, 16, then 30 seconds (capped, continuing until recovery or intentional stop). A minute of healthy runtime resets the failure count. Crash recovery disables continuation of threads. A failed recovery launch also retries; explicit stop cancels pending retries. Account generation checks prevent restarting an outgoing account. An uncommitted trial is never automatically replayed; a committed trial recovers as a normal run.

The owner surface observes unexpected exits, discards the dead view, and reopens through WorkSession's existing start/pairing path with capped retry delay. A hidden surface waits until shown. Retry can immediately request that same deduplicated start even if the old surface still looked ready. Account detach, Work off and deliberate update suspension cancel surface recovery. No auth reset is added to ordinary crash recovery.

## Verification

Behavior tests execute the Python ownership scanner with repeated simulated ps timeouts and a real child, then verify ownership observations resume. A real fake-server subprocess exits with code 7 while the control pipe stays open, proving the wrapper returns on server death. Electron tests exercise unexpected exit, replacement incarnation, capped retries, failed startup during recovery, explicit stop with and without an account change, automatic view recovery, and Retry after death. They assert behavior, not source text.

Focused sidecar/surface Vitest, Electron TypeScript and changed-file ESLint pass (exit 0). The packaged-runtime integration test is skipped without explicitly supplied release resources. Public guard is run against the committed patch before handoff. No installed app, owner data, credentials, builds, CI, deployments or dependency installs are used. Temporary dependency symlinks are removed before commit; clone footprint is approximately 367 MB.

## Review follow-up (2026-11-23)

Sol review P2: the surface reset its reconnect backoff each time a view paired. A sidecar that paired and then died at once was therefore reopened every second, and each reopen cancelled the sidecar's own growing backoff. The surface now resets its backoff only after a run of at least 60 seconds, the same healthy-run rule the sidecar uses. Test: `keeps backing off when each reopened sidecar pairs and dies at once`. It fails on the earlier code and passes with the fix.
