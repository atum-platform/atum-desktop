# Updater: custom code versus T3 native (12 December 2026, revision 2)

**Why is it being refused?** To decide whether the new Desktop carries the same Work, 0.20.73 compares a fingerprint
of Work's signed server file. Apple signing stamps that file with a time on every build, so the same Work (0.1.40)
reads as a different one and Restart is cancelled. A signed file's fingerprint is the wrong identity. Remove it.

## Owner summary

1. **The refusal is a wrong check, not a real problem.** Both builds were fine. 0.20.75 compares the Work release
   itself; 0.20.76 deletes the last fingerprint comparison. The question behind it (is this the same Work?) stays.
2. **T3's auto-resume is real, but narrower than "everything resumes".** A Work thread that was running gets a new
   "continue" turn after the restart, unless it was stopped, is waiting on an approval, or the setting is off. It
   does not cover an assistant turn running on this Mac outside Work, a live terminal, or an unsaved form.
3. **We keep Work's update safety.** It signs out old sessions, copies the database, and trial-starts the new Work
   before committing. T3 has the same contract for its standalone server. We need it because Atum can roll the app
   back and T3 cannot, and a restored database would otherwise bring a revoked login back to life.
4. **We also keep:** the staged install and the launcher that restores the previous version; the rollback copy; and
   refusals for an unsaved document, a download, a live terminal, and a sign-in or security step in flight. Each
   prevents a named loss (section 4). The first draft's "delete about 700 lines" was wrong: most of that code stays.
5. **Plan:** 0.20.75 is the intended bridge from .73 and .74, proven only when the signed restart with Work open
   passes. 0.20.76 names the real reason, stops runs elsewhere from blocking, and deletes the fingerprint check.
   0.20.77 at the earliest stops Work from deciding whether Desktop rolls back, and only after the proofs in 6.

Method: Atum at `origin/main` `d25e123c` (paths under `apps/desktop/`), with 0.20.73 read at `ed03d3d3`. Work at
`a939e271`, the commit 0.20.75 ships as Work 0.1.41 (`runtime-tools.json:37-43`). T3 Code at upstream `665d77d6`
(12 December), written `T3:` below; links are at the end. PR #349 at `9b2f3d0e` (its round 2).

## 1. The refusal, step by step

| Step | Where |
| --- | --- |
| Restart reaches the quit handler's `prepare`, phase `work` | `electron/matrix/main.ts:18709-18710` |
| With Work open, `prepareUpdate` compares the running Work pin with the staged one | `electron/matrix/main-work.ts:1812-1824` |
| 0.20.73: same version and a different `sha256` is refused as `work_update_pin_incompatible` | `main-work.ts:1765-1773` at `ed03d3d3` |
| That `sha256` is the digest of the server file `t3` after signing, and signing timestamps it on every build | `scripts/stage-work-runtime.mjs:73-82` |
| The quit is cancelled with "workspace could not be saved" | `main.ts:18739-18742` |
| The rail shows "Finish current work to restart." for every refusal | `src/matrix/updates/sidebar-pill.tsx:85`, `:105` |

**What was wrong, and what was not.** The design asked for one decision that ties the shell target, the Work pin and
the snapshot (`docs/plans/2026-11-27-updates-like-t3.md:98-100`). That needs a Work identity. The implementation
used the signed file's digest, which answers "is this file intact?", and compared it across two builds.

| Question | Right answer | State |
| --- | --- | --- |
| Is this the same Work release? | Version plus the release archive's digest (`archiveSha256`) | In 0.20.75 (#344, `electron/work/session/update.ts:152-159`) |
| Is the shipped server file intact? | The file against its own manifest (`verifyPinDigest`, `update.ts:124-130`) | Unchanged; never compares two builds |
| Same version, one pin without an archive digest | Falls back to comparing signed digests (`update.ts:161-163`) | **Delete in 0.20.76.** Every build from .75 records the archive, so the branch is dead |

**How often it could fire.** Whenever Desktop moved and Work did not, with Work open at Restart. Version pairs on
`main` where that happened: 0.20.56 to .58 (Work 0.1.26), 0.20.64 and .65 (0.1.32), 0.20.73 and .74 (0.1.40). I did
not check which of the earlier pairs shipped, and I found a field report only for today's.

