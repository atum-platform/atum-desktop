# App view downloads (Stage A4-S3, 2026-12-09)

Integrated app views (the `WebContentsView`s `electron/app-view/controller.ts` owns) can now save
a file the person asked for. Before this slice every app-view download was refused
unconditionally. Browser tabs already downloaded (FR27); app views now follow the same pipeline
behind a stricter gate.

## What a download must prove

`handleDownload` (the session's `will-download` listener) is fail-closed. It calls
`event.preventDefault()` unless **every** check passes:

1. **Host and controller state.** Main supplied `deps.downloads`; the item and its source
   `webContents` exist and are live; the controller is not disposed; the partition is not denied
   (`owned.deny`) or blocked (revocation or binding reset in progress).
2. **A live, eligible view.** The source guest maps (`guestIds`) to a record of this exact
   partition that is current (`isCurrent`: account, generation, partition epoch), attached,
   visible, not obstructed by a renderer overlay, has a committed document and is `ready`.
   Launching, failed, hidden, detached, closing, revoked and stale views are refused.
3. **The person's own input, native activation and top-frame provenance.** A primary `mouseDown`
   (`before-mouse-event`) or a non-repeat `Enter`/`Space` activation key without `meta`/`control`/`alt`
   (`before-input-event`) on that guest while it was shown, within `APP_VIEW_DOWNLOAD_GESTURE_MS`
   (5 s), on the same document and intent — plus Chromium's native `item.hasUserGesture() === true`,
   the live top `frame === webContents.mainFrame` (`!detached`, `parent == null`, `frame.origin`
   matching `record.webOrigin`), and `item.getInitiatorOrigin()` matching `record.webOrigin`. Edit
   context menus, modifier-only keys, typing, shortcut chords, subframes and opaque origins never
   authorize a download. One gesture authorizes at most one download attempt, and the gesture is
   cleared when the view hides, detaches, is obstructed, commits a new document, reloads,
   relaunches or closes.
   *(Chromium architecture boundary: Blink derives `DownloadItem.hasUserGesture()` from the top
   frame's transient user activation so ordinary SPA `<button onClick>` downloads work; the
   explicit OS Save dialog — with zero silent `setSavePath` writes — remains the final human
   confirmation gate before any byte reaches disk.)*
4. **The whole redirect chain is the view's own origin.** `appViewDownloadChainAllowed`: a
   non-empty `getURLChain()` in which every hop is `https:`, carries no credentials and matches
   `record.webOrigin` (scheme, host and port). `data:`, `blob:`, `http:`, `file:`, `about:`,
   `javascript:`, subdomains, other ports and declared `connect` origins are refused. Connect
   origins are data channels, never file sources. `getURL()` must equal the chain's last hop.
5. **The per-partition cap.** At most `APP_VIEW_MAX_DOWNLOADS` (3) in flight per partition. A
   fourth is refused with `download_busy`.

## What happens to an accepted download

- `item.setSaveDialogOptions({ defaultPath: <Downloads>/<safe name> })` is the only call that
  shapes the save. The controller never calls `setSavePath` (`DownloadItemLike` does not even
  expose it), so the native save panel always asks where to save. It never opens the file
  afterwards. Electron's standard pipeline keeps macOS quarantine and provenance attributes.
- The suggested name comes from `safeDownloadName` (`electron/download-name.ts`), which browser
  tabs now share through `consumerBrowserDownloadName`. It keeps only the last path segment
  (either separator), removes bidi, isolate and zero-width format characters (so
  `invoice\u202Efdp.exe` shows its real extension), replaces C0/DEL/C1 controls and `:` with
  `_`, strips leading and trailing dots/whitespace, prefixes Windows reserved device names
  (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`), bounds the name to 200 UTF-8 bytes
  without splitting code points, and falls back to `download`.
- On `done`: `completed` with a non-empty chosen path calls `deps.downloads.finished(path)` (the
  Dock bounce on macOS) only while the view is still `ready`, matches the captured document guard
  (`{account, generation, app, attachment, intent, document}`), and the partition is not denied.
  `interrupted` sends `download_failed`. A cancelled save panel is silent.

## Teardown

Downloads are tracked per `{accountKey, partition, viewId, documentGuard}` in one map. An entry
leaves the map exactly once, so counts cannot drift or underflow. In-flight items are cancelled
synchronously, before any await, by route supersession (`startNavigate`), in-place `reload`,
entering an error state (`emit` with `status === 'error'`), `destroyRecord` (close, supersede,
crash), `recreateForNewBinding`, `clearPartition` (and so the cold-start sweep), `revokeApp`,
`revokeAccount` and `dispose`. A `done` that arrives after a forced cancel or document change is
ignored, so a revoked, failed or superseded view never reports a finished file or error notice.

## Renderer notice

Outcomes reach the host as `AppViewState` messages with a `notice` field
(`'download_refused' | 'download_busy' | 'download_failed'`, see `shared/app-view/ipc.ts`). They
carry `viewId`, the current `status` and the notice, and no URL, path or file name. A notice is
sent only for a view that is still current. `AtumAppView` treats a notice message as a one-off:
it changes neither the phase nor the navigation state. It shows the existing
`t.atum.browser.downloadRefused` / `downloadBusy` / `downloadFailed` copy in a line above the
native view's host (like the slow-page line), so the native view shrinks beneath it and is never
covered. The line clears itself after 6 s (`APP_VIEW_DOWNLOAD_NOTICE_MS`), can be dismissed
(`t.notifications.dismiss`), and gives way to any failure state. No copy keys were added.

## Wiring

`electron/matrix/main.ts` passes `downloads` to `createAppViewController` exactly as the Matrix
consumer browser does: `directory: () => app.getPath('downloads')`, and a Dock
`downloadFinished` bounce on macOS.

## Unchanged on purpose

- Permission check and request handlers stay deny-all, so script clipboard writes stay off.
  Native context-menu Cut, Copy and Paste are unchanged.
- Chat links still open apps only through explicit typed `route` CTAs (T6).
- The closed request filter and the pinned-address CONNECT egress are untouched (T3).
- The A4-S2D contracts are intact: `openRouteWithoutSession`, one visible view, telemetry and
  binding fences.

## Verification

- `npm --prefix apps/desktop run typecheck`
- `npx vitest run electron/app-view/downloads.test.ts` (accepted path, every refusal class,
  gesture lifecycle, cap, filename sanitization, synchronous cancellation on every teardown
  path, notice payload leakage) plus the existing app-view, telemetry, host-composition, panel,
  panel-chrome and Matrix app suites, and the new notice cases in
  `src/app/atum/app-view.test.tsx`.
- Mutation spot-checks: disabling the gesture gate, the chain check, the cap, the hide-time
  gesture clear, the per-view cancel, the binding-reset cancel or the post-cancel `done` guard
  each fails at least one test.

## Follow-ups (not in this slice)

- A trusted, visible, user-gesture top-frame clipboard write remains unevaluated. Native
  context-menu Copy and Paste cover today's need.
- `blob:` downloads (client-generated files) stay refused until a page can prove the blob came
  from its own origin.
