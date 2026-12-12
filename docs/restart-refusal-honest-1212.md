# Restart to update: no stale gate, one button, the real cause (2026-12-12)

Owner P0, 2026-12-12: "can't even restart to update to .74???" On the Mac mini (0.20.73) the dialog said
"Finish current work to restart." Restart did nothing useful. main.log showed only the vendored updater's generic
`failed to quit and install … cause=Error: Restart postponed because the workspace could not be saved.`

The root cause was Work's pin pair: staged and installed Work 0.1.40 had different SHA-256 values, so `prepareUpdate`
refused. #344 and Work 0.1.41 in 0.20.75 fix that. This change removes the behaviour that hid it and trapped the
person. Scope follows the coordinator's ruling: deletion and minimal changes only. There is no new override flow and no
"restart without Work" path. Fable is writing the full keep, delete or replace-with-T3 analysis in
`docs/updater-custom-vs-t3-1212.md`.

## 1. What blocked Restart before this change (origin/main `d25e123c`)

| Gate | Where | What it counted | Could it hold forever? |
|---|---|---|---|
| `status.busy` turned Restart, "Update everything" and the rail button off | `apps/desktop/electron/matrix/main.ts` (MatrixDesktopServices `busy:`), `desktop-services.ts` `busy()` | `isolationBusy()` plus every agent's `invocation` plus `pendingMessages` | **Yes.** `isolationBusy()` includes `localTurns.executionPending`, which is true for any local turn in `waiting`. A turn waits while another Mac holds the answering lease, so a run on another Mac held this Mac's restart. It also counted a verification waiting on another device, and any invocation whose promise never settled. |
| `admit` | `main.ts` admit, plus a second copy in `desktop-services.ts` | the same `isolationBusy()`, plus browser downloads | Yes, for the same reasons. It returned "Wait for local work to finish". |
| quit `prepare` | `main.ts` `pendingUpdateSwap.prepare` | open terminal, agent browser (`canRestartForUpdate`), Work `prepareUpdate` | Work's pin pair: yes, until a fixed build ships. Nothing said so. |
| recheck after prepare | `main.ts` quit handler `prepare` | `isolationBusy()` again | Same as admit. |

Every refusal reached the window as `restart() === false`, and the window always printed `restartBusy`: "Finish current
work to restart."

## 2. Do local agent turns and pending sends resume after a restart?

This is the question behind the owner's "T3 threads resume, so why block?". Each finding cites the file and line.

- **A running local Hermes turn.** At quit, `drainMatrixRuntimes(allAgents(), { holdOperations: true, … timeoutMs: 15 s })`
  (`main.ts:28391`, `runtime-drain.ts:17`) stops new work and lets each admitted turn finish for up to 15 s. After that
  it aborts the turn (`runtime-drain.ts:77`). On the next start, `MatrixLocalTurns.recover()` (`local-turn.ts:655`)
  handles what is left:
  - a turn that **never reached Hermes** goes back to `waiting` and runs again (`local-turn.ts:694`);
  - a turn **already submitted** to Hermes becomes `interrupted`, posts a one-time "couldn't confirm" notice, and is
    **not re-run** (`local-turn.ts:690-691`). The exactly-once rule (`local-turn.ts:42-50`) exists because Hermes may
    already have taken side effects. Try again carries a resume prompt (`local-turn.ts:360-367`).
- **A waiting local turn** (queued, or waiting on the lease another Mac holds) is a durable record, and `recover()`
  keeps it waiting. Blocking a restart on it gained nothing and could block forever.
- **Matching upstream T3 Code.** T3's own restart confirmation says "Any running tasks will be interrupted" and
  proceeds (`pingdotgg/t3code` at the vendored upstream pin `14ae67a9`, `apps/web/src/components/desktopUpdate.logic.ts:206`).
  The thread resumes through `resumeThread` (`apps/server/src/orchestration-v2/ProviderSessionManager.ts:2644`); the
  in-flight turn does not continue. Atum's local turns already behave the same way: the conversation resumes, a turn
  that never ran runs, and a turn that ran is reported once rather than run twice. **No resume fix was needed for
  Hermes turns.**
