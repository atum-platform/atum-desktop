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
  (`refreshAfterMutation`), and joined bot-status reads are dropped after the mutation;
  `invalidateBotStatus(appId)` is exposed for the revoke path.
- `electron/matrix/main.ts`: the `appConnection` IPC returns the disconnect result (nothing for
  other actions); `appBotRevoke` invalidates joined status reads once the revoke settles.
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

1. **No passive connection read.** The workspace's `connection('read')` runs `settle()`, which can
   withdraw the participant and close page views; firing it on panel open in a Bot API room would
   be a regression. The panel reads the side-effect-free bot status (`GET …/bot`, which carries
   link state, readiness and availability) and, without a bot, the catalog. It uses the connection
   read only after its own Disconnect (and on Check again after one).
2. **Bot API Withdraw gate (plan §4.3).** `BOT_API_WITHDRAW_ENFORCED = false` in
   `account-state.ts`: Bot API apps show the permission state without Withdraw until the
   coordinator verifies migration 0630 live in production. One predicate on the declared transport.
3. **Neutral withdrawal wording (R3-A3).** The done line only says Atum withdrew the permission. The
   Bot API confirm body (reachable only once the gate flips) says Atum stops opening *new* pages and
   that chat messages still reach the app. Nothing says open pages close or messages stop.
4. **Try clean-up again.** When clean-up is not confirmed and the link reads as not linked, the
   screen offers the same disconnect again (idempotent on the platform), as Settings › Linked apps
   already does for local clean-up. A confirmed answer replaces the pending fact; an answer that
   reports no drain never clears an earlier unknown one.
5. **Conflicting reads.** The disconnect's own connection read and a fresh status read that
   disagree about the link show "couldn't confirm" with Check again; neither is picked.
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
botApiStillKnown, confirmAction, done, unknown, notDone, cleanupConfirmed, cleanupPending,
cleanupRetry}`;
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
| Real-panel render | Chrome via the app's Vite config, generic app, 280 and 380 px × light/dark × Kit/look-pack × EN/VI, home + both screens + after Disconnect | no horizontal overflow; screen titles take focus; last row reachable by keyboard |

Mutation checks: removing the wait-out in `refreshAfterMutation` fails the workspace ordering test;
treating unknown proxy clean-up as done fails six renderer tests.

Not run: Playwright E2E, packaging, installed-app behaviour, live two-account acceptance (plan §8.6
live rows), and the L1 real-bytes wire fixtures (not yet produced; tests use hand-built bodies
matching `matrix-app-links.ts` and `matrix-authority.ts`).

## Left for later slices

- Slice 1 acceptance: consume L1's wire fixtures in the decoder tests; flip
  `BOT_API_WITHDRAW_ENFORCED` once 0630 is verified live; copy lock from the copywriting owner.
- Backlog (plan §4.3): global Settings › app-bot switch wording for Bot API apps still overstates
  the effect, and its outcome handling does not yet follow §4.2.
- Slices 2–5: About, management routes (with the R3-A2 signed-launch-only purpose), Conversation
  rows, Connect/Reconnect where reachable. Delete chat and Remove app stay deferred (R3-C1).
