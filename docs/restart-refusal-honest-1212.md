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

What still refuses a restart, each named in the window and the log (updated by §4c-§4e, 2026-12-12):

- `update_restart_owner_changed`
- `update_restart_unavailable`
- Work's `work_*` codes, except `work_update_terminal_active`, which is now a warning
- `update_restart_account_busy`, a sign-in still running at the attempt's 5 s deadline, with Try again (§4d)
- `update_restart_security_failed` and `update_restart_security_timeout`, a security write that failed or outlasted the
  60 s ceiling, with Try again (§4d)

The terminal, download, agent-browser, unsaved-document and Work-terminal gates are now **warnings** with Restart anyway
(§4c). They are reported together as `update_restart_open_work`. The codes `update_restart_terminal_open`,
`update_restart_browser_busy`, `update_restart_browser_download` and `update_restart_document_unsaved` are deleted.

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

## 5. Copy, locked by the copy owner (Neon, 2026-12-12)

Every EN and VI string below is locked by the copy owner (Neon, 2026-12-12). The kept refusal keys carry the wording
#349/#353 locked in `apps/desktop/src/matrix/updates/copy.ts` and `apps/desktop/electron/matrix/app-menu-copy.ts`
(Desktop 0.20.76); the warning strings live in `apps/desktop/shared/restart-warnings-copy.ts`. ja, zh and zh-hant are
working drafts in the same files, except that `item.browser` and `cause.browser` now name Atum's built-in browser (the
check inspects that browser, not an assistant's) in every locale.

