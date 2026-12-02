# Choose a Mac: the desktop slice (2026-12-03)

Authorization: owner 12-03, "go with your judgement on all", for the Mac choice for the relay. This is the desktop slice (D) of the
Mac-choice design. It builds on the platform contract in atum-platform PR #992 (`spec/work-route/v1.5`, `spec/agent-turns/v1.7`,
`spec/device-service/v1.8`, migration `0592`). Branch `feat/mac-choice-desktop`.

## What the owner sees

- **"Runs on" in the model picker.** A plan provider (ChatGPT, Claude, Antigravity) gets one row at the top of the list column, above
  the models: `Automatic · Mac mini · MacBook Pro`. Automatic is the default. Under Automatic, a caption says "Now: Mac mini".
  - The row appears only when **two or more** of the owner's Macs serve the plan. With one Mac there is nothing to choose.
  - An asleep Mac is drawn in faint ink with a small "asleep" label. It can still be chosen. A turn meant for it answers from
    the cloud, with the agent's honest line.
  - With four or more Macs the row becomes a pop-up button with the same items.
  - The row shows on the plan the saved selection names. A Mac choice rides that one selection (one per assistant). On another
    plan's rail there is no row until a model of that plan is picked.
  - Picking a model never changes the Mac. Picking a Mac keeps the model and its thinking level.
  - No cost is shown anywhere.
- **The agent icon shows the Mac doing the work.** The icon beside the assistant's name (roster row, title bar, card) follows the
  latest `io.atum.served` marker in the assistant's chat. Tooltips, in all five locales:

  | State | Icon | Tooltip |
  |---|---|---|
  | Automatic, served by the mini | Mac mini | `Mac mini · Automatic` |
  | Chosen MacBook Pro, which served the turn | laptop | `MacBook Pro` |
  | Chosen MacBook Pro, asleep | laptop, dimmed | `MacBook Pro · asleep` |
  | Chosen Mac asleep, the last turn fell back | cloud | `Cloud · MacBook Pro asleep` |
  | No turn served yet | the predicted Mac: the chosen one, else the first online Mac in the platform's order | `Mac mini · Automatic` |
  | Plan read failed | nothing | — |

  The old rule, "this Mac when it is one of the serving Macs", is gone. It showed the Mac you were viewing from, which was often not
  the one doing the work.

## How it works

