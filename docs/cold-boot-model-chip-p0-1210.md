# REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0: "Claude unavailable" on a cloud agent's model chip (2026-12-10)

Owner, 2026-12-10: "on .72 still getting this cold boot problem where relay models report error on the agent
chat. P0". The screenshot came from Desktop 0.20.72 on the Mac mini. It shows the cloud agent Raymond's composer chip
reading "Claude Sonnet 5.5" with a red alert glyph and the tooltip "Claude unavailable".

Line references are to `origin/main` at `c55f9200`, before the fix. This branch was cut from that commit. 0.20.72 is
`bad4f52e`, and none of these files differ between the two commits.

## What the chip reads for a cloud agent's relay model

**The answer is local-only.** The tooltip "Claude unavailable" has exactly one source:
`WorkAgentPlans.published !== true`. The `published` flag describes **this Mac's own** relay publication. It does
**not** read Claude's plan state (`[atum-work] plan=claude state=…`). It does not read server relay presence,
liveness or `mac_offline`/`no_mac` either. No other team's field produces this string.

The path, from origin to pixel:

1. **Origin (main process):** `apps/desktop/electron/matrix/main-work.ts:1353-1369`. This is the `readCatalog`
   callback passed to `createOwnerRelay`:
   ```ts
   published: host.enabled() && !workStopping && planFactTarget(bound, deviceServiceId).reporter.enabled() &&
     t3Mcp.isPublished(store, deviceServiceId),
   plans: currentNativePlans(bound)?.capabilities ?? {}
   ```
   - `host.enabled()` is false when the per-account Work-off marker exists (`work/sidecar/host.ts:342`).
   - `reporter.enabled()` is false when the owner opted out of plan-fact reporting
     (`work/surface/plan-facts.ts:75`, from `work/plan-fact-reporting.json`).
   - `t3Mcp.isPublished()` (`work/sidecar/t3-mcp.ts:194-199`) checks a **locally recorded** T3 MCP relay
     publication. The record is in this Mac's keychain-backed store, key `t3-mcp-publication`. It counts only if
     the platform acknowledged it (`work_t3_mcp_set` on the device-services endpoint), it is for **this**
     `deviceServiceId`, it has not expired and it is not `retiring`.
2. `createOwnerRelay().readPlans` (`work/surface/relay.ts:180-288`) copies `published` through unchanged. Server
   data from the shared bootstrap (`accountSnapshot` facts and liveness) adds `machines` and can turn a plan's
   `state` to `connected` (`withAccountModels`, `relay.ts:323-377`). It never touches `published`.
3. `WorkSurface.readAgentPlans` (`work/surface/surface.ts:320-327`) goes over IPC to the preload
   `window.atumMatrix.work.readAgentPlans(agentPrincipal)`. The renderer stores the result in `agent-plans-store.ts`,
   which keeps a durable SWR copy in localStorage, including `published`.
4. The renderer derives the chip state in `src/matrix/model-picker.tsx:558-570`:
   `workRelayPickerView({ published: agentPlans?.published === true, connected: agentPlans?.plans[plan]?.state === 'connected', … })`.
5. `src/app/work/relay-view.ts:57` sets `greyed = !published ? 'unavailable' : !connected ? 'connect' : undefined`.
   When the selection names that plan, `relay-view.ts:63,73-75` turns it into the chip
   `{ kind: 'greyed', greyed: 'unavailable' }`.
6. The copy comes from `src/app/work/relay-copy.ts:73`, `chipGreyed.unavailable: plan => \`${plan} unavailable\``
   (vi at `:118`), via `workRelayChipText` (`relay-copy.ts:226`).
7. Rendering: `model-picker.tsx:2985-2994` (`relayChip`) feeds `:2996` (`chipWarning`), which draws the red
   `AlertCircle` and the `Tip` label at `:3143-3170`.

The other red chip strings come from different sources, so the screenshot rules them out:

| Tooltip | Source | Local or server |
|---|---|---|
| `{Plan} unavailable` (screenshot) | `published !== true` | **local**: this Mac's publication flag |
| `{Plan} isn't connected on any of your Macs` | `plans[plan].state !== 'connected'` | mixed: this Mac's native plan **or** any of the owner's Macs that is online and serves the plan (server liveness) |
| `{Plan} limit reached` | `$work.planLimits` (`readPlanUsage`) | local |
| `{model} answered · …` | the last reply's fallback notice | server (the reply's notice) |
| `{Plan} can't answer: your Mac is offline` / `isn't ready for your assistants yet` | `cloudChoice.planAvailability` `mac_offline` / `no_mac` (`model-picker-copy.ts:196-200`) | **server** (model-choice snapshot), but only for saved cloud ChatGPT/OpenCode Go plans, never "Claude" |

