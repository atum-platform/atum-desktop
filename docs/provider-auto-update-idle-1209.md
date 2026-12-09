# Background idle AI plan auto-update (`REQ-PROVIDER-AUTO-UPDATE-01`)

Date: 2026-12-09 · Desktop slice 1. Copy: the locked 5-locale spec
`copy-provider-auto-update-20261209` (Neon copy authority; 33 keys, 165 strings).

Atum keeps ChatGPT, Claude, Antigravity and OpenCode current on this Mac **quietly, only while no
turn runs on that plan**, through T3 Work's own provider-update RPCs. Actionable states fold into
Atum's single rail update pill; the manual fallback lives only in **Settings › Connections › AI
plans**. There is no second "Update providers" button anywhere in the shell.

## Adopt-and-reuse (no hand-rolled package managers)

| Need | Native T3 Work primitive used (wire-checked against `atum-work@5d1433b8ae`) |
|---|---|
| Which plans are behind | `server.refreshProviders` → `ServerProvider.versionAdvisory` (`status: 'behind_latest'`, `canUpdate`) and `updateState` (`packages/contracts/src/server.ts:192-299`). Read through the existing `readWorkProviders(origin, owner, true)` (`electron/work/surface/provider-config.ts`). |
| Run the update | `server.updateProvider` `{ provider: driver, instanceId }` (`packages/contracts/src/rpc.ts:587,807`; server `providerMaintenanceRunner.updateProvider`). T3 already holds one lock per installation (`An update is already running…`), re-checks ownership, resolves the latest version, checks model compatibility and verifies after. Needs `providers:manage` (`apps/server/src/auth/RpcAuthorization.ts:74`). |
| Is a turn running on the plan | `orchestration.subscribeShell` first `snapshot` item: `threads[].providerInstanceId` + `activeRunId` / `status` (`packages/contracts/src/orchestrationV2.ts:2403-2440,2585`). Socket closes right after the snapshot. |
| Socket / auth | Existing `workOwnerSocketTarget` + `openWorkWebSocket` (bootstrap bearer first, owner cookie fallback) and `createWorkLoopbackFetch` (pairs the owner once on a loopback 401, exactly as the Connect MCP refresh does). |
| IPC | Existing owner-checked `matrix:work:request` channel (`requireUi`), two new request kinds; one new push channel `matrix:work:provider-updates-changed`. |
| UI | `SettingsRow` + `SettingsTip` (`role="status"`), the existing `SidebarUpdatePill` and its restart dialog, `requestMatrixSettings('aiPlans')` deep link. |

The only custom code is the *when* (idle gating, offline wait, single flight, backoff, teardown)
in `electron/work/provider-updates/coordinator.ts`; T3 has no "update when idle" scheduler.

## What changed

- `apps/desktop/shared/matrix-provider-updates-copy.ts` — `MATRIX_PROVIDER_UPDATES_COPY`, 33 keys ×
  `en`/`vi`/`ja`/`zh`/`zh-hant`, generated from the spec tables (en/vi byte-exact), typed
  `{plan}`/`{status}` interpolation (`matrixProviderUpdatesText`).
- `apps/desktop/shared/matrix-provider-updates.ts` — read-only snapshot type (plans + state, no
  versions/commands/error text), plan names/instances, `providerUpdatesLine` (§5.2 priority:
  updating › waiting › failed › offline › available › checking › updated › up to date; names the
  plan only when it alone holds the state) and `providerUpdatesPillState` (attention › available ›
  updating).
