# One Settings, and Work preferences under it (2026-12-07)

`REQ-SETTINGS-STREAMLINE-01`, desktop side (slices S1–S4). Owner, 2026-12-07 13:36 ICT: "we want Settings to be clear
and unconfusing, no hidden nesting, no confusing like 'what setting is this settings screen', while still preserving the
control, functionalities, and the hierarchy setup we have."

Plan: Fable rev 2/2.1, Astra `PLAN VERDICT: APPROVE`. The rule: only Atum's sheet is called **Settings**; Work's own (T3)
pages are **Work preferences**, framed under `Settings / Work / Work preferences`, with one way out.

## State: built, not live (S1–S3); S4 live with this Desktop release

Desktop ships a pinned Work runtime (`runtime-tools.json`, Work `0.1.31`). That runtime has none of the guest commands S1–S3
need, so on it every Desktop change below falls back to today's path (the `legacy` exit). S1–S3 become visible only when the
Work-side PRs merge **and** Desktop's pin advances to a runtime that carries them (its own backlog row). S4 needs nothing
from Work and is live once this Desktop release ships.

## Bridge (closed lists; no URL, environment id or free text crosses)

| Direction | Name | Where |
| --- | --- | --- |
| guest → host (`window.atumWork`) | `openSettings(target)` (user-activation gated), `hostsSettingsFrame: true`, `reportSettingsClosed()` | `electron/work/sidecar/preload.ts`, channels in `settings-contract.ts` |
| host → guest (`window.atumWorkCommands`) | `openSettings(page, { machine: 'local', instance? })`, `requestSettingsClose()` → `'closing' \| 'declined' \| 'absent'` | `electron/work/sidecar/host.ts` (`workSettingsRouteScript`, `WORK_SETTINGS_CLOSE_SCRIPT`) |
| main → window | `matrix:work:settings-trip-ended { serial, outcome }`, `matrix:work:host-settings-requested target` | `shared/matrix-work.ts` (`MATRIX_WORK_IPC`) |
| window → main | `openSettings(page, { instance?, trip? })`, `openPlanConnect(plan, trip?)`, `localPlanAction(plan, 'manage', trip?)`, `closeSettings()`, `cancelSettingsTrip(serial)`; `leaveSettings()` kept for `legacy` | `shared/matrix-work.ts`, `electron/work/surface/ipc.ts`, `electron/matrix/ui-preload.ts` |

Closed lists: `WORK_SETTINGS_PAGES` (`chat, appearance, keybindings, providers, general`; `SETTINGS_WORK_LINKS` is the same
list), `WORK_SETTINGS_INSTANCES` (T3's plan instances + local plans; a test keeps them in step),
`WORK_HOST_SETTINGS_TARGETS` (`work, aiPlans, appearance, notifications, billing`).

## S1 — Work's gear opens Settings › Work

The guest's `openSettings('work')` reaches main only from the owned view of the current account (`ownerCaller`) with a
known target; main publishes `host-settings-requested`; `work-screen.tsx` calls `requestMatrixSettings(target)`.

## S2 — main owns the trip; one exit

`WorkSurface` (`electron/work/surface/surface.ts`) keeps one `SettingsTrip { serial, state, dispatched, view, entry,
closeReported }`:

| State | Enters | Ends |
| --- | --- | --- |
| `pending` | the window starts a trip (`openSettings`/`openPlanConnect`/local Manage with `trip`) | `cancelled`: `attach`, a newer navigation, `cancelSettingsTrip(serial)`, the view it was routed into closing |
| `open` | first Settings route-on after dispatch (or routed while already on a Settings route) | `closed` on the guest's report (either order with route-off); `cancelled` on a newer navigation, view close or `cancelSettingsTrip(serial)` |
| `left` | route-off with no report | `closed` if the report follows; `left` at the next route-on, navigation or view close; `cancelled` on `cancelSettingsTrip(serial)` |

A stale serial is refused. The report is honored only from the owned view (host) and only for a trip routed into the live
view (surface). The projection carries `settingsExit: 'request' | 'legacy'`, which the host reads once per view on its first
Settings route (`typeof atumWorkCommands.requestSettingsClose === 'function'`).

Renderer (`src/app/work/work-settings-trip.tsx`):

- `request`: the frame (`WorkPreferencesFrame`) shows on any Work Settings route, however reached. Back, and Escape while
  focus is in the frame, call `closeSettings()`; `declined`/`absent` (or `closing` with no trip) focus the Work view; the
  window restores the trip's `returnTo` only on `settings-trip-ended: closed`. When `active` flips false (the rail left Work;
  the guest stays mounted) it sends `cancelSettingsTrip(serial)`.