- **A question typed to an assistant** is a local turn. The record is written before anything is sent, and the question
  is posted idempotently by the engine, which is "the only retry owner" (`local-turn.ts:42-50`). The send is bounded to
  30 s (`main.ts:17719`). If a restart interrupts it, `recover()` sends it again.
- **Other sends** go through `observeMessage` (`main.ts`), which is what `pendingMessages` counted. These include plain
  room messages, app messages and Drive task files, and they are **not durable in Atum main**. A restart that lands
  inside one of these sends (usually under a second) can lose it, which is exactly what Cmd-Q risks today without any
  gate. This is recorded as a known gap. The fix is a durable SDK send queue, which Fable should evaluate, not a gate on
  restart.

## 3. Is the updater grafted whole from T3?

The **core is vendored whole**: `vendor/t3-updates/apps/desktop/src/updates/DesktopUpdates.ts` (state machine, check,
download, install, recovery) and `ElectronUpdater.ts`, pinned in `vendor/t3-updates/manifest.json`. Upstream
`installDownloadedUpdate` at `14ae67a9`, `apps/desktop/src/updates/DesktopUpdates.ts:900`, has **no busy admission**.
It stops the backends with a timeout and calls `quitAndInstall`.

Atum adds these pieces:

1. **`DesktopBackendPool.admit`** (vendored `DesktopUpdates.ts:931`). This hook does not exist upstream. Atum used it to
   carry the `isolationBusy` gate. **After this change it refuses only for an account write in flight or a browser
   download, each with its own code.**
2. **The native install port** (`electron/t3-updates/mac.ts:239`). `quitAndInstall` runs Atum's signed staged swap
   (`atum-staged-swap/stage.ts`) instead of electron-updater's Squirrel install. That is the thin adapter for the
   Desktop bundle and the Work runtime inside it, swapped as one pair with rollback.
3. **The Matrix quit drain** (`main.ts` quit handler). It drains Hermes turns, releases leases so another Mac takes
   over at once, and closes the SDK, Drive and the device service. This is Atum's own process teardown. T3 has nothing
   equivalent, because its backends stop through `pool.list`.
4. **Work's `prepareUpdate`** (`main-work.ts:1812`). It checks the pin pair (`workPinSwapRefusal`, `update.ts:152`), the
   target digest, a terminal attached to Work, and the owner. The pin check is the guard the 0.20.73 → 0.20.74 swap
   tripped. It remains, and its refusal is now named.

## 4. What changed

| | Before | After |
|---|---|---|
| `status.busy` | `isolationBusy() ‖ any invocation ‖ pendingMessages` | only an **account write** in flight (sign-in or out, profile selection, account lifecycle, recovery key, device isolation, domain), via `updateRestartRefusal()` → `updateRestartGate()` (`restart-refusal.ts`) |
| Runs, waiting turns, remote runs, stale invocations, verifications, message sends | held the restart | **never** hold it (tested in `restart-refusal.test.ts` and `desktop-services.test.ts`) |
| Dialog buttons | Later / Update everything (5 s countdown) / Restart, all disabled while busy | **Later / Restart.** Restart is never disabled by local state; a refusal says why. |
| AI plan updates | a note plus an "Open AI plans" button | one line, "Your AI plans will also update.", and they ride along with the one Restart |
| Refusal in the window | always "Finish current work to restart." | the coded cause in words (copy table below), with a way through when waiting won't help: **Check for updates** for a Work pin pair or a changed account, **Download Atum** when this Mac can't restart to update |
| main.log | `phase=… cause=<code>`, or nothing for admission | `[updates] restart refused phase=<admit\|document\|local_work\|work\|recheck> cause=<code>[ cause=<Work detail>] class=<ErrorClass>`, for **every** refusal, admission included. The vendored error now carries the code (`cause=Error: work_update_pin_incompatible`). |
| App menu › Check for Updates › Restart | silent no-op when refused | says "Atum couldn’t restart yet. Open Update in the sidebar to see why." |
| App menu and Settings while `busy` | menu showed only OK; Settings disabled Restart | both always offer Restart; a refusal names its cause, as in the rail |
| App sends, app conversations, app bot invites | held the global `operation` flag, which read as an account write | marked `appOperation`; they no longer refuse a restart |
| Something running when Restart is pressed | (held the restart) | **T3 Code's warning** in the rail dialog, a Settings confirmation and the menu box (§4a) |
| A turn crossing the 15 s drain deadline | marked the shutdown unsafe: no swap, an install failure recorded, the old build relaunched | judged after the abort and teardown (`matrixShutdownClean`, §4b): it updates if the turn settled and every service stopped cleanly |
| `vendor/t3-updates/.../useUpdateEverything.ts` overlay | only provided the countdown constant | **deleted**, with its manifest entry; `sync.py` still verifies 23 files |