- `apps/desktop/electron/work/provider-updates/coordinator.ts` — `ProviderUpdateCoordinator`:
  - first check 90 s after Work is up, then every 6 h; manual `check` / `update` / `retry`;
  - a plan updates only when **no thread on any instance with the same driver** (they share the
    installation, matching T3's `instancesSharingInstallation`) has a run in flight; an unreadable
    thread list counts as busy; busy → `waiting_for_turn`, re-looked every 60 s;
  - idleness is re-read right before each update; one cycle at a time (requests during a cycle
    coalesce into one follow-up); updates run one after another;
  - offline (`net.isOnline()`) → no Work call, `offline` shown, resumes on `networkOnline()`; the
    network is re-checked right before each installer call, so going offline mid-check leaves the
    plan `available` and the row `offline` instead of starting an update;
  - only a verified update counts: `updateState.status: 'succeeded'` (or no state and no longer
    behind). T3's `failed` and `unchanged` (could not verify the installed version, or still behind)
    are `failed` with exponential backoff (5 min doubling to 6 h), never `Updated`; a manual retry
    clears the backoff;
  - `stop()` aborts the in-flight socket, forgets all state and publishes `null`.
- `apps/desktop/electron/work/provider-updates/wire.ts` — the three RPCs above. Work's bootstrap token
  permits `server.refreshProviders` and refuses `orchestration.subscribeShell` and
  `server.updateProvider`, so those two always use an owner-cookie socket ticket (never the bearer).
  On cold headless startup there is no owner cookie yet: the ticket request's loopback 401 pairs the
  owner view once (`createWorkLoopbackFetch`), then retries with a fresh timeout. Every step honours
  the coordinator's `AbortSignal`: `readWorkProviders` closes its socket on abort and skips the cookie
  fallback, and nothing pairs after `stop()` (main-work's pairing hook also checks the coordinator
  still owns that Work incarnation). A genuine `ServerProviderUpdateError` is never retried.
- `electron/work/surface/provider-config.ts` — `readWorkProviders(…, signal?)`; the socket-ticket
  request registers the caller's signal through `withLoopbackTimeout`, so a post-pairing retry gets
  a fresh 8 s timeout but still stops on the caller's abort (also benefits `local-plans.ts`).
- `electron/matrix/main-work.ts` — coordinator bound to one Work incarnation of the signed-in account;
  reconciled on every publication beat (Work ready, the 60 s timer, wake, network back); stopped on
  quit, `retire` (sign-out / account switch), Work off and incarnation exit. `main.ts` passes
  `online: () => net.isOnline()`.
- `shared/matrix-work.ts`, `electron/work/surface/ipc.ts`, `electron/matrix/ui-preload.ts` —
  `readProviderUpdates`, `providerUpdateAction(action, plan?)` (strict parse: known action, known
  plan, no extra keys), `onProviderUpdatesChanged`.
- UI: `src/app/connections/provider-updates-row.tsx` (one quiet row at the foot of
  `AccountSubscriptionsSection`, `Update now` / `Updating…` / `Try again` / `Check for updates`,
  sr-only per-plan lines via `a11y.planStatus`), `provider-updates-store.ts` (one atom shared with
  the pill), `SidebarUpdatePill` fold (Atum's update always wins; plan-only states change the tip
  and glyph and open AI plans; a background update changes the tip only; the restart dialog adds
  `dialogIncludedNote` + `Open AI plans` when plan updates are queued). `SettingsTip`/`SettingsRow`
  gained an optional accessible name for the `(?)`.

## Known gaps / follow-ups (honest seams)

- **Antigravity** joins the row only when T3 advertises a one-click update for it
  (`versionAdvisory.canUpdate`). Today the Codex, Claude and OpenCode drivers enrich their snapshots
  with a version advisory; Antigravity does not appear to, so it stays out of the row rather than
  showing a state Atum cannot act on. Follow-up is in Work, not Desktop.
- There is a small window between the idleness read and T3 starting the update in which a new turn
  could start. T3 has no "update only if idle" flag; adding one to `server.updateProvider` would close
  it. The window is seconds; the check is repeated before every update.
- Background updates may pair the owner view once on a cold headless start (as the Connect MCP
  refresh already does), because the idle check and the update need the owner session.
- **Work-side companion (Sol R1 P1 #2):** an installation-gate turn lock in `atum-work` so T3 itself
  refuses to start an update while a turn runs on an instance sharing the installation. Lands in
  `atum-work` after Work 0.1.38.
- The rail pill only renders where Atum's own updater is present (`status.desktopUpdate`); dev builds
  without it show plan states in Settings only.

## Review log

- Sol R1 (`f007eaed`): HOLD. Desktop P1 #1 (cold headless owner session before `subscribeShell`) and
  P2s (online re-check before the installer, abort through `check()`, `unchanged` ≠ Updated) fixed
  in the follow-up commit with regression tests (`wire.test.ts`, `coordinator.test.ts`). P1 #2 is the
  Work-side companion above.

## Verification

See the commit's local verification table (4 typechecks, focused vitest suites, ESLint on changed
files, `scripts/public_guard.py --base main`).
