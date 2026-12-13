# Integrated app panel: standard Account and Settings, slice 1 (desktop) · December 12, 2026

Owner request (2026-12-12): "yes let's do the account management and settings section too, make it
standard across all apps". Plan: account-settings plan revision 3 (coordinator session memory
`integration-seams-1212/account-settings-plan.md`, SHIP after three cross-family rounds). This is
desktop lane L3, slice 1 only. Built, not live: no push, PR, CI or release from this lane.

## What changed

Every integrated app's side panel now shows, below its pages, Atum's own sections, the same for
every app and filled only from declared data and live reads (no slug, name, URL or asset in code):

- **Account** (only when the catalog declares `link.mode = external_account`): an "Atum
  connection" row with its state. Its screen says what the Atum connection is, that signing in or
  out of the app, switching accounts and deleting the app account happen inside the app, and
  offers **Disconnect** only in the three linked states.
- **Settings › Permissions** (only when the app has a bot): the chat permission's state, the effect
  line for the declared transport, the disclosure version, and **Withdraw permission** only while
  accepted at the current disclosure.

Both screens open inside the panel under the panel's own bar (Back returns to the home and
restores focus to the row; the screen title takes focus on open). ⌘1–9 page shortcuts are
unchanged; management rows get none. Pages, look-pack theming, Connect and every existing state
are unchanged.

### Confirmed-outcome plumbing (plan §4.2, R3-B1..B3)

- `electron/matrix/app-connection.ts`: `disconnect()` keeps the POST answer instead of discarding
  it, always reads the connection afterwards, and returns `{unlink, proxyCleanup, connection}`.
  A lost, failed or unreadable POST is `unknown`; a failed post-read no longer leaves the pre-
  disconnect link in the slot.
- `electron/matrix/app-workspace.ts`: the disconnect runs view closure, participant withdrawal
  and the unlink with `allSettled` and returns `MatrixAppDisconnectResult` with four distinct
  facts: `unlink`, `receipt` (provider `link.unlinked` delivery from the GET), `proxyCleanup`
  (executor drain from the POST) and `localCleanup` (this Mac). A local failure no longer throws.
  The post-mutation catalog read first waits out a refresh already running
  (`refreshAfterMutation`), and joined bot-status reads are dropped after the mutation. Since R1
  the revoke runs in the workspace too (`revokeBot`), which drops them itself.
- `electron/matrix/main.ts`: the `appConnection` IPC returns the disconnect result (nothing for
  other actions); `appBotRevoke` delegates to the workspace's `revokeBot` (since R1).