What still refuses a restart, each named in the window and the log:

- `update_restart_account_busy`
- `update_restart_browser_download`
- `update_restart_terminal_open`
- `update_restart_browser_busy`
- `update_restart_document_unsaved`
- `update_restart_owner_changed`
- `update_restart_unavailable`
- Work's `work_*` codes

The terminal, agent-browser and Work-terminal gates are candidates for Fable's analysis: T3 interrupts terminals on
restart. They protect live processes and unsaved input, so this lane keeps them and only names them.

## 4a. T3 Code's restart warning (Sol R1 P1, 2026-12-12)

Upstream T3 asks before every update restart: "Install update {version} and restart T3 Code? Any running tasks will be
interrupted. Make sure you're ready before continuing." (`apps/web/src/components/desktopUpdate.logic.ts:206` in
`atum-work`, and the same wording on `pingdotgg/t3code` main, checked 2026-12-12). Atum grafts the second sentence and
shows it **only while something a restart interrupts is running**, as the owner asked:

- a room turn running in this process (`agent.invocation.roomId`, which is exactly what the quit drain waits for and aborts);
- a Drive task between its first check and its last file grant (`driveTasksInFlight`, around `sendDriveTask`);
- a send in flight through `observeMessage` (the `pendingMessages` count in `desktop-services.ts`, now a warning only).

Main publishes it as `status.interruptible` (never a refusal). Every entry point uses it:

- the rail's Restart dialog adds the line above Later / Restart;
- Settings › Updates › Restart to update asks first in a small confirmation (Later / Restart) when it is set, and restarts
  at once when it is not;
- App menu › Check for Updates adds the line to the "ready" message box, which already offers Restart / Later.

Decision: the EN string uses Atum's typographic apostrophe ("you’re"); otherwise it is T3's text verbatim.

## 4b. A turn that crosses the drain deadline (Sol R1 P1, 2026-12-12)

Before, `updateShutdownSafe = !drained.timedOut && …` made any turn still running at 15 s cancel the update, even if the
abort ended it a moment later and every service stopped cleanly. The swap was skipped, `recordInstallFailure` ran and
the old build relaunched, and the recorded failure could pause auto-download of the same version.

Now `matrixShutdownClean` (`runtime-drain.ts`) judges after teardown. A failed teardown step is unclean. A drain that did
not time out is clean. A drain that timed out is clean once the aborted turns settle, waiting at most
`MATRIX_ABORTED_TURN_GRACE_MS` (5 s) after teardown. A turn that never settles is still unclean, so the update does not
replace the app under it. The aborted turn recovers on the next start as in §2. Tests:

- `runtime-drain.test.ts` › update shutdown safety;
- `restart-refusal.test.ts` › a realistic stale invocation slot (with `roomId`) driven through the drain.

## 5. Copy for the copy owner to lock

EN and VI are authored to match `apps/desktop/src/matrix/updates/copy.ts`. ja, zh and zh-hant are working drafts in
`copy.ts` and `app-menu-copy.ts`, for the copy owner to confirm.

