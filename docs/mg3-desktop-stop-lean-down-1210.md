# M-G3 Desktop: Stop contract and working-heuristic lean-down

Date: 2026-12-10 · Request `REQ-WHOLE-SYSTEM-LEAN-PASS-01`, Wave 1 P0 `M-G3`, Desktop slice.
The platform slice is live: atum-platform#1142 (`674667746`).

## Live platform contract

- `POST /api/host/stop` (owner turn) still returns `ok`, `requestId`, `cancelled`, `interrupted`, and now adds
  `state`:
  - `stopped` (`interrupted: true`): the turn stopped.
  - `nothing_running` (`interrupted: true`): nothing was active. This counts as a clean success.
  - `stop_requested` (`interrupted: false`): the stop is in progress and can be retried. Shell no longer caches it as
    terminal.
  - An older Shell leaves `state` out, so `interrupted` alone decides the outcome. A `state` that contradicts
    `interrupted` is refused, the same way Shell refuses it.
- On Stop, S2 immediately sends `m.typing: false`, then the settled `io.atum.progress` edit
  (`atum.agent-turns/1.3`, `owner_private`, `phase/kind: settled`). The existing
  `matrixHideEndedTransientLines` rule already hides a settled line, so the working line and typing both
  clear without client changes.

## What changed

- `electron/matrix/device/host-stop.ts`: the manual receipt reads `state` directly and falls back to
  `interrupted` when `state` is absent. `nothing_running` maps to the shared `completed` outcome. That is the
  outcome legacy S1 already sends for "the turn had already ended", and `main.ts` already settles the local
  turn on it, so `electron/matrix/main.ts` is untouched. The schedule receipt's `finished` also maps to
  `completed`.
- `shared/matrix.ts`: `MatrixCloudStopOutcome` loses the separate `finished` state:
  `'stopped' | 'stop_requested' | 'completed'`.
- `src/matrix/cloud-stop.ts`: `executeMatrixStop` used two divergent branches (schedule and manual) with
  different mappings. It now has one request and one lookup: `stopped → stopped`, `stop_requested → stopping`,
  `completed → settled`. A `completed` from a manual turn now settles at once and no longer passes through
  `stopped`.
- `src/matrix/use-cloud-stop.ts`:
  - **Deleted the 15 s `MATRIX_STOP_SETTLE_MS` timer.** It guessed whether an unconfirmed Stop had worked: at 15 s
    it either re-armed Stop or settled it quietly. The turn's own end now releases a `stopping` press at once, in
    the same effect that already released `stopped` and `refused` presses. That end is `m.typing: false` together
    with the settled progress line.
  - **`stop_requested` can be retried right away.** "Stopping…" stays visible but the button is enabled. A second
    press sends a fresh request, because the host gives each manual press a new `requestId`. Schedule Stop
    behaves the same way and keeps its stable per-execution request ID.
  - The duplicated success and failure release paths are now one `finish` handler.

## Deleted heuristics

1. `MATRIX_STOP_SETTLE_MS = 15_000` and its settle/re-arm `setTimeout` effect in `use-cloud-stop.ts`.
2. The latch that kept a `stop_requested` press disabled for up to 15 s (`requested` included `stopping`).
3. The divergent schedule and manual outcome branches in `executeMatrixStop`, and the separate `finished`
   outcome state.
4. The duplicated `.then`/`.catch` release logic in the Stop hook.

## Kept on purpose

- The `latch` ref in `useMatrixCloudStop` keeps Stop on the unanswered question after the `m.typing` signal
  from another device lapses (about 30 s). Legacy S1 turns and long turns still need it (see the app test
  "keeps the cloud Stop through a long turn after the typing signal expires").
- Local cloud-handoff dismissal (`hasOnlyLocalCloudHandoff`): a turn this Mac handed to the cloud whose answer
  never reached it.
- Legacy S1 `stopCloudTurn`, the Mac-local `cancelHermes` Stop, schedule Stop (`operation: 'stop'`), and
  network-error retry (any failure → `refused`, re-pressable) are unchanged.

## Verification (local, 2026-12-10)

- Vitest: `host-stop`, `main-host-stop`, `device/cloud-stop`, `cloud-stop`, `use-cloud-stop`, `app.test.tsx`
  (full), `agent-desk`, `assistant-card`, `typing-indicator`, `roster-working`, `matrix-progress-marker`,
  `matrix-transient-lines`, `main-cloud-assistant-send`, `ui-preload`. See the commit for the counts.
- `tsc -p . --noEmit` and `tsc -p tsconfig.electron.json --noEmit` both pass.
- eslint reports nothing on the changed lines. The 2 `perfectionist/sort-imports` errors at `shared/matrix.ts:8`
  already exist on `origin/main`.
- `python3 scripts/public_guard.py --base origin/main` passes.

## Follow-up

- Mobile's Stop and working heuristics (the iOS slice of `M-G3`) are a separate surface and are not in this
  change.