| Key | EN | VI |
|---|---|---|
| `accountBusy` (shared) / `restartRefusal.account` | Atum is finishing a sign-in or account change. Try again in a moment. | Atum đang hoàn tất đăng nhập hoặc thay đổi tài khoản. Hãy thử lại sau giây lát. |
| `restartRefusal.owner` | The active account changed. Check for updates, then restart. | Tài khoản đang dùng đã thay đổi. Hãy kiểm tra bản cập nhật rồi khởi động lại. |
| `restartRefusal.workBusy` | Work is still starting. Try again in a moment. | Work vẫn đang khởi động. Hãy thử lại sau giây lát. |
| `restartRefusal.workPair` | This update isn’t compatible with your current version of Work. Check for updates to look for a newer version. | Bản cập nhật này không tương thích với phiên bản Work hiện tại. Hãy kiểm tra bản cập nhật để tìm phiên bản mới hơn. |
| `restartRefusal.unavailable` | Restart to update isn’t available on this Mac right now. Download Atum to update. | Hiện chưa thể khởi động lại để cập nhật trên máy Mac này. Hãy tải Atum để cập nhật. |
| app menu `refused` | Atum couldn’t restart. Open Update in the sidebar for details. | Atum không thể khởi động lại. Mở Cập nhật ở thanh bên để xem chi tiết. |
| `restartInterrupts` and app menu `interrupts` (T3's string) | Any running tasks will be interrupted. Make sure you’re ready before continuing. | Mọi tác vụ đang chạy sẽ bị gián đoạn. Hãy chắc chắn bạn đã sẵn sàng trước khi tiếp tục. |

Removed strings:

- "Finish current work to restart." in every locale
- "Update everything" and "Restarting in Ns" in every locale
- the app menu's "Atum can restart once the current work finishes…"
- the app menu's `busy` line. The menu always offers Restart now, and a refusal gets `refused`.

The refusal buttons reuse the existing `check` ("Check for updates") and `downloadAtum` ("Download Atum") strings.

### Warning strings (warnings, not refusals, 2026-12-12)

In `apps/desktop/shared/restart-warnings-copy.ts`, shared by the window and the app menu. EN and VI are locked by the
copy owner (Neon, 2026-12-12); ja, zh and zh-hant are drafts in the same file.

| Key | EN | VI |
|---|---|---|
| `restartAnyway` | Restart anyway | Vẫn khởi động lại |
| `finishingSignIn` | Finishing sign-in… | Đang hoàn tất đăng nhập… |
| `finishingSecurity` (R1) | Finishing security setup… | Đang hoàn tất thiết lập bảo mật… |
| `restartWhenDone` (R1) | Atum will restart when it’s done. | Atum sẽ tự khởi động lại khi xong. |
| `securityFailed` (R1) | Security setup didn’t finish, so Atum didn’t restart. Try again, or restart later. | Thiết lập bảo mật chưa hoàn tất nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau. |
| `securityTimeout` (R1) | Security setup is taking longer than expected, so Atum didn’t restart. Try again, or restart later. | Thiết lập bảo mật đang kéo dài hơn dự kiến nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau. |
| `restartExpired` (R2) | Getting the update ready took longer than expected, so Atum didn’t restart. Try again, or restart later. | Chuẩn bị bản cập nhật kéo dài hơn dự kiến nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau. |
| `tryAgain` (R1, app menu) | Try again | Thử lại |
| `item.terminal` | 1 terminal open / {n} terminals open | {n} cửa sổ dòng lệnh đang mở |
| `item.download` | 1 download in progress / {n} downloads in progress | {n} tệp đang tải xuống |
| `item.browser` | a page loading or unsaved input in Atum’s browser | trình duyệt trong Atum đang tải trang hoặc có nội dung chưa lưu |
| `item.document` | 1 document with unsaved changes / {n} documents with unsaved changes | {n} tài liệu có thay đổi chưa lưu |
| `item.work_terminal` | 1 terminal running in Work / {n} terminals running in Work | {n} cửa sổ dòng lệnh đang chạy trong Work |
| `openWork` | {Items}. If you restart now, unfinished work there will be lost. | {Items}. Nếu khởi động lại bây giờ, phần việc đang dở hoặc chưa lưu ở đó sẽ bị mất. |
| `installFailedBecause` | The update couldn’t install because {cause}. | Không cài được bản cập nhật vì {cause}. |
| `cause.turn` | an assistant’s reply didn’t stop in time | một câu trả lời của trợ lý không dừng kịp |
| `cause.work` | Work didn’t shut down cleanly | Work chưa tắt hoàn toàn |
| `cause.drive` | Drive didn’t shut down cleanly | Drive chưa tắt hoàn toàn |
| `cause.browser` | Atum’s browser didn’t close cleanly | trình duyệt trong Atum chưa đóng hoàn toàn |
| `cause.security` (R2) | security setup hadn’t finished | thiết lập bảo mật chưa hoàn tất |
| `cause.owner` | the active account changed | tài khoản đang dùng đã thay đổi |
| `cause.service` | Atum didn’t shut down cleanly | Atum chưa tắt hoàn toàn |

Items are joined with ", " (EN, VI), "、" (ja) or "，" (zh, zh-hant), and the first letter is capitalised in EN and VI.
Example: "1 terminal open, 1 download in progress. If you restart now, unfinished work there will be lost." Retry reuses
the existing `retry` ("Try again") and the rail's rolled-back state; Later reuses `later`.

Removed: the five per-item refusal lines (`restartRefusal.terminal`, `.browser`, `.download`, `.document`,
`.workTerminal`) in every locale, and the unused `restartBusy`.

## 6. Verification

The check table is in the handoff message on the lane's final commit. The focused suites are below. The
warnings lane adds `electron/matrix/main-restart-warnings.test.ts`, which guards the main.ts wiring as text.

- `src/matrix/updates` (pill and settings)
- `electron/matrix/runtime-drain.test.ts`, `electron/matrix/quit.test.ts` and `electron/matrix/main-*`
- `src/matrix/desktop-settings.test.tsx`
- `electron/atum-staged-swap/restart-refusal.test.ts`
- `electron/matrix/desktop-services.test.ts`
- `electron/matrix/app-menu.test.ts`
- `electron/t3-updates`

## 4c. Warnings, not refusals (owner ruling via Platform MASTER, 2026-12-12)

The owner's model is "T3 never blocks Restart". T3's own pattern is a confirm that proceeds (`desktopUpdate.logic.ts`
`window.confirm`, checked in `atum-work` 2026-12-12). It has no refusal or override path, and neither does Work's vendored
updater. Restart anyway is that confirm, with what is open named.

- **Open work is a warning.** `prepareUpdateRestart` (`restart-refusal.ts`) runs at quit preparation. It checkpoints the
  documents, counts the open terminals and running downloads, asks the agent browser `canRestartForUpdate`, and runs
  Work's `prepareUpdate`. It collects every item and throws them together as `RestartOpenWorkError`
  (`update_restart_open_work`, logged as `cause=update_restart_open_work cause=terminal_1_download_1`). The window, Settings
  and the app menu name all of it ("1 terminal open, 1 download in progress") and offer **Later** or **Restart anyway**.
- **Restart anyway** is `restart(version, { anyway: true })` over IPC, where only a literal `true` counts. It travels with
  its own request (`RestartAttempt`, §4d) through `MatrixDesktopServices` → updater `admit(version, attempt)` →
  `pendingUpdateSwap.attempt`. It never gets past a sign-in or security write (§4d). Under it the document
  checkpoint still saves what it can, and a failure is ignored. Terminals, downloads and the agent browser are not
  checked. Work's `prepareUpdate(resources, allowTerminal = true)` skips only its attached-terminal check.
- **What still refuses:** Work's own refusals (pin pair, `work_update_owner_busy`, owner changed), a changed account,
  and a Mac that can't restart to update. Restart anyway cannot get past them, so they win over warnings and keep their
  way through (Check for updates or Download Atum).
- **Nothing disables Restart.** After any warning or refusal, Restart (or Restart anyway) stays enabled.

## 4d. Sign-in and security writes: wait, never cut off (Sol R1 P1 #1-#4, coordinator ruling 2026-12-12)

The ruling's "a bounded wait, then restart automatically" applies only once the write is safe to interrupt. A security
write never is. A first Mac's recovery key is published in separate steps (cross-signing, secret storage, backup;
`src/matrix/security.ts` `recoverySetUp`), and Atum keeps the key locally only after the server read-back
(`electron/matrix/owner-recovery.ts`). A quit in that gap strands the key: on relaunch the server already has recovery
state, so no replacement is made. So:

- **Restart anyway covers the warning items only** (document, download, terminal, agent browser). It never gets past a
  sign-in or security write, at admission or in the quit recheck (`waitForRestartWrites`, `settleRestart` in
  `restart-refusal.ts`). The quit recheck is what keeps an *update* restart from interrupting a security write.
- **Security write** (`securityPending`, the recovery step `working`, a device-isolation change): Restart waits and says
  "Finishing security setup… Atum will restart when it's done." with **Later**. When the write completes, the restart
  goes ahead with no second click. If the write **fails**, or is still running at the **60 s ceiling**
  (`UPDATE_RESTART_SECURITY_CEILING_MS`), the window names it, offers **Try again** and **Later**, and Atum does **not**
  restart. The write is never killed. A failure is a rejected `serializeSecurity` task or the recovery step going from
  `working` to `failed` while Restart waits (`restartWrites` in `main.ts`).
- **Sign-in or other account write** (sign-in or out, profile selection, account lifecycle, domain): Restart says
  "Finishing sign-in…" and waits until the attempt's deadline (`UPDATE_RESTART_ACCOUNT_WAIT_MS`, 5 s). If the write
  clears in time, Restart goes ahead. Otherwise the window names it with **Try again** and **Later**.
- **One monotonic deadline per attempt.** It starts when Restart is pressed (`performance.now()`). Admission, its
  recheck and the quit recheck all share it. Each sleep is capped by the time left, so the wait ends at 5 s exactly, not
  after another 5 s per wait or a full extra poll. The security ceiling is the one exception, and it is measured from
  the same start.
- **Bound to its account.** Admission records the active account before its first wait and checks it again after every
  wait (`settleRestart`): at admission, after the stage check, and after the quit recheck's wait, which now comes
  before the owner check. A sign-in that lands while Restart waits refuses with "The active account changed", rather
  than the update going ahead with the previous owner's Work selection.
- **Consent per request.** Each Restart builds its own attempt (`RestartAttempt`: `anyway`, `startedAt`, `cancelled`),
  and admission reads that attempt rather than a service-wide flag. A second Restart while one is in flight is turned
  away before it can change anything (`MatrixDesktopServices.restart`). Later calls `cancelRestart` over IPC, so the
  waiting attempt stops (`update_restart_cancelled`), and that is never shown as a refusal.

Tests:

- `restart-refusal.test.ts` › `waitForRestartWrites` covers: completes within the ceiling (restarts by itself), fails
  (named, no restart), passes the ceiling (named at exactly 60 s, no restart), Restart anyway never bypasses, one shared
  deadline, the capped last sleep, and Later.
- `restart-refusal.test.ts` › `settleRestart` covers an account change during the admission wait and during the final
  quit wait.
- `desktop-services.test.ts` covers per-request consent, a concurrent request turned away, and Later.
- `main-restart-warnings.test.ts` guards the main.ts wiring as text.
- `sidebar-pill.test.tsx`, `presentation.test.tsx` and `app-menu.test.ts` cover the words, Try again and Later.

