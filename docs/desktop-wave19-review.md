# Desktop Wave 19 review — 2026-12-29

Review of `8d51dbd338..e799af448a` on `feat/desktop-wave19-preload-sdk-and-1mb-eager`, desktop 0.20.101.

- A cold room before the chat-memory import reproduced React error 185 in the production renderer. The external store now exposes its stable state snapshot. The active room and account generation fence stale callbacks. Run `chat-memory-hooks-lazy.test.ts` in isolation: the main app suite imports the memory store before rendering.
- Keep one trigger mounted while loading a tooltip. Attach Radix to that element so keyboard focus, refs and the click following pointerdown survive. Composer loading has a separate busy flag so it cannot release an edit's pending re-ask. A failed action import restores the text and surfaces a send failure.
- Read closed IPC records through own data descriptors. Inherited `unblockAllAssistants` previously broadened a single-assistant request. Stop directory claims when the originating backfill retires.
- Detach staged device artifacts before removal, reject redirected directories, and recheck the workspace generation after creating the archive. Only a missing credential file counts as an already-cleared account.

Focused checks reproduced the cold crash, inherited permission, first-focus and redirected-directory cases, then passed with the fixes. The Chromium check used a local production build and synthetic room snapshots. The split transport, first virtualized commit and late growth are covered separately by the #454 tests listed in `desktop-chat-switch-flash-1227.md`. No release or deployment was performed.

The wider UI run caught a missing tooltip trigger marker and a race in the app recipient tests. Keep the trigger marker on the stable slot and await the lazy selector before choosing a recipient. An offscreen Electron run with alternating 8/40 ms delivery applied 25 updates without drops; 24 switches after startup had no blank or short frames. An initial layout sample before the first switch was short in two cold runs.

Baseline checks at `8d51dbd338` reproduced the two macOS temporary-directory control failures and the missing `react-router-dom` dependency in the third-party notices check. The controls pass after the same `prewarmDarwinUserTemporaryDirectory()` used by desktop startup. Bundle measurements use the existing shared dependencies (Vite 8.3.5, Rolldown 1.2.15); repeat them with the locked versions before packaging.
