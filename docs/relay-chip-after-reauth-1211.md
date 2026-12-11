# REQ-RELAY-CHIP-AFTER-REAUTH: the relay chip stays in error after Claude is signed in again (2026-12-11)

Owner, 2026-12-11: "agent chat relay gets model picker error - even long after boot - seems to be whenever claude auth
expires and I have to login again via Work - but even after reauth on work, seems to be the relay isn't refreshing or
picking up automatically". The screenshot shows the agent Raymond's composer chip reading `Claude Sonnet 5.5` with the
red error mark, in a chat where the agent had answered normally earlier.

This is a mid-session bug, separate from the cold-boot one in `cold-boot-model-chip-p0-1210.md`. Line references are to
`origin/main` at `3daa03a7`.

## How the chip learns about this Mac's Claude sign-in

1. Work reports its providers on the `subscribeServerConfig` stream (`providerStatuses`), which Desktop already watches
   (`electron/work/surface/model-default.ts`). Desktop also re-reads them itself with `server.refreshProviders` on the
   60 s publication beat, at most every 5 minutes (`refreshWorkPublication`, `electron/matrix/main-work.ts`).
2. `observeNativePlans` projects them (`plan=claude state=connected|disconnected`). When they change, it
   (a) tells the window to re-read the plans (`surface.planStatusChanged()`) and (b) reports this Mac's new plan fact to
   the platform (`refreshPlanFacts` → `WorkPlanFacts.refresh` → `work_subscription_report`).
3. The window's re-read (`readAgentPlans`) goes through the shared model bootstrap, which returns the platform's account
   snapshot. This Mac's row there (`fact.status`) decides whether this Mac counts as online for the plan
   (`workRelayMachines`, `relay.ts`), and so the chip's `currentServing` (`workRelayModelServing`, `relay-view.ts`). The
   platform also routes relay turns by that fact.

## Cause

Two gaps, one on each side of the sign-in.

**The read beats the report (why the error stuck "long after").** In step 2, (a) ran before (b) had reached the
platform: `refreshPlanFacts()` was fire-and-forget. The window's read therefore found this Mac's *previous* fact. After
a lapse, that is harmless (the next read shows it). After the owner signs in again, the read finds `disconnected`, this
Mac reads as off, and the chip shows `Claude unavailable`. Nothing asks the window to read again afterwards:

- the heartbeat invalidates only on an offline → online change, and the tunnel never went offline;
- the publication beat invalidates only when the T3 MCP record changes;
- the window's own focus re-read needs a window focus change after its 30 s freshness.

So the chip kept the error until an unrelated event, in practice a restart.

The stale input is the platform's fact for this Mac, as read by the window *before* the report landed. `connected` and
`published` were already right. `lastTurn` is not the cause: production never passes `lastFallback`. `limit` is not
either: a plan reads `exhausted` only at 100 % usage, and an auth failure drops the plan's usage window.

**Work does not re-check a sign-in by itself (why recovery took minutes, or longer).** In Work (T3), the Claude
provider has no sign-in controller. The owner signs in again with `claude auth login` (Work points there), and nothing
watches the credentials. Work re-probes Claude only:

- at startup;
- on its own 5-minute timer, which needs a foreground `provider-status` activity lease from Work's web client;
- on a settings change while signed out;
- on `server.refreshProviders`.

A failed turn does not change the provider snapshot either. Once the owner leaves Work, the lease is gone, so only
Desktop's own 5-minute re-read noticed the new sign-in.

## Fix

Native first. There is no new stream or loop: the existing `providerStatuses` subscription, the existing
`server.refreshProviders` re-read and the existing 60 s publication beat are reused.

1. **Read again once the platform has the fact.** `WorkPlanFacts.refresh` now resolves `true` when the platform
   acknowledged a fact that differs from the last one it acknowledged from this Mac: a sign-in change, a new model
   list, or the first report. A skipped or periodic repeat resolves `false`. `refreshPlanFacts` (`main-work.ts`) then
   tells the window to read again (`surface.planStatusChanged()`). This covers every report path. If a report fails,
   the next beat retries it, and the window reads again when that retry lands. `observeNativePlans` still tells the
   window at once too, because this Mac's own catalog changed.
2. **Re-check a lapsed sign-in sooner.** `nativePlans` remembers which plans were signed in during this Work run. When
   one of them now reads signed out, the 60 s beat re-reads Work's plans every time (`LAPSED_NATIVE_REFRESH_MS`), not
   every 5 minutes. This lasts up to 30 minutes after the lapse (`LAPSED_SIGN_IN_WATCH_MS`) and ends as soon as the
   plan reads signed in again. A plan the owner never signed in to, or signed out of before this run, keeps the
   5-minute cadence. So an unused plan never costs a re-probe a minute.
3. **Re-check when the owner leaves Work's Settings.** The chip's Connect fix opens Work's provider screen
   (`openPlanConnect`). When Work reports that the view left its Settings routes, Desktop re-reads the plans at once.
   A view that goes away is not counted.

With these, a sign-in made in Work shows in the chip and reaches the platform within seconds when the owner signs in
from Work's Settings or Work notices on its own. Otherwise it takes at most one 60 s beat. The chip then clears on
the read after the report. The relay routes again as soon as the platform has the fact.

Not changed: Work itself. A Work-side credential watcher, or a re-probe after an `authentication_failed` turn, would
let Work publish the change on its own. Desktop would pick that up through the same stream with no further change.
That is a follow-up for the Work runtime.

## Tests

- `electron/work/surface/plan-facts.test.ts`: `refresh` says whether the platform's copy changed. The sequence is
  signed in → repeat skipped → lapsed → signed in again with the first report refused → the retry lands (`true`) →
  repeat (`false`).
- `electron/matrix/main-work.test.ts`, block `REQ-RELAY-CHIP-AFTER-REAUTH`:
  - signed in → lapsed → signed in again, with each Claude report held open: the window is told once at the change,
    and once more only after the platform acknowledged it; an unchanged repeat says nothing; a refused report is
    retried on the next beat, and the window reads again when that retry lands;
  - the re-read cadence: none on a 50 s beat while signed in; one on each beat after the lapse; the re-read that finds
    the new sign-in reports it; back to 5 minutes afterwards; an immediate re-read on leaving Work's Settings, but not
    when the view goes away.

All three tests fail on `origin/main` and pass with the fix. Every suite under `electron/work`, plus `main-work`,
`src/app/work` and `model-picker`, passes: 779 tests, 5 skipped.

## Verification on a real Mac (owner or coordinator)

1. With Claude signed in and an agent chat on `Claude Sonnet 5.5`, run `claude auth logout` on the Mac. Within a
   probe (at most 5 minutes), the log shows `[atum-work] plan=claude state=disconnected reason=signed_out` and the chip
   shows the error.
2. Run `claude auth login`, or sign in from Work's provider screen and close Settings. Within about 60 s (seconds from
   Settings), the log shows `plan=claude state=connected`, and the chip clears without a restart. A message sent then is
   answered by the plan, with no fallback notice.

## Review (Sol R1, 2026-12-11)

- P1 fixed: a sibling provider's refused report no longer swallows another plan's landed change. `WorkPlanFacts.report`
  returns the change and the refused plan is retried on the next beat, because it was never recorded. An explicit
  withdrawal still throws on any refusal. Test: "reports a landed change even when a sibling plan's report is refused".
- P2 deferred, not blocking: scope the accelerated re-check to the lapsed provider (Work's `refreshProviders` accepts an
  `instanceId`) and narrow the Settings-exit probe. Today both refresh every provider, at most once a minute for 30
  minutes after a lapse plus once per Settings exit.