- `legacy` (Work 0.1.31): unchanged: the "← Work settings" Back only on Atum-started trips, `leaveSettings`, immediate restore.

## S3 — origin at the opener; this Mac; one pending record

- `$workSettingsTrip` = `{ workBefore, returnTo: { pane }, serial }`, serials monotonic per window.
- Origins: Connections › AI plans Connect/Manage and local Manage → `{ pane: 'aiPlans' }`; Settings › Work rows →
  `{ pane: 'work' }`; model picker and subscriptions → `{ pane: null }`; onboarding and Work's title bar → none (no trip).
  The origin rides `AccountConnectRequest.origin`; `continueAccountConnect` starts a trip only when it is present.
- Main always sends `machine: 'local'` with a Desktop-originated page, so T3 resolves this Mac instead of inheriting a remote
  machine. On Work 0.1.31 a provider page with an instance is loaded (fresh document, resolves to this Mac), as before.
- Plan connect and local Manage now go through the same pending settings record (`navigateSettings`), reusing
  `beginNavigation` supersede and the `attach` generation; the old `pendingPath` reload path is gone.

## S4 — Settings › Work is the whole index

`settings-screens.tsx`: "Work on this Mac: On" (always; links to its switch in Devices & Macs), Providers & models (new,
`providers` page on this Mac), All Work preferences (renamed from "More Work settings"), MCP servers whose Back returns to
Work (`requestAssistantMcpSettings(principal, 'work')`). Copy in five locales (`settings-index-copy.ts`); ja "Work
preferences" is now 「Work の環境設定」 so it never reads as a second 設定.

## Review round 1 fixes (Codex Sol R1 `HOLD fe70c0ac`, three P1s)

- **P1-1 cancelled trip could still open Providers.** Each `SettingsTrip` records the navigation `request` that carries its
  page; `cancelSettingsTrip(serial)` on a still-pending trip drops the queued page and invalidates that request, so a ChatGPT
  preparation (or a route still in flight on an older runtime) finishes as a no-op. The rail-away cancel also moved into the
  Work store (`connectWorkBridge` listens to `$workActive`): on a cold start the Work screen unmounts with the rail before
  the guest exists, so its own effect never saw `active` go false. The screen's effect stays as a second, idempotent path.
- **P1-2 an early `legacy` exit probe was cached for the view's life.** Work installs its commands in an effect after async
  startup, so the first probe can run too early. Only `request` is now kept; `legacy` is provisional and re-read on a
  250 ms → 8 s backoff (about 16 s) while the view stays on a Settings route, on every later Settings navigation, and
  whenever the guest answers a close request (`requestSettingsClose` settles `request`).
- **P1-3 legacy Back opened an unrelated sheet.** The Work 0.1.31 Back now uses the trip's own origin (`restore`): a
  Settings section only when the trip left one; `pane: null` (chat model picker) returns to that screen with no sheet.

Regression tests (each fails on `fe70c0ac`, passes now): `surface.test.ts` "Sol R1 P1-1" ×2, `host.test.ts` "Sol R1 P1-2"
×2, `work-screen.test.tsx` "Sol R1 P1-1" (cold-start rail) and "Sol R1 P1-3" ×2.

## Deferred

- S5 (Work-side labels) and the Work-side halves of S1–S3: `atum-work` PRs.
- S6 (delete `workSettingsRouteScript`'s pushState fallback, `workEntryReturnScript`, `leaveSettings`, the `legacy` branch):
  only after a Desktop release whose pinned runtime carries S2/S3 passes the packaged-pair check.

## Verification

`npm run typecheck` (boundary, ui, consumer-browser, electron) passes. ESLint on every touched file: 0 errors. Vitest focused
set (`electron/work`, `electron/matrix/main-work`, `src/app/work`, `src/app/connections`, `settings-index`,
`settings-revamp`, `settings-slice2/3`, `model-picker`, `assistant-mcp-settings`): 975 passed, 5 skipped. Wide run (`src`,
`electron/matrix`, `shared`): everything this change touches passes (`app.test.tsx` legacy trip end-to-end and
`launch-notice.test.tsx` updated for the new call shapes); the remaining failures (`message-time`, `setup-methods`, the Hermes
job runner/startup/jobs files, the flyer render) fail identically on an untouched `5d3335b6` checkout. Not run here: the
packaged-pair manual passes and real provider sign-ins (need the Work-side PRs and a pin bump).

Round 2 (after the Sol R1 fixes): `npm run typecheck` passes; ESLint on the touched files 0 errors, no new warnings; Vitest
`electron/work`, `src/app/work`, `src/app/connections`, `src/matrix/settings-*`, `model-picker*`, `assistant-mcp-settings`,
`app.test.tsx`: 1543 passed, 5 skipped (72 files).