### P2s in the same round

- A running download no longer hides unsaved input in the agent browser. Both are named
  (`canRestartForUpdate({ ignoreDownloads: true })`).
- After a successful document checkpoint, a refused quit (a warning, then Later) gives the editor back
  (`documentCloseReleased` → `releaseMatrixDocumentClose`).
- A quit that hits the 30 s service deadline names the teardown step still running (`updateTeardownPending`), instead
  of `not_drained`.
- After a second failure, Settings keeps the known cause and Try again beside Download Atum.
- With Restart anyway, Work's `prepareUpdate` never runs the `/bin/ps` terminal probe, so a failing probe can't hold it.

## 4e. Unclean shutdown → named cause on the next launch, with Retry

`matrixShutdownClean` is now `matrixShutdownCause` (`runtime-drain.ts`). Each teardown step is named (`lease`, `apps`,
`brain`, `drive`, `device`, `work`, `jobs`, `sdk`, `browser`), and the function returns the first one that failed, or
`turn` for an aborted turn still unsettled after the grace. main.log reads
`[updates] restart phase=shutdown clean=false cause=<step> drain_timed_out=…`. The swap's `run()` throws
`update_shutdown_unclean step=<step>`, and the staged swap records it unchanged through `recordInstallFailure`. The swap
mechanics are untouched. On the next launch `t3-updates/service.ts` `installFailureCause()` reads the step back while
the install breaker holds that version, and status carries it as `installFailureCause`.

- The rail says "The update couldn’t install because Work didn’t shut down cleanly." (`turn`, `work`, `drive` and
  `browser` are named; every other step reads as "a background service"). One click is **Retry**: the breaker's manual
  retry re-verifies the kept update, and once it is downloaded again Restart runs by itself. If something running would
  be interrupted, Retry asks first in the dialog, as T3 does.
- Settings shows the same sentence, and its Try again does the same.
- Any other install failure keeps the generic words.

## 4f. Sol R2: the security latch, the press-time binding, Work's own request (2026-12-12)

Sol R2 held on four P1s. The rules were already decided by Platform MASTER and the coordinator. Each fix below has a
regression test that fails on `ffae94f9` (checked for the desktop-services and service tests by swapping the old files
back in).