| Piece | Where |
|---|---|
| Selection type gains `deviceServiceId` (absent = Automatic) | `shared/matrix-work-relay.ts`, `electron/work/surface/plan-contract.ts` |
| `x-atum-work-selection-device: 1` on `work_selection_read`, `work_selection_set`, `work_plan_eligibility_read`, `work_power_report`. It is never sent on the Mac's own plan report or sync pull. | `electron/work/surface/platform.ts` |
| Macs listed in the platform's Automatic order: `work_plan_eligibility_read` `machines`, the same order the agent tries them in. Without it (older Shell, failed read) the rows keep the account read's order. | `electron/work/surface/relay.ts` `rankWorkRelayMachines` |
| The Mac write: the existing `work_selection_set` with the same model and level, plus `deviceServiceId`, which is a UUID for a Mac or `null` for Automatic. A model pick omits the field, so the platform keeps the stored Mac. | `relay.ts` `select(…, mac)`, `selectRelay` IPC (`shared/matrix-work.ts` parser, `ui-preload.ts`, `surface/ipc.ts`, `surface.ts`) |
| The pending pick keeps the chosen Mac through a model pick on the same plan | `src/matrix/agent-plans-store.ts` |
| Served marker reader (a strict mirror of the protocol's `readAgentServed`; the desktop vendors no protocol package) | `shared/matrix-agent-served.ts` |
| Each assistant room's latest marker. It is read from the newest agent message that carries it (answer, fallback notice, or progress line as edited); your own messages never count. | `src/matrix/room-preview.ts` `matrixRoomServed`, projected as `MatrixRoom.served` in `conversations.ts` |
| One store of receipts per agent principal, bound from every snapshot | `src/matrix/agent-served-store.ts`, `app.tsx` |
| Icon rule and tooltips | `src/matrix/agent-place.ts`, `agent-place-copy.ts`, `agent-place-icon.tsx` |
| The row | `src/matrix/model-picker-runs-on.tsx` (copy colocated, five locales), `model-picker-panel.tsx` `header`, `model-picker.tsx` |
| Keep-awake report | `platform.ts` `createPowerReporter`, `main-work.ts` `reportKeepAwake`, `main.ts` (`keepAwake` dep and the Settings toggle) |

### The icon rule, precisely

1. A receipt saying `mac` wins, if that Mac is in the plan's list and either the selection is Automatic or the receipt names the
   chosen Mac. A receipt from another Mac is from before the owner switched, so the prediction shows instead.
2. A receipt saying `cloud` shows the cloud in two cases: while the chosen Mac is asleep, or, under Automatic, while every serving
   Mac is asleep. Once a Mac that can answer is online again, the next turn goes there, so the prediction shows.
3. Prediction: the chosen Mac (dimmed while asleep); else the first online serving Mac in the platform's order; else the only
   serving Mac, dimmed; else "your Macs".

### Keep-awake

The design put `power.keepAwake` in the device hello. The platform slice found that the hub has no platform write path, so it
exposes the owner's own Work operation `work_power_report {deviceServiceId, keepAwake}`. The desktop sends this Mac's keep-awake
**setting**, `keep-awake.json` `on`, which is the same preference behind the `[keep-awake] state=on reason=cloud_device`
transitions. It does not send whether power is held at the moment.

- **When it is sent:** on every Work publication refresh (Work ready, then every 60 s) and at once when the Settings row toggles.
- **When it is skipped:** a report goes only once per account, Mac and value. A failure stays owed, and the next refresh sends it.
  Sign-out forgets what was sent.
- **Precondition:** it goes only while Work runs on this Mac, the only time the Mac can serve a plan.

## Decisions taken while building

- **No hello change.** The desktop does not send a device hello with `power`. The contract's write path is `work_power_report`,
  and the hub does not forward `power` yet (platform follow-up).
- **The Mac row is shown only on the selected plan's rail.** The platform stores one selection per assistant (`plan`, `model`,
  `deviceServiceId`). A Mac cannot be saved for a plan that has no model picked.
- **The receipt lives on the room view, not in a new read.** It reaches every surface through the snapshot the window already
  gets. The store keeps the newest receipt across an agent's rooms.
- **The tooltips follow the DESIGN's short form for every Mac case**, including a Mac home, for example "MacBook Pro · asleep",
  replacing "Works on MacBook Pro, which is off". The plain cloud keeps "Working in the cloud".
- **Copy file naming.** The row's copy lives inside `model-picker-runs-on.tsx`, not in a new `*-copy.ts`, so the phone's
  copy-export inventory gains no entry in this slice. `agent-place-copy.ts` is already in that inventory; regenerate the phone
  export from atum-app when the iPhone slice picks up the new tooltips.

## Verification

- Focused vitest: `agent-place`, `agent-place-icon`, `agent-title-place`, `agent-served-store`, `agent-plans-store`,
  `room-preview`, `model-picker` (with the new "Runs on" block), `model-picker-popover`/`-shelf`/`-effort-column`/`-style`,
  `roster-conversations`, `app`, `relay`, `platform` (new), `surface`, `local-plans`, `main-work`, `main-first-launch-roster`.
- `npm run typecheck`: all three projects.
- `eslint` on changed files: no new errors. One preexisting error remains, the `import()` type in `shared/matrix.ts`, which is
  unrelated.
- Not done: a visual check against the mockup in light and dark. It needs a running window; it is left for the coordinator's test
  build.

## Rollout dependency

The Shell must be deployed after migration `0592` (platform runbook `docs/operations/work-mac-choice.md`). A desktop with this
slice against an older Shell behaves as before:

- the header is ignored;
- the selection carries no `deviceServiceId`;
- the eligibility read has no `machines`, so the Macs keep the account order;
- `work_power_report` returns 400 and stays owed;
- the "Runs on" row still shows and its write is refused with "Couldn't change the Mac. Try again.".

Release this slice only after the Shell carrying PR #992 is live.
