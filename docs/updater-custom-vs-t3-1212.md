# Updater: custom code versus T3 native (12 December 2026)

**Why is it being refused?** The new Desktop ships the same Work version (0.1.40) as the one running, but Apple
signing rewrites Work's server file on every build. A check of ours from 27 November reads "same version, different
file" as an incompatible Work and cancels Restart. Both builds were fine. T3 has no such check, and it guards nothing.

## Owner summary

1. **The refusal was a false alarm from custom code.** T3 has no such check. Recommendation: delete it.
2. **T3 does not block Restart at all.** It warns that running tasks will be interrupted, stops its server, installs,
   and threads continue afterwards. Our busy refusal and our Desktop-plus-Work pairing are both additions.
3. **Work already ships inside the Desktop bundle.** The separate Work version buys nothing at Restart. Since 0.20.65
   it has been bumped with almost every Desktop release, and 0.1.41 is 0.1.40's source renamed to pass the check.
4. **Keep two custom pieces:** the staged install (the stock macOS installer failed on our bundle) and the launcher
   that restores the previous version when a new one cannot open. Delete or shrink the rest: about 700 lines.
5. **Plan:** 0.20.75 unblocks today's case. 0.20.76 removes the pin check and the busy refusal. 0.20.77 removes the
   pairing. Each fix takes effect one release later, because the installed version is the one that refuses.

