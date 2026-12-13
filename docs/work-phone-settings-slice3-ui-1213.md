# Work phone access — Settings UI (RD-7 Desktop slice 3, 2026-12-13)

Settings › This Mac › Work gains a **Phone access** pane below the Work switch. It lets the owner pair their phones
with this Mac, choose what each phone may do, and share personal projects with paired phones. Slices 1–2 built the
main-process runtime, grant/classification stores and the `MATRIX_WORK_PHONE_IPC.request` contract; this slice is
renderer-only apart from one `status()` line.

## Files

| File | Role |
| --- | --- |
| `apps/desktop/src/app/work/phone-settings.tsx` | The pane: status, blocked states, phones, projects, async/race guards. |
| `apps/desktop/src/app/work/phone-settings-dialogs.tsx` | Pair, Edit access and personal-project confirmation dialogs (Desktop `Dialog`). |
| `apps/desktop/src/app/work/phone-settings-model.ts` | Pure state: pane state, status pill, project badges, error-code mapping. |
| `apps/desktop/src/app/work/phone-settings-copy.ts` | The locked 143-key, 5-locale copy (`src.app.work.phone-settings-copy.copies.*`). |
| `apps/desktop/src/app/work/__fixtures__/phone-settings-copy-lock-v1.md` | Verbatim lock table rows; the parity test reads it. |
| `apps/desktop/src/app/work/work-settings.tsx` | Mounts `<WorkPhoneSettings>` under the Work switch (`phoneBridge` prop for tests). |
| `apps/desktop/electron/work/phone/runtime.ts` | `status()` reports `managed` only while the feature flag is ON. |

The bridge is the existing `window.atumMatrix.workPhone` (`MatrixWorkPhoneBridge`, `ui-preload.ts`); it was not changed.

## Behaviour

- **Default OFF, fail closed.** Nothing is drawn until `status()` answers, nothing at all while it reports the flag-OFF
  shape (`enabled: false, managed: false`), and nothing if the first read fails. `listPhones()` is never called unless
  the pane can show phones (flag ON, bound, Work not off, not a company Mac).
  `status()` previously reported `managed: true` on a managed Mac even with the flag OFF, which would have drawn the
  managed card in a build without the feature; it now probes the managed policy only when the flag is ON.
- **Blocked states**, each in the lock's words: managed Mac, company Mac (any project on the `company_host` basis),
  Work off, Work getting ready (flag ON, not bound), update required (`device_services_426`), connection unavailable
  (5xx / services unreachable, with Try again), session expired (`device_services_401`, with Try again).
- **Status pill:** Active (host statement live), Paused (phones paired and projects shared but no live statement),
  Off (Work off, or nothing shared), Unavailable (any blocked state).
- **Phones:** paired phones (Access: Read, Reply, Approve; paired date; Edit access; Remove) and phones ready to pair
  (Set up). A header "Pair phone" opens the same dialog with a phone picker.
- **Pairing (§7.2):** the six-digit code in two tabular groups, read digit by digit (`role="img"` with the locked
  accessibility label), the "don't confirm if the codes don't match" warning, Read locked on with a Required badge,
  Reply and Approve as separate choices. `confirmPhone` receives exactly the facts the shown code was computed from
  (`phoneId`, `phoneEpoch`, `identityKey`, `approvalKey`, `enrollmentEpoch`, `pairingCode`, `reply`, `decide`). If the
  phone's keys or the code changed, the directory is re-read, the dialog shows the new code with a "changed elsewhere"
  notice, and the next confirm sends the new facts.
- **Projects — two separate owner acts (§4, §7.4):** Act 1 "Confirm as personal" opens its own dialog (statement
  checkbox required; it says confirming does not share the project) and calls only `attestPersonalProject`. Act 2 is
  the per-project Phone access switch, disabled until the project is confirmed personal, calling only
  `setProjectPhoneSwitch`. A project this pane saw as personal that main now reports unconfirmed is shown as
  "Folder changed" with "Confirm again".
- **Overlay hold:** every dialog is Desktop's `Dialog`/`ConfirmDialog`, which hold the app-view overlay token;
  `overlay-inventory.test.ts` passes without new exemptions.
- **Race and error safety:** status answers carry a monotonic token (a read that started before a newer answer landed
  is dropped; a mutation's answer beats every earlier read); only the latest phone list is drawn; nothing is drawn after
  unmount; dialogs refuse a second submit while one is in flight and drop results after close; each project switch
  allows one request at a time. Error codes are mapped to locked sentences; no code or exception text is ever shown.
- **Restart recovery.** A Work view change retires the old dialogs and project controls until the next status arrives,
  including when Work goes directly from ready to starting. Late failures from the old view cannot issue recovery
  reads or display an error in the new view. A pending project switch stays locked until it settles, but its optimistic
  value only appears in the view that requested it.
- **Saved access.** Pair, edit and remove immediately update the affected directory row from the returned status,
  matching the phone and its epoch. If the subsequent directory read is slow or fails, reopening Edit access cannot
  resubmit a permission the owner just removed.

## Deferred (known, not in this slice)

- **Withdraw personal confirmation:** the lock has words for it (`projectWithdrawPersonalAction`, `withdrawAttest*`) but
  the IPC contract has no withdraw request yet; the button is not drawn.
- **Folder-changed detection across restarts:** main's status does not say why a project is unconfirmed, so the pane
  only recognises a moved folder for projects it saw personal in the same session (and via the
  `work_phone_project_not_personal` error). A `basis`/reason field in `WorkPhoneProjectSummary` would close this.
- **Sign in again:** the session-expired state offers Try again; a direct sign-in action needs a renderer hook to the
  account sign-in flow.
- **Visibility-paused body** (`visibilityPaused*`): main does not yet report that cause separately; only the Paused pill
  is shown.

## Verification

`phone-settings-copy.test.ts` (lock parity, NFC, jargon, voice, placeholders), `phone-settings.test.tsx` (default OFF,
blocked states, pairing payload and code, edit, remove, Act 1 never flips Act 2, Act 2, folder changed, stale-answer
drop, unmount, error mapping), plus the existing Work settings, overlay inventory, settings revamp, `electron/work/phone`
and `main-work` suites.

The review regressions reproduce a stale Reply grant after a rate-limited reload and a pairing dialog surviving a
direct restart. They also check removal with a failed reload, stale pairing and switch failures, and the switch
value and lock during recovery.