| Key | EN | VI |
|---|---|---|
| `restartBusy` / `restartRefusal.account` | Atum is finishing a sign-in or security step. Try again in a moment. | Atum đang hoàn tất một bước đăng nhập hoặc bảo mật. Hãy thử lại sau giây lát. |
| `restartRefusal.terminal` | A terminal is still open. Close it, then restart. | Một cửa sổ dòng lệnh vẫn đang mở. Hãy đóng nó rồi khởi động lại. |
| `restartRefusal.browser` | The agent browser has a page loading or unsaved input. Finish there, then restart. | Trình duyệt của trợ lý đang tải trang hoặc có nội dung chưa lưu. Hãy hoàn tất ở đó rồi khởi động lại. |
| `restartRefusal.download` | A download in the agent browser is still running. Restart when it finishes. | Một tệp trong trình duyệt của trợ lý vẫn đang tải xuống. Hãy khởi động lại khi tải xong. |
| `restartRefusal.document` | An open document couldn’t be saved. Save or close it, then restart. | Chưa lưu được một tài liệu đang mở. Hãy lưu hoặc đóng nó rồi khởi động lại. |
| `restartRefusal.owner` | The active account changed. Check for updates, then restart. | Tài khoản đang dùng đã thay đổi. Hãy kiểm tra bản cập nhật rồi khởi động lại. |
| `restartRefusal.workTerminal` | A terminal in Work is still running. Close it, then restart. | Một cửa sổ dòng lệnh trong Work vẫn đang chạy. Hãy đóng nó rồi khởi động lại. |
| `restartRefusal.workBusy` | Work is still starting. Try again in a moment. | Work vẫn đang khởi động. Hãy thử lại sau giây lát. |
| `restartRefusal.workPair` | This update can’t replace the Work version you’re running. Check for updates to get a fixed version. | Bản cập nhật này không thay thế được phiên bản Work bạn đang chạy. Hãy kiểm tra bản cập nhật để nhận phiên bản đã sửa. |
| `restartRefusal.unavailable` | Restart to update isn’t available on this Mac right now. Download Atum to update. | Hiện chưa thể khởi động lại để cập nhật trên máy Mac này. Hãy tải Atum để cập nhật. |
| app menu `busy` | Atum is finishing a sign-in or security step. Try again in a moment. | Atum đang hoàn tất một bước đăng nhập hoặc bảo mật. Hãy thử lại sau giây lát. |
| app menu `refused` (new) | Atum couldn’t restart yet. Open Update in the sidebar to see why. | Atum chưa khởi động lại được. Mở Cập nhật ở thanh bên để xem lý do. |
| `restartInterrupts` and app menu `interrupts` (new, T3's string) | Any running tasks will be interrupted. Make sure you’re ready before continuing. | Mọi tác vụ đang chạy sẽ bị gián đoạn. Hãy chắc chắn bạn đã sẵn sàng trước khi tiếp tục. |

Removed strings:

- "Finish current work to restart." in every locale
- "Update everything" and "Restarting in Ns" in every locale
- the app menu's "Atum can restart once the current work finishes…"
- the app menu's `busy` line. The menu always offers Restart now, and a refusal gets `refused`.

The refusal buttons reuse the existing `check` ("Check for updates") and `downloadAtum` ("Download Atum") strings.

## 6. Verification

The check table is in the handoff message on the lane's final commit. The focused suites are:

- `src/matrix/updates` (pill and settings)
- `electron/matrix/runtime-drain.test.ts`, `electron/matrix/quit.test.ts` and `electron/matrix/main-*`
- `src/matrix/desktop-settings.test.tsx`
- `electron/atum-staged-swap/restart-refusal.test.ts`
- `electron/matrix/desktop-services.test.ts`
- `electron/matrix/app-menu.test.ts`
- `electron/t3-updates`

## 7. Follow-ups (not in this lane)

- Durable send queue for non-turn sends (§2), instead of any restart gate.
- Fable's keep, delete or replace decision on the remaining terminal, browser and Work-terminal gates (§4).
- The Work pin pair still has no in-app way through except a fixed build. A "restart without the Work half" path was
  deliberately **not** built (coordinator ruling, 2026-12-12).

## R2 follow-up (coordinator, after Sol R2)

Official app-bot sends (`sendAppBotMessage`) bypassed `observeMessage`, so they never raised `interruptible` and a restart could drop one without the T3 warning. They are now counted like every other send. They still never refuse a restart, because `appOperation` keeps them out of the account-write gate. Test: `electron/matrix/main-send-interruptible.test.ts`, which fails on `9b2f3d0e` and passes with the fix.
