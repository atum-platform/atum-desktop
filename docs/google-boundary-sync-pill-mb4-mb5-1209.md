# Google boundary, consumer-plan attestation copy & Drive sync pill (M-B4 / M-B5, Desktop UI slice 1)

Date: 2026-12-09 · Owner Decision #7 (provider + disconnect Google boundary, one-time consumer-plan
training-off attestation, calm on-demand Brain & Drive sync status pill). Source: the locked
bilingual copy spec for `M-B4` / `M-B5` / `M-T4` (Neon copy authority, 2026-12-09).

**Contract churn: none. IPC churn: none. Server payload churn: none.** Every connect, reconnect,
per-service toggle and disconnect still goes through the same `googleConnections` bridge calls, and
the sync pill reads the Drive view the window already receives (`MatrixDriveBridge.subscribe`, plus
one `read()` when the Settings row opens). No timers, no polling, no new request.

## What changed

- **`apps/desktop/shared/matrix-google-boundary-copy.ts`** — `MATRIX_GOOGLE_BOUNDARY_COPY`, all 128
  keys (`attestation.*` 40, `googleBoundary.*` 37, `syncPill.*` 51) in `en`, `vi`, `ja`, `zh`,
  `zh-hant`. `en` and `vi` are the locked lines character for character; the file was generated
  from the spec tables and verified byte-exact (640/640) after formatting. Helpers:
  - `matrixGoogleBoundaryText(locale, key, params?)` — typed interpolation: the placeholder names
    are inferred from the English line, so a missing or extra `{param}` is a type error. Numbers are
    written the locale's way. Unknown locale reads Vietnamese (the app default).
  - `matrixAttestationCopy(locale, plan?)` — the confirmation's lines for `chatgpt` / `claude` /
    `antigravity`, or the generic wording when no single plan is known.
  - `matrixSyncRelativeTime(locale, at, now)` — "just now / 5m ago / 3h ago / 2d ago".