- **P1 #1: an update shutdown could still cut off a security write.** The final check ran before the runtime drain.
  During the drain a newly ready agent could start `ensureAgentTrust` and reach first-Mac recovery, and owner-reader
  cross-signing ran outside the security queue entirely.
  - `electron/matrix/security-queue.ts` (`MatrixSecurityQueue`) replaces `serializeSecurity`'s three globals with a thin
    latch and a counter. It is not a new state machine.
  - The latch is set when the update quit begins (`native.install`) and released only when that quit is refused
    (`pendingUpdateSwap.refused`). While it is set, new security work does not start and is not counted, so Restart
    never waits on it. Its promise settles only if the quit is refused; otherwise the next launch redoes it (agent trust
    on readiness, the owner-reader poller, the person's retry).
  - Work queued before the latch whose turn comes after it waits the same way, so nothing deadlocks behind the latch.
    Work already running finishes and is waited on.
  - Owner-reader cross-signing now runs in the queue (`serializeSecurity(() => crossSignCurrentOwnerReader(…))`).
  - `ensureAgentTrust` stops before first-Mac recovery once the latch is set (`SECURITY_DEFERRED`). Nothing has been
    written at that point, and it is deferred, never counted as a failure.
  - A new device-isolation rebuild is refused while the latch is set.
  - After the drain and before the SDK stops, `securityAfterDrain` (`restart-refusal.ts`) rechecks every security write
    within what is left of the 60 s ceiling, counted from the press. Later is not read there, because a drained quit
    cannot be called back. A write still running past the ceiling, or one that failed, skips the install: `run()` throws
    `update_shutdown_unclean step=security`, the old build relaunches, and that launch says "The update couldn’t install
    because security setup hadn’t finished." with Retry.
  - Decision: once the drain has run, the quit cannot be undone (listeners are stopped), so "don't install" means the
    old build relaunches with the named cause. With the latch, reaching this path needs a write that started before the
    quit and was still running at the final check, which the final check already refuses. It is the backstop.
- **P1 #2: a failed device-isolation write could still restart automatically.** The rebuild's catch now calls
  `securityQueue.failed()`, so a Restart waiting on it gets `update_restart_security_failed` (Try again, Later).
- **P1 #3: the owner binding and the deadline started at different points.** `MatrixDesktopServices.restart` now takes
  the binding at the press (`restartBinding()` in main.ts: the active account and the security failures so far) and
  carries it on the request (`RestartAttempt.binding`). Admission (`admitRestart`) checks, in order:
  - Later;
  - the one-minute ceiling from the press (`update_restart_expired`, new copy below) when the updater's feed refresh,
    its wait on another update action (up to 90 s) or a newer download took longer;
  - the owner, before any wait, so an A → B switch during the updater's wait says "The active account changed." and
    never "finishing a sign-in";
  - then the writes, within the bounds counted from the press, and the owner again.
  The vendored files are unchanged, and `sync.py` still passes.
- **P1 #4: Work could bypass duplicate rejection and inherit desktop consent.** Work's handoff now commits through
  `MatrixDesktopServices`' one request slot, not the raw updater. Its request is `origin: 'work'` with `anyway` always
  false. A Work commit while a desktop Restart is in flight is turned away (Work reports "The Mac could not restart for
  the update."), and so is a desktop Restart while Work's commit is in flight. The desktop Later (`cancelRestart`) only
  touches a desktop request. Admission reads the request in flight. An install no request owns gets no consent and is
  bound at admission.
- **P2: Later during the final write check showed the updater's generic install error.** `t3-updates/service.ts` now
  notes when `native.install` was rejected with `update_restart_cancelled`, and publishes that install failure (and the
  admission-time cancel) as a plain "downloaded" state with no error. Settings, the rail and the app menu all read it
  that way.

New strings (`shared/restart-warnings-copy.ts`): `restartExpired` and `cause.security`. Their EN and VI wording is locked by the copy owner (Neon, 2026-12-12) and listed in §5.

Tests:

- `electron/matrix/security-queue.test.ts`: the latch, counting, no deadlock, the first-Mac safe point, failures, and
  owner-reader cross-signing holding Restart. It also covers `securityAfterDrain`.
- `restart-refusal.test.ts` › `admitRestart`: A → B during the updater wait, bounds from the press, the expiry, and
  Later. `settleRestart` now checks the owner before the wait.
- `desktop-services.test.ts`: the press-time binding, and Work vs desktop duplicate rejection and consent, both ways.
- `t3-updates/service.test.ts`: Later at admission and at the final check leaves no install error.
- `main-restart-warnings.test.ts`: latch placement, the post-drain recheck before `closing`, the isolation failure
  count, and the press-time binding wiring.
- `sidebar-pill.test.tsx`, `presentation.test.tsx` and `app-menu.test.ts`: the new words.

## 4g. Sol R3: device approval in the queue, the deadline at every check, the owner after the drain (2026-12-12)

Sol R3 (final) held on three P1s. The rules were already decided; each fix is narrow, and each has a regression test
that fails on `48c65c3d` (checked by swapping the old source files back in under the new tests: 13 tests fail).

- **P1 #1: device approval's cross-signing write bypassed the latch and the counter.** When a comparison completes,
  `MatrixDeviceApproval.answer` sends `approveOwnDevice` (`device-approval.ts`), which runs `crossSignDevice` in the SDK
  (`src/matrix/security.ts`). It went straight to the SDK queue, so Restart's checks passed while it ran.
  - `securityCommand` (`security-queue.ts`) sends a command through the security queue when it is a security write. The
    set holds only `approveOwnDevice`. main.ts's device-approval port sends every command through it.
  - The write is now counted (Restart waits on it, "Finishing security setup…"), deferred while the update quit's latch
    is set, and a failure counts as a failed security write.
  - The comparison (`verificationStart`, the person's taps on the other device) and the key exchange after it
    (`ownerRecoveryToDeviceRead` and the reply) stay outside the queue: interruptible, never counted.
  - Decision: a deferred `approveOwnDevice` leaves the approval's answer waiting. When the quit goes ahead, the
    comparison is simply redone after the restart, like any comparison a quit interrupts. When the quit is refused, the
    write runs.
- **P1 #2: the press-time deadline covered only admission.**
  - `settleRestart` (`restart-refusal.ts`) ends with the ceiling: after the owner, the wait and the owner again, an
    attempt past one minute from the press is refused as `update_restart_expired`. That covers the stage recheck in
    `admit` and the final check before the quit (`prepare`), so admission at 59 s followed by a recheck at 61 s now
    refuses. A more specific cause still wins: a changed account, a failed security write, or one still running
    (`securityTimeout`).
  - The vendored updater can return a generic refusal without ever calling admission: after waiting up to 90 s on
    another update action (`DesktopUpdates.ts` `admitAfterActiveAction`), or after a feed refresh and a newer download.
    `MatrixDesktopServices.request` now notes which requests reached admission. When the updater refuses one that never
    did and the attempt is past the ceiling, it names it `update_restart_expired`, in status and in main.log
    (`phase=admit cause=update_restart_expired`). A quicker generic refusal (no download, another install running) keeps
    the updater's own state, and Later is never a refusal. The vendored files are unchanged, and `sync.py` still passes.
  - Decision: the check after the drain does not apply the ceiling alone. The drain's own time is bounded (15 s, plus
    the aborted-turn grace), and skipping the install at that point only relaunches the old build. A security write
    still running there is bounded by the ceiling, as before.
- **P1 #3: the account binding went unchecked after the runtime drain.** A session revocation during the drain
  (`account.ts`) can invalidate the account the attempt was bound to. `securityAfterDrain` now checks the owner
  before its security wait and again after it, and returns `owner` on a mismatch. main.ts records it as
  `updateSecurityCause`, `run()` throws `update_shutdown_unclean step=owner`, the update is not installed, and the old
  build relaunches. That launch says "The update couldn’t install because the active account changed." with **Retry**.

New strings (`shared/restart-warnings-copy.ts`; EN and VI for the copy owner to lock, ja/zh/zh-hant drafts):

| Key | EN | VI |
|---|---|---|
| `cause.owner` | the active account changed | tài khoản đang dùng đã thay đổi |

Tests:

- `security-queue.test.ts` › `securityCommand`: the write is counted and holds Restart; it does not start while the latch
  is set, and it runs once the quit is refused; a failure is counted; the comparison and key exchange stay outside.
- `security-queue.test.ts` › `securityAfterDrain`: an account revoked during the drain, or one that changes while the
  check waits on a security write, gives `owner`.
- `restart-refusal.test.ts` › the press-time ceiling at every later check: admission at 59 s, then a stage recheck at
  61 s; the final check past the ceiling; specific causes still win.
- `desktop-services.test.ts` › the updater's own generic refusal: expiry past the ceiling (status and log), a quick
  refusal and Later left alone, and admission's own cause never replaced.
- `main-restart-warnings.test.ts`: the device-approval port sends through `securityCommand`; the post-drain cause type.
- `sidebar-pill.test.tsx`: "the active account changed" with Retry.

## 4h. Sol P1 verification: device approval stays counted until the SDK settles it (2026-12-12)

Sol's P1-only verification of `fc5843fd` held on one P1: **device approval could still be interrupted.**

- **Cause.** `approveOwnDevice` ran in the security queue, but the queue let go of it when main's 30 s IPC wait timed
  out (`device-approval.ts` `answer`, `src/matrix/sdk-host-queue.ts` `request`, main.ts's device-approval port). That
  timer drops the reply. It does not cancel the SDK command: the signature upload allows 60 s per HTTP attempt and can
  retry ([matrix-js-sdk v42.4.0 `OutgoingRequestProcessor.ts:171-213`](https://github.com/matrix-org/matrix-js-sdk/blob/v42.4.0/src/rust-crypto/OutgoingRequestProcessor.ts#L171-L213)).
  The first Restart named a security failure. An immediate Try again took that failure count as its baseline and
  could pass every quit check while the upload was still running.
- **Fix: a thin settle on the existing queue, no new state machine.**
  - `MatrixSdkHost.command` (`src/matrix/sdk-host-queue.ts`) takes an optional `settled(ok)`, called exactly once with
    how the command really ended in the SDK. A reply that arrives after main's wait timed out still settles it. The
    host keeps such a command, only when `settled` was given, in a `lingering` map until its reply arrives. `true`
    means the SDK succeeded. `false` means it failed, was never sent, or the queue closed before a reply. The queue
    closes when the SDK window is destroyed, its renderer process dies, or it expires, so the outcome becomes unknown
    and counts as a failure.
  - `securityCommand` (`electron/matrix/security-queue.ts`) passes `settled` for a security write, and the queue's
    work for it ends only when `settled` is called. The caller (device approval) still gets the reply, cut short by its
    own 30 s wait, as before. A command outside the security writes is sent without `settled`, unchanged.
  - The restart checks base the wait on the unsettled count (`securityQueue.pending` > 0 → `securityBusy`), not on a
    failure-count delta. A Try again after a timed-out approval keeps waiting while the upload runs. It goes ahead by
    itself once the SDK settles the write successfully. Past the press-time ceiling (60 s) it refuses as
    `securityTimeout` with Try again and Later, and nothing is installed. A late `false` (the SDK failed, or went away)
    is a failed security write: Restart names it with Try again and Later, and never installs over it.
  - Restart never kills the write. While it is unsettled, the next security write waits behind it in the queue, as the
    queue already serializes them. That is the right order for two cross-signing writes.
- **Decision.** The hold has no separate cap of its own: a command the SDK never answers stays counted until its window
  goes away. That is bounded per attempt by the restart's 60 s ceiling, which refuses and never installs. Uncapped, it
  can only ever refuse a restart, never cut off a write.

Tests (the first fails on `fc5843fd` at the Try again, Sol's reproduction; checked by swapping the two old source files
back in under the new tests):

- `security-queue.test.ts` › "a write stays counted until the SDK settles it" uses the real `MatrixSdkHost`, the real
  queue and `waitForRestartWrites`, with fake timers.
  - The SDK reply comes at 150 s. Restart at 0 s refuses, and the caller hears `matrix_operation_timeout` at 30 s.
    Try again at 60 s still refuses. Try again at 120 s goes ahead at 150 s, when the write settles, with no failure
    counted.
  - A late failure reply is named `securityFailed`.
  - An SDK window that closes before replying counts as a failure (`securityFailed`; fails on `fc5843fd` too).
  - A reply within the wait settles at once.
- `sdk-host-queue.test.ts`: `settled` hears a late success once, a timely failure, a close while unanswered, and a send
  after the close.
- `main-restart-warnings.test.ts`: the device-approval port passes `settled` to the SDK host.

## 7. Follow-ups (not in this lane)

- **Make first-Mac recovery-key setup durably resumable** across Restart and Cmd-Q (pre-existing risk, Sol R1 P1 #1).
  Save the generated key durably before the first remote write, and on relaunch resume or verify against it, instead of
  keeping it only after the server read-back (`owner-recovery.ts`). This lane only stops an *update* restart from
  cutting the write off. Cmd-Q and a crash can still strand it.
- App menu › Check for Updates › Restart during a security write waits up to 60 s with no in-dialog Later. The menu box
  has already closed, and the sidebar and Settings do not know about the menu's request. The outcome is still named
  (Try again / Later) if it does not restart.

- Durable send queue for non-turn sends (§2), instead of any restart gate.
- Fable's keep, delete or replace decision on the remaining terminal, browser and Work-terminal gates (§4).
- The Work pin pair still has no in-app way through except a fixed build. A "restart without the Work half" path was
  deliberately **not** built (coordinator ruling, 2026-12-12).

## R2 follow-up (coordinator, after Sol R2)

Official app-bot sends (`sendAppBotMessage`) bypassed `observeMessage`, so they never raised `interruptible` and a restart could drop one without the T3 warning. They are now counted like every other send. They still never refuse a restart, because `appOperation` keeps them out of the account-write gate. Test: `electron/matrix/main-send-interruptible.test.ts`, which fails on `9b2f3d0e` and passes with the fix.

## Rebase onto 0.20.76 and copy lock (2026-12-12)

- Rebased onto `main` `8547425d` (#353, the Desktop 0.20.76 cut). The conflicts were in `updates/copy.ts` and
  `sidebar-pill.test.tsx`. #352's design held: the per-item refusal keys stay deleted, and every kept key carries
  #349/#353's locked wording (`workPair`, app menu `refused`; see §5).
- Applied the copy owner's locked EN/VI strings (Neon, 2026-12-12) to `shared/restart-warnings-copy.ts`, which
  `restartRefusal.account` in `copy.ts` reads. ja, zh and zh-hant got the same accuracy fix: `item.browser` and
  `cause.browser` name Atum's built-in browser, not an assistant's. The rest of those locales remain drafts. The tests
  that asserted the old wording were updated.