- `shared/matrix-apps.ts`, `shared/matrix.ts`: `MatrixAppDisconnectResult` and the bridge type.
- Renderer (`src/matrix/app-bots/account-state.ts`, `manage-sections.tsx`): outcomes are only
  confirmed or unknown. Only confirmed clean-up is described; unknown proxy or local clean-up stays
  pending and no successful read clears it (kept per account generation and app for the process,
  so a panel remount keeps it but announces no outcome). A read that began before an action never
  lands after it (tickets); a pre-action status is never shown after a mutation. The dialog
  captures account generation, account, device, room, app and version; a confirm or answer under
  a different binding is dropped and nothing is reported. Failed reads are a read state ("Can't
  check right now" + Retry, or a cached value marked out of date with no destructive action).

## Decisions taken

1. **No settling connection read from the panel; a display-only one instead (revised after R1).**
   The workspace's `connection('read')` runs `settle()`, which can withdraw the participant and
   close page views, so the panel never calls it. Since R1 it reads `connectionStatus(appId)`
   (`GET …/connection` through the existing strict `connectionFrom` decoder, nothing else) beside
   the bot status. See "Round 1 review fixes" below.
2. **Bot API Withdraw gate (plan §4.3).** `BOT_API_WITHDRAW_ENFORCED = false` in
   `account-state.ts`: Bot API apps show the permission state without Withdraw until the
   coordinator verifies migration 0630 live in production. One predicate on the declared transport.
3. **Neutral withdrawal wording (R3-A3).** The done line only says Atum withdrew the permission. The
   Bot API confirm body (reachable only once the gate flips) says Atum stops opening *new* pages and
   that chat messages still reach the app. Nothing says open pages close or messages stop.
4. **No clean-up retry in slice 1 (revised after R1, coordinator decision).** The former "Try
   clean-up again" re-sent Disconnect without a confirmation. It is removed. While clean-up is
   unconfirmed, or the provider receipt is pending or unconfirmed, the screen offers only a
   read-only **Check again**. Unknown proxy or local clean-up stays pending (no read clears it). A
   future retry needs an operation scoped to the original clean-up; a new Disconnect goes only
   through the linked-state confirmation.
5. **Conflicting reads.** A connection read and a status read *of the same reconciliation* that
   disagree about the link show "couldn't confirm" with Check again; neither is picked. Reads from
   different moments are never compared (R1 P1-1); the connection read wins as the link source.
6. **Loading** shows a skeleton value rather than the catalog's link as first paint.
7. **Copy is provisional.** EN and VI are plain placeholders until the copywriting owner locks them;
   ja, zh and zh-hant read English meanwhile (`manageCopy` in `panel-copy.ts`).

## Copy keys added (`panel-copy.ts` `ManageWords`, plan §7 names in comments)

`sectionAccount`, `sectionSettings`, `rowValue`, `unconfirmedValue`;
`account.row`, `.title`, `.explainAtumConnection`, `.explainAppOwnSignIn`,
`.state.{connected, notConnected, notConnectedBotApi, notConnectedBotApiNote, guest, finishing,
needsAttention, disconnected, cleanupPending, cleanupUnconfirmed, loading, cantCheck}`,
`.staleNotice`, `.retry`, `.checkAgain`,
`.disconnect.{action, confirmTitle, confirmBody, keepsAppAccount, guestAlsoWithdraws,
botApiStillKnown, confirmAction, done, unknown, notDone, cleanupConfirmed, cleanupPending}`
(`cleanupRetry` removed after R1);
`settings.permissions`, `.permissionsTitle`, `.consent.label`,
`.consent.state.{allowed, notGiven, withdrawn, cantCheck}`,
`.consent.effect.{chat, pages, pagesMessagesStillSent, guest}`, `.consent.disclosureVersion`,
`.consent.withdraw.{action, confirmTitle, confirmBodyChat, confirmBodyPages, confirmAction, done,
unknown, notDone}`.

## Verification (from `apps/desktop`, local only)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `check:boundary` + `tsc -p .` + `tsc -p tsconfig.consumer-browser.json` + `tsc -p tsconfig.electron.json` | pass |
| App-bots UI suite | `vitest run --project ui src/matrix/app-bots` | 20 files, 314 tests pass |
| Broader UI | `vitest run --project ui src/matrix/app-bots src/matrix/apps.test.tsx src/app/atum` | 49 files, 999 pass |
| Connection/workspace | `vitest run electron/matrix/app-workspace.test.ts app-connection.test.ts app-host-composition.test.ts` | 143 pass |
| Electron matrix | `vitest run --project electron electron/matrix` | 10035 pass; 16 fail in `mac-job-runner`, `mac-job-startup`, `conversation/jobs`: this worktree has no `.venv/bin/python` (spawn ENOENT), unrelated to these files |
| Lint | `eslint` on changed files | no errors on changed lines (pre-existing `shared/matrix.ts` import-order errors and blank-line warnings remain on base) |
| Real-panel render | Chrome via the app's Vite config, generic app, 280 and 380 px × light/dark × Kit/look-pack × EN/VI, home + both screens + after Disconnect | no horizontal overflow; screen titles take focus; last row reachable by keyboard (pre-R1; not re-run after R1, which removed a button and changed no layout) |

After the R1 fixes (Node 24, from `apps/desktop`):

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `check:boundary` + `tsc -p .` + `tsc -p tsconfig.electron.json` + `tsc -p tsconfig.consumer-browser.json` | pass |
| App-bots UI suite | `vitest run --project ui src/matrix/app-bots` | 20 files, 325 pass |
| Electron focused | `vitest run --project electron electron/matrix/app-workspace.test.ts app-connection.test.ts app-host-composition.test.ts app-manage-target.test.ts ui-preload.test.ts` | 5 files, 198 pass |
| Lint | `eslint` on changed files | 0 errors on changed files except the pre-existing `shared/matrix.ts` import-order errors on base; no warnings on changed lines |
| Public guard | `python3 scripts/public_guard.py --base cb19d2fe --head HEAD` (repo root) | see commit report |

Mutation checks: removing the wait-out in `refreshAfterMutation` fails the workspace ordering test;
treating unknown proxy clean-up as done fails six renderer tests.

Not run: Playwright E2E, packaging, installed-app behaviour, live two-account acceptance (plan §8.6
live rows), and the L1 real-bytes wire fixtures (not yet produced; tests use hand-built bodies
matching `matrix-app-links.ts` and `matrix-authority.ts`).

## Round 1 review fixes (Codex Sol R1 HOLD, five P1) · December 12, 2026

Review: coordinator session memory `integration-seams-1212/account-slice1-desktop-review-r1.md`.
Each fix has a regression test that fails with the fix reverted (checked by temporarily
reverting each one; all reverts restored).

| Finding | Fix | Regression test(s) |
| --- | --- | --- |
| **P1-1** Account and Permissions stay stale after Connect/consent; bot status flattens a dead-lettered receipt; another device's unlink is invisible | Workspace `connectionStatus(appId)` (IPC `appConnectionStatus`, bridge `connectionStatus`): the connection GET through `connectionFrom`, no `settle()`, no view/participant/flow change. The panel reads it beside the bot status as one reconciliation (one ticket, `round` on each answer) on panel show, screen open, binding change, catalog facts (link state/mode, consent, disclosure, availability) and link-flow slot changes, after either action and on Check again. A value kept from before is stale (no destructive action) until the current read lands; while the connection read is under way the status does not stand in for it; a failed connection read leaves the status shown as stale. Only reads of the same round are compared. Pending/unconfirmed receipts get a read-only Check again | `manage-sections.test.tsx`: "reads both projections again when a Connect or consent change reaches a panel that stays mounted", "reads again each time the panel comes back on screen…", "draws a dead-lettered provider receipt … as needing attention, not finishing", "shows an unlink made on another device…"; `account-state.test.ts`: "compares only reads from the same check…", "draws a dead-lettered receipt…", "shows nothing from the status while the connection read is under way…"; `app-workspace.test.ts`: "reads the connection through the strict decoder and settles nothing" |
| **P1-2** "Try clean-up again" re-sent Disconnect unconfirmed | Removed (`retryCleanup`, `cleanupRetry` copy). `AccountView.recheck` drives a read-only Check again | "never undoes a link made again elsewhere: Check again only reads, and Disconnect asks again"; "reports a local clean-up failure apart from the unlink, and offers only a read-only Check again"; account-state "keeps unknown proxy clean-up pending…" asserts `recheck` and no `cleanupRetry` |
| **P1-3** Catalog adoption cancelled the in-flight Disconnect and discarded its confirmed answer | `app-connection.ts`: a Disconnect operation is marked `disconnect: true`; `cancel()` (Connect's cancel and the workspace's `invalidateApp`) leaves it to finish. Only a newer begin, dispose or a lost owner supersede it | `app-connection.test.ts` "keeps a confirmed answer when Connect is cancelled while the Disconnect is in flight"; `app-workspace.test.ts` "keeps a confirmed disconnect answer when a catalog adopts the unlink before the POST returns" (the reviewer's probe: catalog → disconnect → catalog → connection → catalog) |
| **P1-4** Withdraw had no reliable post-mutation catalog read; panel used `bridge.refresh()` (early return while busy) | The revoke moved into the workspace (`revokeBot`): it cancels any open Connect flow, revokes beside the view-partition clear, drops joined status reads and **awaits** `refreshAfterMutation()`. That function now counts refresh starts: it waits out a refresh begun before the call and then runs a fresh one, or joins one begun after it, and resolves only once a post-mutation catalog read has landed. The panel no longer calls `bridge.refresh()`; it re-reads status and connection | `app-workspace.test.ts` "reads the catalog again after the revoke even when an older read is still running" (older catalog resolving after revoke; newer one runs and is published), "joins a refresh that began after the revoke instead of returning before it lands"; renderer "withdraws the chat permission…" asserts no `refresh` and fresh reads of both projections |
| **P1-5** Destructive commands dropped the dialog binding at IPC | `MatrixAppManageTarget` (`scope` = `petScope`, user, device, room, app version) is captured with the dialog and sent with `connection(…,'disconnect',{expect})` and `botRevoke(appId, expect)`. Main parses it strictly (`app-manage-target.ts`) and builds `current()` from its own live state (`liveManageTarget` in `main.ts`). The workspace checks it before any side effect, and it is checked again right before the request leaves (`appRequest`/`appBotRequest` `current` option, after the grant read). A mismatch answers `{ outcome: 'not_sent' }`; the renderer reports nothing and re-reads. Callers without a binding (Apps page, Settings) keep their behaviour. Server payloads are unchanged | `app-manage-target.test.ts` (stale scope, account, device, room, version; strict shape); `app-workspace.test.ts` "sends nothing and touches nothing when the dialog binding no longer holds", "answers not_sent and keeps the link when the binding fails at dispatch", revoke "sends nothing when the dialog binding no longer holds, before or at dispatch"; `app-connection.test.ts` "answers not_sent, reads nothing and keeps the link…"; `ui-preload.test.ts` "carries the dialog binding with Disconnect and Withdraw…"; renderer "reports nothing when main refuses a command…" |

P2 dispositions:

- **Delayed default page reopening an abandoned dialog — fixed.** The default page never runs over
  a management screen opened before the menu arrived (`panel.tsx`), and a confirmation is dropped
  whenever the screen changes (`useAppManage({ screen })`). Tests: "keeps a management screen
  opened before the menu arrives…", "drops an open confirmation when its screen is left".
- **Bot API confirm copy — fixed.** `confirmBodyPages` (EN/VI) is now neutral ("Atum will withdraw
  this permission. Messages you send in the chat still reach {app}."); still unreachable while
  `BOT_API_WITHDRAW_ENFORCED = false`. Copy stays provisional for the copywriting owner.
- **No-bot reachability — left open.** Workbench mounts the panel only for a direct bot room; a
  desktop host entry for connection-only apps needs a host decision (slice 2+).

~~Known residual: if the binding fails between the workspace's pre-check and dispatch, local
closure may already have run.~~ Closed in Round 2 (R1 P1-5 below): nothing durable starts before
the dispatch check.

## Round 2 review fixes (Codex Sol R2 HOLD, three P1) · December 13, 2026

Review: coordinator session memory `integration-seams-1212/account-slice1-desktop-review-r2.md`.
R1 P1-2, P1-3 and P1-4 were confirmed fixed and are untouched. Each fix below has a regression
test that fails with the fix reverted (checked by temporarily reverting each one; all restored).

| Finding | Fix | Regression test(s) |
| --- | --- | --- |
| **R1 P1-1 (not fixed cleanly)** The panel's re-read depended on `app.bot`, an object main rebuilds on every workspace snapshot, so each timeline update fired both status reads and spent the shared 120/hour budget (status, Withdraw, catalog) | `useAppManage` keys `reconcile` on `hasBot = Boolean(app.bot)` instead of the object. The effect still runs on the primitive `facts` string (binding, availability, link mode/state, consent, disclosure version, link-flow slot), `hidden`, `screen`, and after each action and Check again | `manage-sections.test.tsx` "reads nothing again for an equal descriptor or a timeline update, and once for a real fact change" (3 equal-descriptor + new-timeline re-renders → 0 extra reads; a consent change → exactly 1 status + 1 connection read). With `app.bot` back in the deps it fails with 4 reads instead of 1 |
| **R1 P1-5 (not fixed)** Disconnect started browser-storage erasure (`views().revokeApp`) and executor revocation (`withdrawParticipant` → `account.revokeApp`) in parallel with the unlink, whose last binding check runs at dispatch, so a `not_sent` could leave durable effects while the link stood. Withdraw cleared the partition the same way | New workspace helper `withdrawAtDispatch` (lean seam over the existing `current` option of `appRequest`/`appBotRequest`): the check the account runs right before `fetch` is wrapped, and durable local cleanup starts only when it holds. A refusal (`not_sent`, or a disconnect that never reached a request) starts nothing. A request that failed before dispatch for another reason (grant read failed: server may be unreachable) still gets its cleanup while the binding holds; a request sent and lost on the network gets it from the dispatch signal. Cleanup acts on the owner scope captured at entry: views get that scope explicitly, and the participant step runs only while that owner is still this account's (`withdrawOwnParticipant`). Disconnect's early closure is now only reversible (`withdrawn` + authority bump), dropped on `not_sent`. Main always receives a `current` for disconnect now (Apps page / Settings callers get an always-true check that only carries the dispatch signal) | `app-workspace.test.ts` "answers not_sent and keeps the link when the binding fails at dispatch" (now asserts `revokeApp` and `withdrawParticipant` never called), "starts local cleanup only at dispatch, and still cleans up when the server is unreachable" (nothing runs during the deferred grant read; after a sent-then-failed POST: `unlink: unknown`, `localCleanup: complete`, cleanup on the entry scope), "reports a failed local cleanup apart from a confirmed unlink", revoke "sends nothing when the dialog binding no longer holds, before or at dispatch" (now asserts no partition clear) |
| **New P1** Withdraw kept only the consent result and dropped the partition-clear failure, so the panel announced plain success | `revokeBot` keeps both facts. With a binding (the panel) it answers `MatrixAppWithdrawResult { status, localCleanup: 'complete' \| 'unconfirmed' }` (new type + guard in `shared/matrix-apps.ts`). Without one (global Settings) a clean-up failure is thrown after reconciliation, as the handler before the panel did. The renderer keeps `localCleanup` on the `WithdrawRecord`; `permissionView` exposes `cleanup: 'pending'` and the panel draws a line under the withdrawn outcome. A later read never clears it (R3-B2). New copy key `manage.permission.cleanup.pending` (EN/VI) is **provisional pending the Neon copy lock** | `app-workspace.test.ts` "keeps a withdrawn consent and a failed partition clear apart, and clears only after dispatch" (bound: `unconfirmed`, then `complete`; unbound: throws, then resolves the consent); `manage-sections.test.tsx` "shows a withdrawn permission with its clean-up still pending, not plain success, when local clean-up failed", "says nothing about clean-up after a Withdraw whose clean-up completed" |

P2 dispositions:

- **Refresh contention test — tightened.** The old "joins a refresh…" test actually exercised the
  wait-out branch (its refresh starts before `refreshAfterMutation` captures the counter); it is
  renamed "waits out a refresh that began during the revoke, then reads exactly once more" with an
  exact catalog GET count. A new test "joins a refresh that began after the revoke instead of
  sending another catalog read" starts the newer refresh the moment the older one ends and asserts
  no fourth catalog GET; disabling the join branch makes it fail (5 GETs instead of 4).
- **No-bot panel entry point — left open** (host decision, slice 2+).

Decisions recorded: the pre-dispatch fallback (cleanup when the request failed before reaching the
dispatch check for a reason other than a refusal) keeps the existing rule that local closure must
not depend on the server; it rechecks the binding first, so a stale dialog never triggers it.

## Left for later slices

- Slice 1 acceptance: consume L1's wire fixtures in the decoder tests; flip
  `BOT_API_WITHDRAW_ENFORCED` once 0630 is verified live; copy lock from the copywriting owner.
- Backlog (plan §4.3): global Settings › app-bot switch wording for Bot API apps still overstates
  the effect, and its outcome handling does not yet follow §4.2.
- Slices 2–5: About, management routes (with the R3-A2 signed-launch-only purpose), Conversation
  rows, Connect/Reconnect where reachable. Delete chat and Remove app stay deferred (R3-C1).

## Round 3 review fixes (coordinator)

Sol R3 (final round) held on two residual paths, each needing two faults at once. The coordinator fixed both directly:

| Finding | Fix | Test |
|---|---|---|
| Disconnect: the grant read fails while the binding has changed, so no POST and no clean-up, yet the app stayed blocked as withdrawn on this Mac | When no clean-up started, the request never passed its dispatch check; the workspace treats that as `not_sent`, drops the withdrawn mark and reads again | `app-workspace.test.ts` "does not keep the app withdrawn when the request fails before dispatch with the binding changed" (fails without the fix) |
| Withdraw: the revoke commits but its answer is lost and the partition clear fails, so the panel showed Withdrawn with no clean-up line | A bound caller now gets `{ status: null, localCleanup }` instead of a thrown error once clean-up ran, so the pending line shows; the consent stays unknown until the next status read. Callers without a binding still get the thrown error | added to "keeps a withdrawn consent and a failed partition clear apart, and clears only after dispatch" (fails without the fix) |

Verified on Node 24: both tsc clean; ui app-bots 328 passed; electron app-workspace, app-connection, app-manage-target, app-host-composition 165 passed; public guard PASS.

Sol verification (account-slice1-desktop-verify-r3fix.md) confirmed the Disconnect fix and that the bound Withdraw result reaches the panel. It held on one display gap: with the consent unknown or uncheckable, the clean-up line was not drawn. The coordinator now draws it in those states too (`permissionView` carries `cleanup` on `unknown` and `cantCheck`; `manage-sections.tsx` renders it). Test: `account-state.test.ts` "keeps the clean-up line while the consent is unknown or cannot be checked" (fails without the fix). UI app-bots 329 passed, both tsc clean.

## Copy lock (lane L0, December 13)

The copywriting owner (Neon) locked the VI and EN strings for every slice 1 key. The table lives in the programme's copy file (`account-settings-copy-l0.md`, 57 locked keys). `panel-copy.ts` now carries the locked `manageEn` and `manageVi` verbatim. What changed from the provisional strings, and why:

- Clean-up lines say "this device", never "this Mac", because iOS reads the same keys. They state plainly that clean-up is still pending. The permission line names Atum's *local* page data for the app, so it never implies the app's own data is deleted.
- The Disconnect dialog says Atum will "start closing" its sessions, because closing is not confirmed until the answer arrives. "Done" reads "Atum ended its connection to {app}", which keeps the Atum connection separate from the app's own sign-in.
- In Vietnamese, "phiên Atum giữ" (the sessions Atum holds) replaces "phiên của mình".

The tests now expect the locked strings. Verified on Node 24: ui app-bots 329 passed, renderer tsc clean, eslint clean on both files.