- **Settings › Connections › Google** (`src/matrix/google-connection-settings.tsx`) now reads
  `googleBoundary.*`: subtitle + section tip (no more "Connections are saved on this Mac."), calm
  Atum Drive privacy line, Connected / Connected as, Reconnect Google (a button on the
  reconnect-required row, same `connect('google')` call), a short-outage line when a *read* fails
  with `network`/`busy` while the last good status is kept (`googleBoundary.temporarilyUnavailable`,
  M-T2), the plain-language Disconnect dialog (titled with the account address when there is one,
  "Disconnect Google?" otherwise; explicit Cancel; destructive confirm "Disconnect Google"), the
  post-disconnect confirmation, and `googleBoundary.disconnectFailed` when Disconnect fails.
  - New optional prop `assistantPlan?: 'atum_free' | MatrixConsumerPlan`. With `reason: 'own_model'`
    it switches the assistant line to `assistant.pausedFree` / `assistant.needsAttestation`. Settings
    does not pass it yet: the server still treats every brought model as "no Google" until wording
    v2 lands, so the existing own-model / route lines stay as they are (not in the spec, and still
    accurate for today's server).
  - Kept local (not in the spec): the numbered account name, the Atum Free pre-connect warning,
    and the route / own-model assistant lines.
- **Sync pill** (`src/matrix/drive-sync-pill-state.ts`, `src/matrix/drive-sync-pill.tsx`):
  - `matrixSyncPillState(input)` is the deterministic priority: `offline` › `paused_low_disk` ›
    attention (`google_denied`, `conflict_count > 0`, `delete_safety`, `error`, in that order) ›
    `syncing`/`loading` › synced (`ok`/`partial`, too-large files noted) › `checking`. A failed
    first read is a quiet attention state with `syncPill.detail.statusUnavailable` + Refresh.
    Google Drive rate-limit / offline keep the pill "Synced" and only change its explanation.
  - `matrixSyncPillInputFromDrive(view)` maps the closed Drive facts: `offline`; `drive_full`
    issue or quota `exceeded` → low disk; `conflicts` issue → conflicts; `error` /
    `reauthenticate` / `cleanup_failed` / `errors` issue → error; `authorizing` / `connecting` /
    `syncing` / active progress → syncing; `lastSyncAt` → relative time. It never copies a row
    name, folder or path (tested).
  - `MatrixDriveSyncPill` sits in the Drive header beside `MatrixDriveSkippedNote` with the same
    quiet caption + `minmax(0, max-content)` truncation track, so it asks for no width at
    min-content (REQ-DRIVE-HEADER-OVERFLOW-01; the header-layout test now pins it). Its popover
    shows the title, the closed explanation, last synced, the Atum Drive source row, one quick
    action (Refresh / Retry → Drive's own connect / Open Atum Drive and Manage storage → reveal the
    folder) and "Open Settings" (→ Settings › Connections). An action a surface can't perform
    isn't offered.
  - `MatrixDriveSyncSettings` renders the `syncPill.settings.rowTitle` / `rowHelp` summary row in
    Settings › Connections (control id `drive-sync`, after Google).

## Review round 1 fixes (Codex Sol R1 HOLD, 4 × P1)

1. **Reconnect from `attention` really reconnects.** `connectHostedMatrixGoogleAccount` now runs the
   fenced platform OAuth flow for `attention` as well as `disconnected` (fence → `POST /google/connect`
   → browser). Shell's `google_connection_begin` does not gate on account state, so this is a supported
   path. A `ready` account still opens nothing. The settings row offers Reconnect Google whatever the
   assistant can do, like Connect.
2. **Hosted Disconnect is wired to the platform; hosted switches stay absent.**
   - Shell exposes `POST /api/matrix/v1/google/disconnect` (`{profile, requestId, expectedRevision}`,
     answers `{state: "revoking"}`; revokes the Google grant). New
     `requestMatrixGoogleAccountDisconnect` reads `/google/status` for the revision (kept in main),
     posts the disconnect, and returns the fresh projection; 409 → `busy`, 401 → bearer refresh.
   - New bridge call `disconnectAccount()` / IPC kind `disconnect-account` (preload + main, owner-scope
     checked like status). The card shows "Disconnect Google" on the account row when the bridge has it;
     success is only a projection that says `disconnected`. An `attention` answer (revocation not
     confirmed) keeps the dialog open with `googleBoundary.disconnectFailed` so it can be pressed again.
   - The platform has **no per-service scope update** (consent is all-or-nothing, `GOOGLE_SCOPES`), so
     hosted accounts get no Gmail / Calendar / Google Drive switches: hosted status carries no
     `sources`, and the legacy `disconnect(groupId)` / `setSourcePreferences` calls can only name a
     legacy per-Mac group. Server follow-up: a hosted scope-update route if per-service switches are wanted.
   - The post-disconnect banner claims only the confirmed revocation (R2); clearing the searchable Drive
     copy is the host's asynchronous purge, which the Desktop doesn't observe.
3. **The pill says `Synced` only with positive evidence**: Drive `ready` with current facts
   (`healthy`). `paused` → "Paused" (`syncPill.popover.sourceState.paused`), `disconnected` /
   `unavailable` → "Not connected", stale facts or anything unknown → status-unavailable + Refresh.
   With only Atum Drive reported, the healthy popover no longer says "files and searchable memory are up
   to date"; the Atum Drive source row says "Up to date" instead.
4. **`cleanup_failed` Retry finishes turning Drive off.** New action `retryCleanup` (label Retry) maps to
   `disconnect()` in Settings and Drive, matching Drive's own Try again; never `connect()`.

## Review round 2 fixes (Codex Sol R2 HOLD, 1 × P1 + 1 × P2)

- **P1:** `POST /google/disconnect` confirms the grant revocation; the host purges the searchable Google
  Drive index later (and that can fail). `googleBoundary.disconnectedBanner` now states only the
  confirmed revocation (Neon spec update, all 5 locales verbatim): "Google disconnected. Your assistants
  no longer have access to your Google account."
- **P2:** a `ready` Drive with stale facts now shows its Atum Drive source row as `attention`, so the
  popover row never says "Up to date" under the status-unavailable headline.

## Server compatibility (copy spec §5.1)

`src/matrix/chatgpt-training-copy.ts` / `chatgpt-training-confirm.tsx` are untouched: their
checkbox and transfer sentences are the server-hashed `chatgpt-google-v1` wording and stay the
recorded wording until the platform accepts v2. `attestation.dialog.checkbox*` is the v2 wording;
it is exposed through `matrixAttestationCopy` for the generalized consumer-plan UI but is not sent
to the server.

## Deferred (known, intentional)

- `googleDenied`, `googleRateLimited`, `googleOffline`, `deleteSafety`, `skipped` (too-large) and
  the Google Drive / chat-memory source rows are part of the pill's input and copy but are not fed
  yet: no closed status for them reaches the renderer today. They join when the M-B5 engine status
  lands (no renderer change beyond mapping).
- `reconnectGoogle` quick action has no handler on the Drive or Settings surfaces yet, so it is not
  offered (wire it with the Google status above).
- Settings passes no `assistantPlan` until server wording v2 lands.
- Mobile parity (`atum-mobile-client` String Catalog) is a separate slice.
- The Chromium geometry proof (`scripts/titlebar-geometry-proof.mjs`) was not re-run; the jsdom
  contract test covers the CSS contract it relies on.

## Verification

- `npm run typecheck` (boundary + renderer + consumer-browser + electron) — pass.
- `vitest --project electron shared/matrix-google-boundary-copy.test.ts` — 16/16 (key + placeholder
  parity, no `!`/`！`, no "please", curly quotes, jargon, retired names, Vietnamese glossary and
  leaked English UI words, brand-only exact-match whitelist, helpers).
- `vitest --project ui` on every `drive*`, `settings*`, `first-run*`, `google*`, `model-picker`,
  `vietnamese-copy-guard` suite + `src/app/connections/` — 44 files, 883 tests pass; plus
  `app.test.tsx` / settings sheet / playground — 563 pass.
- ESLint: 0 errors on changed files; Prettier applied to the new files.