## 2. What T3 does natively

| | T3 Code | Atum today |
| --- | --- | --- |
| Check, download, state machine | `DesktopUpdates.ts`, `updateMachine.ts` | **Vendored**: 24 files pinned in `vendor/t3-updates/manifest.json` |
| Install | Stock Squirrel.Mac: `quitAndInstall` ([T3: DesktopUpdates.ts:1027][t3-install]) | Custom staged swap, bound at `electron/t3-updates/mac.ts:239` |
| Refuses Restart when | Already quitting, no matching download, or another update action ([T3: :964-998][t3-install]). Never because work is running | Section 5 |
| Tells the user | "Any running tasks will be interrupted" ([T3: desktopUpdate.logic.ts:207-223][t3-warn]) | One red line for every cause; #349 replaces it |
| Stops its server | SIGTERM, 5 s grace, then waits for the exit even past its 7 s warning ([T3: DesktopBackendManager.ts:46-53, :345-372][t3-stop]) | Work gets 0.6 s, then SIGKILL (`electron/work/sidecar/supervisor.py:153-169`) |
| Database on a desktop update | The new server migrates forward on start. No snapshot, no trial | Work's update transaction (section 4) |
| Snapshot, trial, commit | Only for a standalone server, in T3's service launcher ([T3: 07_server-updates.md:17-28][t3-contract]) | The same contract, run by Electron main (`work/session/update.ts:26-38`) |
| App rollback | None; never downgrades ([T3: :596][t3-install]) | The launcher restores the previous bundle |

**Is the updater grafted whole?** No. It is a selective graft: the files in the manifest are T3's, checked by
`vendor/t3-updates/sync.py`. The install step, Work's update transaction and the admission gates are Atum's. Work is
T3's server and web client, but Atum Desktop is its own Electron shell, so T3's shell is not taken as is.

### What auto-resume covers

| Fact | Evidence |
| --- | --- |
| At shutdown the server records a continuation for each eligible running thread | Work `apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts:1181-1237` |
| After start, the thread gets a **new turn** that says "Continue where you left off", not the old turn resumed | [T3: RestartContinuation.ts:39-40][t3-cont] |
| Nothing is recorded when the setting is off, globally or for the project | Work `ProviderRuntimeRecoveryService.ts:1182-1196` |
| No continuation for an archived, deleted, settled or snoozed thread, a turn that already ended (a user stop included), or one waiting on an approval or a secret | [T3: RestartContinuation.ts:44-80][t3-cont] |
| The setting defaults to on, but a Work trial started without an update plan writes it as off when it is absent | Work `packages/contracts/src/settings.ts:1424-1426`; `supervisor.py:427-431` |
| Atum gives Work 0.6 s to do the shutdown write. Not measured | `supervisor.py:153-169` |

So: **yes for an eligible Work thread, as a fresh continuation turn; unproven on Atum's 0.6 s stop; no for anything
outside Work.** T3's own 5 s grace does not prove it on a loaded Mac either, because T3 waits for the exit.

## 3. Can Work ride the Desktop bundle as one versioned unit?

**Shipped as one unit: yes, already.** Work is inside the bundle, under the bundle's signature and notarisation
(`scripts/stage-work-runtime.mjs`; `electron/atum-staged-swap/stage.ts:813-848`). Nothing downloads Work separately.

**One version number: no.** Work's data needs its own identity, for three reasons:

| Reason | Evidence |
| --- | --- |
| Work's database only moves forward, and Atum can roll the app back. An older Work must never open a newer home | `electron/work/session/session.ts:132-151` (`work_pin_downgrade`) |
| One Desktop serves several account homes, and a dormant one can sit on an older Work for weeks | `electron/atum-staged-swap/work-selection.ts:11-24`; `docs/desktop-update-graft-2026-11-27.md:78-81` |
| A Work update signs out every session and takes a snapshot. Tying it to the Desktop version would do that on every Desktop release | `work/session/update.ts:307-316` |

