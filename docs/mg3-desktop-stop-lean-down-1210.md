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
  - An older Shell leaves `state` out (`undefined`), so `interrupted` alone decides the outcome. An explicit
    `state: null`, or a `state` that contradicts `interrupted`, is refused, the same way Shell refuses it.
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
    it either re-armed Stop or settled it quietly. Now only real evidence releases a `stopping` press:
    - S2's confirmed settled `io.atum.progress` line from the bound agent for that exact turn
      (`matrixCloudStopSettled` in `cloud-stop.ts`), arriving with `m.typing: false`;
    - the turn answering or clearing, which moves the target away;
    - a later press that answers `stopped`/`completed`.

    A lapsed typing signal on its own (legacy S1 typing expires at about 30 s while the turn may still run) only
    drops "Stopping…". Stop stays on the same unanswered turn and can be pressed again; it is not dismissed
    (Codex Sol R1 P1). The press is kept as an internal `unconfirmed` result, which is retryable and quiet, so
    S2's settled reply still settles the turn if it lands on a later update than `m.typing: false` (Codex Sol
    R2 P1). A settled line must carry both `phase` and `kind` `settled` (R2 P2).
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

## Review

- Codex Sol R1 returned `HOLD e12545bb` on one P1: a typing lapse after `stop_requested` dismissed Stop for a
  live turn. It also raised one P2: explicit `state: null` should be refused. Both are fixed in the follow-up
  commit, with regression tests in `use-cloud-stop.test.tsx`, `app.test.tsx`, `cloud-stop.test.ts` and
  `host-stop.test.ts`.
- Codex Sol R2 raised one P1: when typing dropped before S2's settled direct reply, the press was erased and
  Stop stayed enabled. It also raised one P2: require `kind: 'settled'`. Both are fixed in the third commit,
  with regression tests in the hook and app suites. The hook test fails on the R1 code.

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