### Two Macs signed in as the same owner

`published` takes nothing from the other Mac. Each Mac has its own publication record, keyed to its own
`deviceServiceId`. The `otherDevice` check at `t3-mcp.ts:291-296` looks only at records in this Mac's own store. A
second Mac therefore never makes this Mac's chip say "unavailable".

The reverse is the real defect. While Raymond's Claude plan was being served by an online Mac (the MacBook Air, or
the Mac mini itself through its native plan), the Mac mini's chip still said "unavailable" whenever **the Mac mini's
own** publication record was missing. `connected` already counts any online Mac of the owner that serves the plan
(`withAccountModels`). `published` does not, so the two halves of the same row disagree.

### Which explanation the code supports, given the 08:46–08:52Z log

The coordinator's evidence: the Mac mini logged `plan=claude state=connected` 31 times from 08:46:16.8Z to
08:47:52.6Z and never anything else. The report came minutes after boot.

- **(b) The chip reads something other than this Mac's Claude plan state.** The code supports this.
  `state=connected` feeds `connected` only. The tooltip comes from `published`, i.e. this Mac's T3 MCP relay
  publication (plus the Work-off marker and the plan-fact-reporting opt-out). `published` can be false while Claude
  is `connected`:
  - On every new Work incarnation, `t3Mcp.refresh` → `publish` (`t3-mcp.ts:282-420`) re-checks the stored record.
    If Work's native session list no longer contains the stored session (`:347-364`, "an auth reset or native revoke
    can invalidate a stored session"), the record is dropped. `isPublished()` then stays false until a new mint is
    acknowledged by `work_t3_mcp_set`.
  - The record also stays dropped if the connect link fails, which starts a 2–30 min cooldown (`:326-342`).
  - It stays dropped if the tunnel metadata never answers, if `work_t3_mcp_set` is refused or times out (15 s,
    `WORK_T3_MCP_SET_TIMEOUT_MS`), or if the record is `retiring`.
  - `retire` (sign-out) and `withdraw` delete the record.

  Failures log `[atum-work] t3_mcp_refresh_failed` or a `t3_mcp_*` code (`main-work.ts:812-816`). A missing
  `connectUrl` returns silently (`t3-mcp.ts:370-376`). **Next check on the Mac mini log for 08:46–08:51Z:** any
  `[atum-work] t3_mcp_` line, and whether the Mac mini sent `work_heartbeat` online. Heartbeats need
  `isPublished()` (`main-work.ts:664`), so no heartbeat from the mini means its publication was missing.
- **(a) The chip latches the startup state.** The code partly supports this. The picker re-reads on
  `planStatusRevision`, `bootstrapRevision`, a `work.view` change and window focus once the 30 s freshness has lapsed
  (`model-picker.tsx:519-551`). `observeNativePlans` → `surface.planStatusChanged()` fires when Claude connects, so the
  chip does re-read at 08:46:16.8Z. However, publication changes invalidate only when
  `nowPublished !== wasPublished` around one refresh (`main-work.ts:926-929`). Suppose a read lands while the record
  is temporarily dropped and is then re-published within the same refresh. Main sees `true → true` and sends no
  invalidation. The renderer keeps `published: false` until something unrelated invalidates it: the first `online`
  heartbeat (`main-work.ts:704-718`), a focus after 30 s, or a bootstrap push. The renderer also **persists** that
  `published: false` value as its durable SWR copy (`agent-plans-store.ts:428-436` with `persistEntries`), so the
  next cold boot repaints it at 0 ms until the first live read.

## Answers to the brief

### 1. Source of the chip state and the tooltip

See the path above. Copy: `relay-copy.ts:73` (en) / `:118` (vi), `chipGreyed.unavailable`. Component:
`MatrixModelPicker` (`model-picker.tsx`). Derivation: `relay-view.ts:57`. Every condition that produces the
`unavailable` error state on the chip:

- `readAgentPlans` returned a non-null `WorkAgentPlans`;
- with `published !== true` (Work-off marker, `workStopping`, plan-fact reporting off, or no acknowledged,
  unexpired, non-retiring publication for this `deviceServiceId`);
- and the selection, or the pick in flight, names that plan (`currentModel`);
- and `chipUnknown` is false (`model-picker.tsx:2933-2940`). On a **returning** user's machine it is always false,
  because a durable face exists (`hasDurableFace`). For a first-ever cold boot it is false once
  `useWorkPlansSettled()` passes (Work's `plansReady`) or its **4 s** grace runs out.

The relay warning is not suppressed by `swrReconciling`. Even while the chip is still painting the cached face, a
live `published: false` read draws the red glyph (`model-picker.tsx:2985-2996`).

### 2. Local or server-side?

**Local.** The relevant field is `WorkAgentPlans.published`, computed in `main-work.ts:1366-1367`. The only
server-side input is indirect: the platform has to acknowledge `work_t3_mcp_set` before this Mac records a
publication. Relay presence, liveness and `planAvailability` are not read for this string. The platform team does
not need to change anything for this tooltip.

### 3. A message sent while the chip shows it

The send path ignores the chip. `sendMessage` (`src/matrix/app.tsx:3572-…`) gates on attachments, channel state,
`paused` (the assistant's runtime readiness), length and turn inputs. It never reads `agentPlans`, `relayChip` or
`chipWarning`. A message to a cloud agent is posted to its Matrix room. The cloud runtime and platform relay then
route it to a consented, online Mac that serves the selected plan, or answer with the Atum model and attach the
fallback notice ("… answered · your Mac was off"). So during the window the message is neither failed nor queued
by the desktop. Routing is the platform's, and it does not consult this Mac's `published` flag. The chip is
cosmetic but misleading.

### 4. Does the chip update by itself?

It does on the normal paths: Claude connecting bumps `planStatusRevision`, which forces a re-read. The latch case is
in (a) above: a publication drop and re-publish within one refresh sends no invalidation, and the stale value is
persisted for the next boot.

### 5. State matrix (cloud agent, plan selected)

| State | Today | Should be (after this fix) |
|---|---|---|
| Starting (Work view `starting` or `plansReady` false; plan facts not known yet), returning user | Cached face, then **red "{Plan} unavailable"** as soon as a live read with `published: false` lands, before or after the 4 s grace | Neutral: cached face with its route mark, no warning, for as long as Work is starting, capped at `WORK_STARTUP_PLAN_READY_WAIT_MS` (30 s). Flips to ready on the next read once Work settles |
| Starting, first-ever (no durable face) | Pulse for up to 4 s, then **red** | Pulse, no warning, while starting (same 30 s cap) |
| Connected, this Mac published | Ready | Ready |
| Connected here, this Mac's publication missing, an online Mac of the owner serves the plan | **Red "{Plan} unavailable"** (the owner's minutes-after-boot case) | Ready. Server liveness says the plan can answer, consistent with `connected` |
| Not published anywhere (no Mac online serves it), after startup | Red "{Plan} unavailable" | Red "{Plan} unavailable" (unchanged) |
| Signed out / plan disconnected on every Mac, after startup | Red "{Plan} isn't connected on any of your Macs" | Same (unchanged) |
| Probe error after startup (`plan=… state=unknown reason=probe_error`, so not connected) | Red "isn't connected …" | Same (unchanged) |
| Plans read failed with no cache (`status: 'error'`) | "Models unavailable" + Retry | Same (unchanged) |
| Pinned to a specific Mac that is offline | Red "{Plan} unavailable" if this Mac is unpublished; otherwise the platform falls back | Red "{Plan} unavailable" unless the **pinned** Mac is online |
| Saved cloud ChatGPT/OpenCode Go plan, server `mac_offline` / `no_mac` | Red, server copy | Same (unchanged; server-owned) |

## What was supposedly fixed before, and why it does not cover this

- **2026-11-29, `a3b27bb8` "hold plan names and warnings until Work's providers answer"**
  (`docs/test-build-1129-polish.md` §2b, "the red mark, 'plan unavailable'"). It added
  `MatrixWorkProjection.plansReady` and `workPlansSettled()`/`useWorkPlansSettled()` with a **60 s** grace. It also
  set `chipUnknown = … (!workPlansReady || agentPlans === undefined)`, so no name, mark or warning showed while Work
  was starting.
- **2026-12-07, `030b34b5` (#278, REQ-SUBSCRIPTION-RELAY-10X-01 Slice 2) regressed it** in three ways:
  1. `WORK_PLANS_GRACE_MS` dropped from 60 s to **4 s**. The Mac mini's Work took about 10.6 s from the window's
     readiness gate to Claude connecting.
  2. `chipUnknown` gained `!hasDurableFace`, so on every returning user's machine the hold no longer applies.
  3. The new `swrReconciling` paint (cached face) was not added to the `relayChip` gate. A live `published: false`
     read draws the red warning on top of the cached face.
- Neither change touched the deeper cause of the minutes-after-boot report: the `unavailable` reason reads **only
  this Mac's** publication, while `connected` already counts any online Mac.

## Fix, round 1 (`3ee06430`, superseded in part by round 2 below)

1. **Startup is never an error.** While this Mac's Work is known to be starting (`workPlansSettled()` false), a
   *greyed* relay chip is not known yet. It is held: no red glyph, no tooltip. The chip shows the existing neutral
   visuals, the cached face on `swrReconciling` or the pulse on `chipUnknown`. The hold is capped at the existing
   `WORK_STARTUP_PLAN_READY_WAIT_MS` (30 s, "a paired Work view can wait this long … for its provider probe and
   publication"), so a Work stuck in `starting` still surfaces the warning. Limit and fallback chips are real
   reported facts and are not held.
2. **Availability follows what can answer.** A plan reads as available when this Mac is published **or** an online
   Mac of the owner serves it, with server liveness as the authority (`WorkRelayMachine.online`), honouring a device
   pin. This matches how `connected` is already derived.
3. **Self-update.** No new mechanism. The existing `planStatusRevision` and `work.view` invalidations re-read the
   plans, and the hold lifts in the same render as `plansReady`.
4. **Send path:** unchanged (see 3 above). There is nothing to wait for on the desktop, so no queue was added.

Not changed: the main-process publication refresh, i.e. why the Mac mini's record could be missing and the
`true → true` no-invalidation gap. Both are recorded above with the log lines that would confirm them on the Mac mini.

### What was reused, and the remaining custom code

Reused:

- `workPlansSettled()` and the grace pattern (`src/app/work/store.ts`). The pattern is now one `workPlansGrace(ms)`
  factory serving two hooks: `useWorkPlansSettled` (4 s, unchanged) and the new `useWorkPlanWarningsSettled` (30 s).
- `WORK_STARTUP_PLAN_READY_WAIT_MS` (`shared/matrix-work.ts`).
- The neutral visuals the picker already has: `swrReconciling` (cached face) and `chipUnknown` (pulse).
- The existing invalidations: `planStatusRevision` and `work.view`.
- Server liveness in `WorkRelayMachine.online`, as `withAccountModels` already uses it.

The remaining custom code:

- `relayGreyedPending`, three lines in `model-picker.tsx`.
- `workRelayServedOnline()`, a one-line helper in `relay-view.ts`.

**Copy:** unchanged. No new strings or keys were needed.

### Tests

- `src/matrix/model-picker.test.tsx`, block `REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0`:
  - A returning user's cached face shows no red mark through 11 s of Work starting, then flips to ready on connect.
  - A first-ever boot shows the pulse, never the error, then names the plan.
  - The error still shows once the 30 s bound runs out.
  - After startup, every real failure still shows: unpublished with no Mac serving the plan, the only serving Mac
    offline, a pinned Mac offline, signed out, and a probe error.
  - The two-Mac case reads ready.

  Without the picker fix, the four hold and two-Mac tests fail and the five failure-case tests pass.
- `src/app/work/store.test.ts`: the warnings grace is independent of the names grace and settles when the providers
  answer.
- `src/app/work/relay-view.test.ts`: `workRelayServedOnline`, with and without a pin.

## Round 2 (after cross-family review HOLD, three P1s)

### New production evidence

On the Mac mini cold boot at 08:45:58.8Z, Work was `ready` at 08:46:16.5Z and `view-start` at 08:46:57Z. The platform's
publication row puts the new publish token at about 08:47:00Z, **~62 s after boot**. The Air took about 24 s. A fixed
30 s hold therefore expires first on a single slow Mac.

### Why round 1 was not enough

- **P1-1.** The hold lifted when `plansReady` turned true or after a fixed 30 s timer:
  - `plansReady` waits for publication only during first-run onboarding;
  - the hold lifted before the replacement read landed, so a cached `published: false` could still flash;
  - a drop and re-publish within one refresh reads `true → true` and sent no invalidation;
  - the timer triggered no read.
- **P1-2.** `workRelayServedOnline` counted an online Mac for the plan even when that Mac did not offer the selected
  model, which the picker's own row already disables. The local-publication branch ignored a pin to another Mac.
  Account-wide machine facts ignored per-assistant eligibility, and cached `online` survived a failed refresh.
- **P1-3.** With no cached face and Work starting, a still-pending first read hit the 4 s `coldPlansTimedOut` and
  painted the red "Models unavailable" chip.

### What changed

- **Pending until the first publication attempt and the read after it (P1-1).**
  - Main tracks the Work incarnation whose first eligible `t3Mcp.refresh` has settled (`publicationSettled`,
    `electron/matrix/main-work.ts`). It projects `MatrixWorkProjection.publicationPending` until then, via a new
    `WorkSurfaceParts.publicationPending()` (`surface.ts`).
  - When that attempt settles, main waits up to 10 s for its heartbeat, so this Mac's liveness is online on the server
    before the read. It then calls `surface.planStatusChanged()`.
  - It also invalidates whenever the publication *record* changes. The new `T3McpPublication.publicationKey()` returns
    the session and expiry, so a drop and re-publish within one refresh is detected. This replaces the
    `nowPublished !== wasPublished` check.
  - The renderer's `workPlanAvailabilitySettled()` (`src/app/work/store.ts`) is false while Work is starting or
    `publicationPending` is set.
  - On the pending → settled edge the store marks the agent-plans reads (`markAgentPlansAvailabilitySettled`) and
    bumps `$workBootstrapRevision`. A greyed chip stays held until an entry comes from a read begun after that mark
    (`agentPlansReadAfterAvailability`). Entries hydrated from the durable cache count as before the mark.
  - A failed attempt settles too: the read after it shows the existing warning.
- **The outer bound is `WORK_PLAN_AVAILABILITY_WAIT_MS` = 120 s.** It runs from the first surface that asks, which on
  a cold boot is when the chats became usable. It is about twice the slowest observed publication: 62 s after boot,
  ~56 s after the chats. When it runs out it also marks and re-reads, so a publication that never settles still ends
  in the real warning. If Work starts again in the same window, the bound restarts instead of being inherited as
  already expired (review P2).
- **Not held when this Mac doesn't decide it (review P2).** A selection pinned to another Mac is not held while this
  Mac starts, so a known remote failure shows at once.
- **One judgement for the chip and the row (P1-2).** `workRelayServedOnline` is deleted. The picker's row matching
  moved into `workRelayModelServing()` (`src/app/work/relay-view.ts`), and both the rows and the chip's
  `currentServing` use it, so they cannot disagree. The rules:
  - **Eligibility:** main now projects the bootstrap's per-assistant `planEligibility` as `WorkAgentPlans.eligibility`
    (`relay.ts`). `workRelayPlanMachines()` reads any Mac not listed as eligible for this assistant as off.
  - **Model support and pin:** the pinned Mac must list the model; otherwise a Mac that lists it, or lists no models.
  - **Liveness:** on a stale or failed read, old `online` facts neither clear a warning nor raise "Macs off"
    (`workRelayLivenessKnown`).
  - **Plan-level:** `workRelayPlanPublished()` counts this Mac's publication only when the selection isn't pinned to
    another Mac; otherwise it needs an eligible Mac that is on.
- **A pending first read keeps the chip neutral (P1-3).** `chipColdFailed` stops the 4 s cold timeout from turning the
  chip red while Work is still starting. The inline "Try again" button (`data-matrix-plans-retry`) still appears at
  4 s.

### Why the Mac mini had to publish again (from code, unverified)

Ordinary quit keeps the record (`retire` runs only on sign-out). Two code facts point to the record being missing from
early in the boot, not merely renewed:

- During a renewal `state.published` is kept until the new one is acknowledged (`t3-mcp.ts:575`), so a renewal alone
  never makes `isPublished` false.
- The 08:46:57Z `view-start` is the loopback pairing callback in `refreshT3Mcp`. It is needed for a cookie-authenticated
  mint (`POST /api/auth/pairing-token`), i.e. the refresh minted a new session.

The branch consistent with both Macs minting at every boot is the session check in `publish()` (`t3-mcp.ts:347-364`).
It drops a stored record whose session is not in Work's native or loopback session list after Work restarts. If so,
**the record is dropped and re-made on every cold boot**. Other possibilities: a `retiring` flag left by an
interrupted withdraw, or a changed `deviceServiceId`. Confirm on the Mac mini by checking whether the stored session
appears in Work's session list right after Work starts. The R2 fix holds the chip neutral through that re-publication
either way.

### Tests (round 2)

Each test below fails without the round-2 change and passes with it:

- `src/matrix/model-picker.test.tsx`, block `REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0`:
  - (1) single Mac publishing at +62 s while Work is long ready: neutral throughout, then ready on the settle push;
  - (1b) same with no cached face (pulse);
  - (2) a failed attempt shows the warning after the read that follows it;
  - (2b) a publication that never settles shows the warning at 120 s, not before;
  - (3) a cached `published: false` at boot with the Mac in fact published shows no red flash;
  - (5) pinned Mac offline while this Mac is published: the warning stays, even while this Mac's publication is
    pending;
  - (6) the pinned online Mac lacks the selected model: the warning stays and that model's row is disabled;
  - the extended `P1-6` test: the chip stays neutral past 4 s, and 24 s, while Work starts, with Retry visible.

  The test of real failures after settle (not served, Macs off, signed out, probe error) and the two-Mac ready case
  pass both ways.
- `electron/matrix/main-work.test.ts` (4): `publicationPending` holds until the attempt settles; settling invalidates
  once; an unchanged refresh doesn't; a dropped and re-made record (`true → true`) does. The last part fails with the
  old `nowPublished !== wasPublished` rule.
- `src/app/work/store.test.ts`: availability semantics, the 120 s bound and its re-read, settling on the push, and a
  restart waiting afresh.
- `src/app/work/relay-view.test.ts`: pin, eligibility, stale liveness, model support, and the chip following the
  row.

## Round 3 (final review round: the remaining holes in P1-1 and P1-2)

- **P1-1(a): a failed read never counts as "after the settle".** `AgentPlansEntry.readSequence` is now stamped only by a
  verified read (`status: 'ok'`, `settleAgentPlansRead`). A rejected IPC read (`failAgentPlansRead`), an explicit main
  `error`, or a main `stale_cached` keeps the entry's previous number. An old `published: false` payload they preserve
  stays held (neutral chip). The card shows the existing read-error banner with its Retry (`data-matrix-plans-error`),
  never "unavailable".
- **P1-1(b): a pin to this Mac is judged by this Mac's id.** Main now projects `MatrixWorkProjection.deviceServiceId`
  from the existing `WorkSurfaceParts.deviceServiceId()`. A pin counts as "another Mac", and skips the startup hold,
  only when that id is known and differs. If the local id is unknown, the hold stays.
- **P1-2(a): freshness comes from the store entry.** Liveness counts as known only when the entry is not
  `stale_cached`, `error` or hydrated from cache, as well as the payload's own status. It is passed to both
  `workRelayPlanPublished(…, livenessKnown)` and `workRelayModelServing(…, livenessKnown)`, so a remote Mac's cached
  `online: true` cannot clear the warning after a failed refresh. Chip and row agree.
- **P1-2(b): the inventory wildcard applies only to a Mac with no inventory.** In `workRelayModelServing`, an unpinned
  model is unavailable when Macs are known and none of them either lists it or has no inventory at all. A Mac with no
  inventory still serves the whole plan, as before this PR.
- **P2:** the 120 s availability timer is cancelled when availability settles on its own, so it no longer causes a
  second re-read.

Tests: all eight new tests fail on round 2 and pass now.

- `model-picker.test.tsx`:
  - (R3 1-2) a rejected read, or an explicit bootstrap error, after settle: no red, and the read-error banner shows;
  - (R3 3-4) a pin to this Mac with no row for it, and a pin while the local id is unknown: neutral while Work starts;
  - (R3 5) a failed refresh makes cached remote liveness stale: the warning shows and the row is disabled;
  - (R3 6) unpinned, the only online Mac's inventory lacks the model: warning shown, row disabled.
- `relay-view.test.ts`: the wildcard rule.
- `store.test.ts`: no re-read at 120 s after settling.

The two-Mac "no inventory serves the plan" test passes both ways, which confirms the wildcard is preserved.