The identity must be the **release** (version plus archive), never the signed file. One rule is missing: a Work
version must always mean the same contents. Today a same-version Work with a different archive starts as if nothing
changed (`session.ts:152`): no snapshot, no trial, no sign-out, and T3's migrator skips or rejects any migration at
or below the home's highest recorded ID (Work `apps/server/src/persistence/Migrations.ts:243-273`). Enforce it in
release tooling: `runtime-tools.json` may not reuse a Work version for a different archive, or lower it.

**What this already buys.** From 0.20.75 a Desktop-only release keeps the same Work version and archive and passes
the check. Renaming Work to cross the check (0.1.41 is 0.1.40's source) is not needed again.

## 4. Verdict, piece by piece

| Piece | Where | Verdict | The failure it prevents, or why it goes |
| --- | --- | --- | --- |
| Signed-digest comparison across builds | `ed03d3d3` `main-work.ts:1768-1771`; today `update.ts:161-163` | **Delete** (0.20.76) | Prevents nothing. It refused two good builds |
| Release identity at Restart: version not lower, same version means same archive | `update.ts:152-159`, `main-work.ts:1819-1824` | **Keep** | An older Work on a newer home; two Work builds under one version |
| Server file against its own manifest | `update.ts:124-130` | **Keep** | A build whose Work cannot start would fail its first launch and roll back |
| Per-home pin check at every start | `session.ts:132-164` | **Keep** | The same downgrade on a DMG install or a dormant account, where no Restart check runs |
| Sign-out of old sessions before the snapshot and after any restore | `update.ts:307-309`, `work/session/reset.ts` | **Keep** | A restored older database makes a revoked cookie valid again (`reset.test.ts:91-105`) |
| Snapshot, trial, and the selected version recorded before the child is acknowledged | `update.ts:311-373` | **Keep** | A failed migration with no way back. A rewind after the new Work may already have acted, which erases the record of an outside action so it can repeat. This is T3's contract ([T3: 07_server-updates.md:17-28][t3-contract]; Work `apps/server/src/serverRuntimeStartup.ts:678-709`) |
| Forward recovery when the acknowledgement is lost | `update.ts:361-367` | **Keep** | Same: once selected, never restore |
| Pairing: one decision for shell and Work (journal `work`, `prepareUpdate`, `resumeUpdate`, durable selection) | `main-work.ts:1812-1877`, `atum-staged-swap/work-selection.ts`, `state.ts:188-219` | **Keep for now.** Replace with an ordering rule in slice D, after its proofs | Work moving a home forward, then the shell rolling back to a build that cannot read it. Its cost was the 0.20.72 rollback (#333) |
| 90 s owner wait on first launch | `atum-staged-swap/first-launch.ts`, `main-work.ts:1835-1863` | **Keep** while the pairing stays | A slow Mac turning a healthy launch into a rollback |
| Rollback copy held while any home is on the old Work | `main.ts:18612-18617`, `stage.ts:696-704` | **Keep**; bound its block on later updates | It is the last signed build that can read a home not yet updated (`docs/desktop-update-graft-2026-11-27.md:78-81`) |
| Broad busy gate (any invocation, waiting turn, pending message) | `main.ts:5467-5480`, `desktop-services.ts:133` | **Replace** (#349) | Section 5. Most of what it counted was never at risk |
| Terminal, agent browser, document and download refusals | `main.ts:18705-18707`, `main-work.ts:1826-1827` | **Keep**, each named | Section 5. Nothing restores a PTY, a form or an unsaved document |
| Quit drain | `main.ts:28325-28417`, `electron/matrix/runtime-drain.ts` | **Keep**; give Work T3's 5 s and wait for its exit | It is the ordinary Quit path. Hermes, Matrix, Drive and devices have no T3 equivalent |
| Staged swap | `atum-staged-swap/stage.ts`, `state.ts`, `store.ts`, `cleanup.ts` | **Keep** | The stock updater failed qualification on the Mac mini: ShipIt kept the old app (`docs/updater-first-launch-rollback-p0-1210.md:293-304`) |
| Waiter and recovery | `atum-staged-swap/waiter.ts`, `recovery.ts` | **Keep** | A build that cannot open cannot update itself (`…-p0-1210.md:11-25`) |
| First-launch markers | `store.ts:246-260`, `cleanup.ts` | **Keep**; a failed `shown` write must be visible | They are the launcher's health signal. `markShown` swallows a write error today (`store.ts:256-260`) |
| Swap seam (`pendingUpdateSwap`) | `main.ts:18687-18745` | **Keep** | Binds T3's `quitAndInstall` to Atum's teardown |
| Remote update handoff | `electron/t3-updates/work-handoff.ts`; caller `main.ts:21962`, `desktop-services.ts:137` | **Keep** | The host side of T3's "update the desktop from a paired client" |
| Provider idle updates | `work/provider-updates/coordinator.ts:337-375`, `main-work.ts:1184-1237` | **Keep**, independent | Never interrupts a turn; bound to one Work incarnation. No updater change may alter its start and stop |
| One message for every refusal | `sidebar-pill.tsx:85`, `:105` | **Replace** (#349) | T3 shows the service's own error ([T3: desktopUpdate.logic.ts:225][t3-warn]) |

**Line count.** The first draft's 700 lines is withdrawn. Certain in 0.20.76: one branch and one refusal code.
Slice D could remove `work-selection.ts` (69 lines), the owner wait and `resumeUpdate`, but it must keep reading the
old journal, so the net is unknown until D is designed. Kept: `update.ts` (499), `reset.ts` (194),
`work-handoff.ts` (125).

**The 0.20.72 cause is inferred.** The log shows the new build quitting itself 6 s into a healthy launch. Which
statement threw is unproven (`docs/updater-first-launch-rollback-p0-1210.md:70-83`).

## 5. What an update restart interrupts

T3's continuation restores one thing: a Work thread. Each other activity needs its own answer.

| Activity at Restart | Restored afterwards? | Disposition |
| --- | --- | --- |
| Work thread running | A new continuation turn, when eligible (section 2) | Warn. Never refuse |
| Assistant turn waiting, running on another Mac, or stale | Durable, or not in this process | Never refuse (#349) |
| Assistant turn executing in Hermes on this Mac | Partly. A turn that never reached Hermes re-runs. One whose result was consumed can stay uncertain (`docs/native-turn-recovery.md:17-36`) | #349: warn, drain 15 s, abort, then judge install safety after teardown. No early refusal |
| Sign-in, recovery key, device or domain write | No | Refuse, named. It clears in seconds (#349 `account_busy`) |
| Message send in flight | No. Sends are not durable | Do not refuse. #349 counts it for the warning only; a restart can lose a non-durable send, the same as Cmd-Q. Proposed (not built): wait for it inside the quit drain, or a durable send queue |
| Unsaved form in the agent browser, running download | No | Refuse, named (`main.ts:18707`) |
| Live terminal, in Atum or attached to Work | No. A continuation does not restore a PTY | Refuse, named (`main.ts:18705`, `main-work.ts:1826-1827`) |
| Unsaved document | No | Checkpoint, refuse if it fails |

### Reconciling with PR #349

On `origin/main`, deleting the busy refusal does not make Restart work mid-turn. It moves the failure later:

| Step | Where |
| --- | --- |
| The drain waits 15 s, then aborts every invocation still running | `runtime-drain.ts:60-81` |
| A timed-out drain marks the shutdown unsafe | `main.ts:28413` |
| The installer rejects the swap and the old build reopens | `main.ts:18712-18736` |

The person loses the turn and still has no update. #349 at `9b2f3d0e` addresses this: it judges safety after the
abort and teardown (`runtime-drain.ts:82`, `:101`), allows 5 s for an aborted turn to settle, refuses the install
only if a teardown step fails or a turn never settles, and shows T3's interruption warning. That is the end state,
and this document adopts it.

**No early refusal for a turn executing on this Mac** (corrected after review). A turn whose result was consumed
before Hermes died is never re-run: on restart recovery a durable local turn still marked `running` and
`submitted` becomes `interrupted`, and Desktop posts one "couldn't confirm" notice in the room
(`docs/native-turn-recovery.md:17`, `local-turn.ts:688`, test `local-turn.test.ts:2326`). An abort that settles
before exit uses the turn's recorded evidence to choose a safe retry, a side-effect check, or an interruption
notice (`local-turn.ts:1289`, `shared/matrix-turn-effects.ts:240`). With #349's after-teardown install decision,
no duplicate-effect or data-loss path needs an extra refusal. **Verification, not a merge gate:** a signed Mac mini
run of a turn that outlives the 15 s drain, including one killed after its result was consumed, recording what the
turn became and whether the update installed.

## 6. Plan

Admission is decided by the **installed** version, so an admission change in release N first helps the hop from N
to N+1. A first-launch change is different: it acts on arrival at N, on state the older installer wrote.

| Release | Slice | What the owner sees |
| --- | --- | --- |
| 0.20.75 (cut, not yet stable) | #344 release identity, and Work 0.1.41 | Restart from .73 or .74 with Work open is meant to work, because .73's check sees a newer Work. Proven only when the signed Mac mini restart passes (`docs/desktop-0.20.75-cut-1212.md:7`). Until then .73 and .74 still refuse with Work open; a DMG install avoids the check |
| 0.20.76 | **A.** #349: named refusals, narrowed gate, one Restart, T3's warning, safety judged after teardown. Gate in section 5 | On arriving: a true sentence in place of "Finish current work". Leaving .76: runs elsewhere no longer block |
| 0.20.76 | **B.** Delete the signed-digest branch. Add the release-tooling rule from section 3 | Nothing on arrival. Leaving .76, signing can never block Restart |
| 0.20.76 | **C.** Work stop: 5 s grace and wait for exit. Pass `continuation` explicitly. Log whether continuations were written | A Work thread that was running continues after the restart, when eligible |
| 0.20.77 at the earliest | **D.** Shell confirmation stops depending on Work, after the proofs below | No rollback from Work-owner timing, no 90 s wait. A failed Work update leaves Work closed on that account; the app no longer rolls back for it |
| before any upstream catch-up | **E.** A compatibility path for the fork's migrations 111 to 113 | Nothing |
| later | **F.** Ask upstream for a reset hook and a quiet pairing token in T3's launcher, then adopt it for Work | Nothing |

**The hop from .75 to .76.** The installed .75 judges the Work that .76 offers. So .76 ships either Work 0.1.41
from the same archive (`64081eb7…`) or a higher version. Slices A to C do not change that hop's admission.

**Slice D proofs.** It lands only when each is tested:

1. No Work entry point opens a home while a rollback is still possible: window open, headless start
   (`main-work.ts:1477-1485`), prewarm (`:1345`, which becomes eligible once the plan is gone) and the first-run
   prepared start (`:1610`).
2. The gate reads a confirmation that was written and read back. A failed write is an error, not a comment.
3. The per-home downgrade check and the one-version-one-archive rule are in place.
4. A dormant home still has a signed reader, and "Rollback copy still retained" has a bounded exit
   (`docs/updater-first-launch-rollback-p0-1210.md:105-112`).
5. Work's sign-out, snapshot, trial and commit order are unchanged, and a trial without a plan no longer turns
   continuation off.
6. Interchange. An older installer still writes the journal's `work` plan and a staged `pin.json` with both
   digests, and the older backup's recovery treats a durable Work selection as "do not restore"
   (`atum-staged-swap/recovery.ts:147`). The new first launch must honour all three. Test .76 to .77 with Work
   open, .75 to .77 skipping .76, and a failed .77 launch restored by each older backup.

**Slice E.** Work's manifest ends at 113 and upstream's at 135. IDs 1 to 110 match by name. IDs 111 to 113 do not:

| ID | Work `a939e271` | Upstream `665d77d6` |
| --- | --- | --- |
| 111 | NativeForwardConsent | SupersededRunAttemptIndex |
| 112 | WorkPresentation | LayoutCommandApprovals |
| 113 | McpLaunchReceipts | WorkflowSkippedRuns |

T3 checks recorded IDs against names (Work `Migrations.ts:243-273`; [T3: Migrations.ts:262-286][t3-mig]). A home
holding the fork's three would be rejected or would skip upstream's. Decide the path first: move the fork's
migrations above upstream's range with a one-time rewrite of the recorded rows, or upstream them.

**Not planned:** returning to stock Squirrel, or dropping the recovery launcher.

## 7. R2 changes

Cross-family review (Codex Astra) returned HOLD on revision 1. Each finding was checked in code and applied.

| Revision 1 said | Revision 2 says | Why |
| --- | --- | --- |
| The check "guards nothing"; delete it | The **digest** comparison guards nothing. The release identity check stays | Version and archive identity are what stop a downgrade and a reused version |
| Delete the trial, commit and sign-out after the pairing | Keep all of it | `reset.test.ts:91-105`; `update.ts:307-373`; T3's own contract |
| Delete the pairing in 0.20.77 | Keep it. Replace it only after six proofs | Prewarm and headless starts, the swallowed `shown` write, dormant homes, mixed-version interchange |
| Delete the Work condition on the rollback copy | Keep it; bound its block | It is the last signed reader for a dormant home |
| Busy gate becomes T3's warning in 0.20.76 | Per activity (section 5), reconciled with #349 round 2, with one gate | On `main` the drain aborts at 15 s and the installer then refuses |
| Terminal checks become a warning | Keep the refusal, named | A continuation does not restore a PTY |
| "Threads continue afterwards" | A new continuation turn, for eligible threads, unproven at 0.6 s | Section 2 |
| The fork is at migration 105 | 113, with IDs 111 to 113 conflicting with upstream | Read at the shipped commit, not a stale `origin/main` |
| "Each fix takes effect one release later" | True for admission only. First-launch changes act on arrival | Section 6 |
| 0.20.75 "unblocks today's case" | The intended bridge until the signed restart passes | The cut note still requires that proof |
| Delete about 700 lines | Withdrawn | Most of that code is kept |
| `work-handoff.ts` not reviewed | Keep; it has a production caller | `main.ts:21962` |
| Squirrel figures from the brief (126 s, exit 78) | Removed. Cites the repo's record only | That transcript is not in the repo |
| "Vendored whole" | A selective graft of 24 pinned files | `vendor/t3-updates/manifest.json` |

## 8. Not verified

- **Whether 0.20.75 is live.** The cut note says stable promotion waits on the signed restart from .73.
- **"Turn Work off, then Restart" as a workaround on .73 and .74.** The code skips the check when Work is not
  running (`main-work.ts:1815-1818`). Not tried.
- **Earlier same-Work hops.** The code refused them; I have no logs.
- **Work's 0.6 s stop.** Whether continuations are written in that time is unmeasured. Slice C measures it.
- **What an aborted, consumed-result Hermes turn becomes.** The gate in section 5.
- **Whether the quit drain waits for a message send in flight.** Not read.
- **How a dormant home uses the retained rollback copy,** beyond what the graft note states.
- **#349 round 2** was read uncommitted. It may change before it is pushed.
- **Vendored files against today's T3.** The manifest compares with `14ae67a9`; drift since then is not measured.

[t3-install]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/apps/desktop/src/updates/DesktopUpdates.ts#L964-L1029
[t3-warn]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/apps/web/src/components/desktopUpdate.logic.ts#L207-L231
[t3-stop]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/apps/desktop/src/backend/DesktopBackendManager.ts#L46-L53
[t3-contract]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/docs/internals/07_server-updates.md
[t3-cont]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/apps/server/src/orchestration-v2/RestartContinuation.ts#L39-L80
[t3-mig]: https://github.com/pingdotgg/t3code/blob/665d77d6acc9957a3ebe1226e3f5b45e1646ad73/apps/server/src/persistence/Migrations.ts#L262-L286

## R2b changes (coordinator, after Astra R2)

Astra R2 confirmed the five R1 fixes and held on one P1: the proposed early refusal for a Hermes turn executing
on this Mac. Code shows consumed-result turns become `interrupted` with one notice and are never re-run, and
#349 already refuses an unsafe install after teardown, so the refusal is removed from the recommendation and the
signed Mac mini run becomes a verification step. P2s applied: #349 is pinned to `9b2f3d0e`; waiting for plain
message sends is labelled proposed work.