Method: read at `origin/main` `d25e123c`; T3 Code at `main`
[`a5199e2c`](https://github.com/pingdotgg/t3code/tree/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb) (12 December).
Atum paths are under `apps/desktop/`. T3 links are pinned to that commit, written `T3:` below.

## 1. The refusal, step by step

| Step | Where |
| --- | --- |
| Restart click reaches the quit handler's `prepare`, phase `work` | `electron/matrix/main.ts:18709-18710`, `:28446` |
| `prepareUpdate` compares the running Work pin with the staged one | `electron/matrix/main-work.ts:1819-1824` |
| Same version, different bytes: refused | before #344, `current.sha256 !== target.sha256` (commit `4c2c5704`, #149); now `workPinSwapRefusal`, `electron/work/session/update.ts:152-164` |
| The bytes differ because signing timestamps `t3` on every build | `electron/work/session/update.ts:44-45`, `scripts/stage-work-runtime.mjs:74-78` |
| The quit is cancelled with "workspace could not be saved" | `electron/matrix/main.ts:28423-28426`, `:18739-18742` |
| The rail shows "Finish current work to restart." for any refusal | `src/matrix/updates/sidebar-pill.tsx:85`, `:105`; `src/matrix/updates/copy.ts:76` |

**The check protects nothing:**

- With Work closed it is skipped: `if (!live) { … return null }` (`main-work.ts:1815-1818`).
- On any ordinary start, a same-version Work simply starts: `if (!semver.gt(shipped.version, known.pin)) return`
  (`electron/work/session/session.ts:152`). A DMG install of the same build takes that path.
- A downgrade is already refused at start (`session.ts:149`).
- The staged bundle is already sealed, signature-checked and notarisation-checked as a whole, nested runtime
  included (`electron/atum-staged-swap/stage.ts:813-848`, re-checked at `:965` and `:987`).

**How often it could fire.** Whenever Desktop moves and Work does not, with Work open at Restart. Version pairs on
`main` where that happened since the check landed:

| Desktop | Work |
| --- | --- |
| 0.20.56, .57, .58 | 0.1.26 |
| 0.20.64, .65 | 0.1.32 |
| 0.20.73, .74 (today) | 0.1.40 |

From `package.json` and `runtime-tools.json` history. I did not check which of the earlier pairs shipped as
releases, and I found a field report only for today's.

## 2. What T3 does natively

| | T3 Code | Atum today |
| --- | --- | --- |
| Check, download, state machine, polling | `DesktopUpdates.ts`, `updateMachine.ts` | **Vendored whole** (`vendor/t3-updates/`, manifest pins) |
| Install | Stock Squirrel.Mac: `quitAndInstall` ([T3: DesktopUpdates.ts:1027](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/desktop/src/updates/DesktopUpdates.ts#L1027)) | Custom staged swap, bound at `electron/t3-updates/mac.ts:239` |
| Refuses Restart when | Already quitting, no download, or another update action ([T3: :964-993](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/desktop/src/updates/DesktopUpdates.ts#L964-L993)). **Never because work is running** | Busy gate, pin check, terminal, browser, document, owner change |
| Tells the user | "Any running tasks will be interrupted" ([T3: desktopUpdate.logic.ts:207](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/web/src/components/desktopUpdate.logic.ts#L207-L223)) | One red line for every cause |
| Drain | Stops each backend: SIGTERM, 5 s grace, 7 s cap ([T3: DesktopBackendManager.ts:50-57](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/desktop/src/backend/DesktopBackendManager.ts#L50-L57)) | Own quit teardown; Work gets 0.6 s (`electron/work/sidecar/supervisor.py:160-162`) |
| Thread resume | Server writes a continuation intent per running thread at shutdown, then continues it after start ([T3: ProviderRuntimeRecoveryService.ts:1203](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts#L1203-L1262), [RestartContinuation.ts](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/server/src/orchestration-v2/RestartContinuation.ts#L39-L43)). On by default | **Same code**: it is inside the Work binary |
| Database on a desktop update | Nothing special: the new server migrates forward on start | Snapshot, trial, commit, rollback, paired with the Desktop swap |
| Snapshot / trial / commit | Only in T3's *service launcher*, for a standalone server ([T3: 07_server-updates.md](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/docs/internals/07_server-updates.md)) | Re-implemented in Electron main (`electron/work/session/update.ts`) |
| App rollback | None | Launcher restores the previous bundle |

**Is the updater grafted whole?** The service and UI logic are. The install step, the Work database transaction and
the admission gate are ours. Work is T3's server and web client; Atum Desktop is its own Electron shell, so T3's
shell cannot be taken as is. Thread resume is fully native and was never the reason for a refusal.

### What Atum re-implemented, and why

| Piece | Stated reason | Source |
| --- | --- | --- |
| Staged swap instead of Squirrel | Squirrel fetches the ZIP at Restart, late for our bundle; stock qualification failed on the Mac mini | `docs/plans/2026-11-27-updates-like-t3.md:5`; `eb05313b` (11 Nov); `docs/updater-first-launch-rollback-p0-1210.md:295` |
| Work update driver | T3's launcher has no hook for an auth reset and prints the pairing token to a log | `electron/work/session/update.ts:26-38`; `0bffe82b` (21 Nov) |
| Desktop-plus-Work pairing | One commit decision for the shell target, the Work pin and the snapshot | plan `:98`, `:130`; `4c2c5704` (#149) |
| Pin check at Restart | Came with the pairing; no separate reason recorded | `4c2c5704` (#149) |
| Busy gate | A proposed default: "irreplaceable local activity" delays Restart. Not an incident | plan `:107`, `:171` |
| First-launch wait (90 s) and `gave-up` | Fix for the 0.20.72 rollback of a healthy launch, which the pairing caused | #333, `docs/updater-first-launch-rollback-p0-1210.md` |

## 3. Is the separate Work version necessary?

**No, not at Restart.** Work can ride as one unit with Desktop: one version, one signature, T3's resume doing the rest.

| Concern | Finding |
| --- | --- |
| Bundle size, Squirrel failure | No change. Work is already inside the bundle (`scripts/stage-work-runtime.mjs`); nothing downloads a standalone Work (`docs/desktop-update-graft-2026-11-27.md:55-56`). |
| Work state and migrations | Migrations only go forward. Two things are needed: refuse a downgrade (exists, `session.ts:149`) and snapshot the database before a version-changing start. Neither needs a check at Restart or a pairing. |
| Provider idle auto-update | Unaffected. It calls Work's own `server.updateProvider` at runtime (`docs/provider-auto-update-idle-1209.md:10-17`); providers live outside the bundle. |
| Signing, notarisation | Signing the nested runtime is what created "same version, different bytes". As one unit, the bundle's signature and seal are the only integrity check. Delete the `pin.json` digest comparisons. |
| Rollback | Desktop rolls back only before its window is confirmed. If Work starts only after that, a rolled-back launch never touched Work's data, so nothing needs pairing. After that it is forward only, as in T3 (`setAllowDowngrade(false)`, [T3: :596](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/desktop/src/updates/DesktopUpdates.ts#L596)). |

What stays of the Work version: `runtime-tools.json` as the build's lock on which archive to fetch (commit and
SHA-256), and the per-home record of the last version that wrote the database. Both are internal.

This is already how a DMG install behaves: no swap journal, no Work plan
(`docs/updater-first-launch-rollback-p0-1210.md:309`).

## 4. Verdict, piece by piece

| Piece | Where | Verdict | Why, and evidence |
| --- | --- | --- | --- |
| Pin check at Restart | `update.ts:132-164`, `main-work.ts:1819-1826` | **Delete** | Section 1. Replace with a build-time check that the Work version never goes down. |
| Pairing: journal `work`, `prepareUpdate`, `resumeUpdate`, durable selection | `main-work.ts:1812-1877`, `atum-staged-swap/work-selection.ts`, `state.ts:188-219`, `main.ts:18635`, `:28237-28241` | **Delete** | Its only field record is two P0s: #333 (a healthy launch rolled back) and today. No recorded case of it saving a failed Work update. |
| 90 s owner wait | `atum-staged-swap/first-launch.ts:34-145`, `main-work.ts:1845-1863` | **Delete** | Exists only to make the pairing survive a slow Mac. |
| Backup held until Work is on the new pin | `main.ts:18612-18617`, `stage.ts:702-704` | **Delete** the Work condition | Can block every later update with "Rollback copy still retained" (`docs/updater-first-launch-rollback-p0-1210.md:111`). |
| Trial and commit handshake, auth reset before snapshot | `update.ts:301-378` | **Delete** after the pairing | T3 Desktop does not use it. Treat "server ready" as success. The reset needs a security read first (`update.ts:34-37`). |
| Snapshot and restore of the Work database | `update.ts:414-473` | **Keep**, about 60 lines | Platform limit: no down migrations. The fork is about 30 migrations behind upstream (105 against 135), so a catch-up runs many at once. No incident yet. |
| Busy gate | `desktop-services.ts:133`, `:150-151`; `main.ts:18649-18679`, `:28452`, `:5467-5480` | **Replace with T3 native** | No incident; a plan default. Ordinary Quit already drains turns with a 15 s cap (`main.ts:28350`, `runtime-drain.ts:17`); Restart can use the same drain behind T3's warning. Short account and security operations: wait for them, do not refuse. |
| Terminal checks | `main.ts:18705`, `main-work.ts:1826-1827` | **Replace with T3 native** | T3 warns and stops its terminals. |
| Document checkpoint, active download | `main.ts:28445`, `:18653` | **Keep** | Unsaved work would be lost, and nothing restores it. Say which one in the message. |
| Drain | `main.ts:28325-28417`, `main-work.ts:1730-1754` | **Keep** | It is the ordinary Quit path; Hermes, Matrix, Drive and devices have no T3 equivalent. Simplify: give Work T3's 5 s. |
| Staged swap | `atum-staged-swap/stage.ts`, `state.ts`, `store.ts`, `cleanup.ts` | **Keep** | Stock ShipIt kept the old app on the Mac mini (`docs/updater-first-launch-rollback-p0-1210.md:295`, `eb05313b`); 757 MB ZIP, 1.9 GB unpacked (`mac.ts:183`, `stage.ts:693`). Simplify: drop the Work fields. |
| Waiter and recovery | `atum-staged-swap/waiter.ts`, `recovery.ts` | **Keep** | A build that cannot open cannot update itself. Restart loops needed a fix in 0.20.64 (`1f2afb0d`). Simplify: recovery no longer reads Work. |
| First-launch markers (`started`, `shown`, `gave-up`) | `store.ts`, `cleanup.ts:81-116`, `state.ts:245-263` | **Keep** | They are the launcher's health signal. `shown` moves back to "window and chat engine up". |
| Swap seam (`pendingUpdateSwap`) | `main.ts:2290`, `:18687-18745`, `:28419-28461` | **Keep** | Binds T3's `quitAndInstall` to our teardown. Drop its `work` phase. |
| One message for every refusal | `sidebar-pill.tsx:85`, `:105`, `:221` | **Replace with T3 native** | T3 shows the service's own message ([T3: desktopUpdate.logic.ts:225-231](https://github.com/pingdotgg/t3code/blob/a5199e2c6ed8907841ae3c0d98292e3ee8daeeeb/apps/web/src/components/desktopUpdate.logic.ts#L225-L231)). |

The 700-line figure is an estimate of product code removed, tests excluded: `work-selection.ts` (69), most of
`first-launch.ts` (241) and `update.ts` (499), and the prepare and resume blocks in `main-work.ts`.

## 5. Plan

A Restart is decided by the **installed** version, so a fix in release N first helps the hop from N to N+1.

| Release | Slice | Repo | What the owner sees |
| --- | --- | --- | --- |
| 0.20.75 | #344 and Work 0.1.41 (cut in #345; stable still needs the 0.20.73 restart proof, `docs/desktop-0.20.75-cut-1212.md`) | atum-desktop | Restart from 0.20.73 or 0.20.74 works, because Work's version differs. |
| 0.20.76 | **A.** The lane in flight: a refusal names its real cause. | atum-desktop | A true sentence in place of "Finish current work". |
| 0.20.76 | **B.** Delete the pin check at Restart. Add the build-time check. | atum-desktop | From 0.20.76 on, Work's version never blocks Restart. |
| 0.20.76 | **C.** Busy gate becomes T3's warning plus the existing drain. Work gets a 5 s stop. | atum-desktop | From 0.20.76 on, Restart works mid-task; Work threads continue. |
| 0.20.77 | **D.** Remove the pairing. Confirm the launch when the window and chat engine are up. Work never starts on an unconfirmed launch. | atum-desktop | No rollback caused by Work; no 90 s wait. |
| 0.20.78 | **E.** Shrink the Work driver to snapshot, restore and downgrade refusal. | atum-desktop | Nothing visible. |
| later | **F.** Stop bumping Work for Desktop-only releases. Catch the fork up to upstream once E is proven. | release tooling, atum-work | One version. |

Each slice needs the two-hop acceptance #333 used (old → fixed, fixed → next) on the Mac mini with Work open.
Slice D's first hop runs 0.20.76's swap and recovery against 0.20.77's first launch; test that mix explicitly.

**Not planned:** returning to stock Squirrel. It would delete `stage.ts`, but only a smaller bundle and a fresh
qualification could justify it.

### The lane in `fix/restart-refusal-honest`

| Do | Don't |
| --- | --- |
| Carry the cause from main to the renderer as a code, not a boolean (`service.ts` `restart`, `sidebar-pill.tsx:85`, `:105`). | Write user copy for `work_update_pin_incompatible` or `work_update_pin_legacy_mismatch`: slice B deletes them. Map all `work_update_pin_*` to one line. |
| Reuse `RESTART_REFUSAL` and `restartRefusalLine` (`atum-staged-swap/restart-refusal.ts`). | Add states or files under `atum-staged-swap/`, or touch `first-launch.ts`, `work-selection.ts` or the driver in `update.ts`. |
| Keep code-to-sentence as one table, so deleting a cause is a one-line edit. | Build permanent copy for "an assistant is mid-task": slice C turns it into a warning. |
| Cover the causes that survive: unsaved document, active download, account changed, download lost. | Add retries, waits or new gates. |

Copy comes from the copy owner. The branch is not on `origin`, so I have not read its diff.

## 6. Not verified

- **The Squirrel figures** (1.9 GB, over 126 s, exit 78) are from the brief. The repo records the failure and the
  sizes, not that log.
- **Whether 0.20.75 is live.** The cut note says stable promotion was pending.
- **Earlier same-Work hops.** The code refuses them; I have no logs.
- **Hermes turns cut off by the drain cap.** Check `docs/native-turn-recovery.md` against slice C before it ships.
- **Work's 0.6 s stop.** It may be too short for T3 to write continuation intents; T3 also recovers after a lost
  process, so threads may resume anyway. Measure in slice C.
- **The fork's migration count** is from a local clone's `origin/main` and may be stale.
- **Vendored files against today's T3.** The manifest compares with `14ae67a9`; drift since then is not measured.
- **`electron/t3-updates/work-handoff.ts`** (Work asking Desktop to update) was not reviewed. Confirm it has a caller.
