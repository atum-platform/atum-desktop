# Desktop performance experiment

The experiment starts from desktop 0.20.58 at `8d2658b5`. The objective covers Atum Desktop, the companion atum-work runtime and its Desktop integration, and the first signup through a usable assistant and connected services. Use Codex only, keep changes on experimental branches, target a reliable signup happy path and a measured 3× speedup, and retain only changes with equal or better UI, UX and functionality. The experiment also removes dead code and unwanted duplicates after tracing production, tooling, test and shared-workspace usage. Measurements below use disposable fixtures on macOS. They establish costs for these operations. The first startup measurement covers renderer navigation with a local authenticated-room fixture. Production sync and long-session memory require separate evidence.

## Dependency audit

| Area | Existing implementation | Decision |
| --- | --- | --- |
| Photos and message links | Three byte-to-string loops in the avatar, thumbnail and photo preview paths. A fourth implementation maintained a Base64URL alphabet and bit packing in the shared message-link parser. | Use the pinned Matrix SDK codecs. The standalone codec module lets the renderer and preload use the same implementation without importing the whole client. Continue validating media type, link alphabet, canonical encoding and identifier schema at the Atum boundary. [Upstream implementation](https://github.com/matrix-org/matrix-js-sdk/blob/develop/src/base64.ts) |
| Chat read receipts | The selected-room projection scanned joined members and called the SDK for each outgoing message. The SDK event cache combines synthesized and real receipts. | Read each joined member's real public receipt once per projection that has outgoing messages. Index it by event ID for that synchronous projection. Preserve sender exclusion, thread isolation, event eligibility, receipt ordering, and refresh on the next snapshot. [Upstream receipt model](https://github.com/matrix-org/matrix-js-sdk/blob/develop/src/models/read-receipt.ts) |
| Flat timelines | The adapter in `src/matrix/threads.ts` indexed all live event IDs to merge compatibility replies even when the SDK exposed zero threads. | Return the already-filtered SDK events directly when the thread list is empty. Keep the merge for rooms with loaded threads and preserve SDK event order. |
| Drive labels | `middleTruncateDriveName` constructed an ICU segmenter and materialized every grapheme for each filename. | Return a name directly when its UTF-16 length fits. A grapheme cannot be shorter than one code unit. Reuse the native segmenter for remaining names and preserve the existing fallback and truncation. |
| Drive rows | `MatrixDriveBrowser` renders a Radix context menu per item. The repository already uses TanStack Virtual in its session sidebar. | The grid benchmark below measures the remaining interaction cost. A virtualization experiment needs checks for keyboard navigation, groups, right-click selection, screen-reader focus, and scrolling to off-screen items. [Radix Context Menu](https://www.radix-ui.com/primitives/docs/components/context-menu) · [TanStack Virtual](https://tanstack.com/virtual/latest/docs/introduction) |
| Startup | The built Matrix entry is approximately 8.4 MiB uncompressed. Its source map includes xterm, CodeMirror and ProseMirror. Mermaid fences already load lazily. Vite configuration documents a previous minification failure that caused a black window. | Measure window creation through usable chat and first use of each editor before moving module boundaries. Bundled bytes alone cannot establish a launch-time gain. See `vite.config.ts`, `src/matrix/terminal.tsx` and `src/components/assistant-ui/embeds/registry.tsx`. |

## Measurements

| Operation | Baseline median | Candidate median | Scope |
| --- | ---: | ---: | --- |
| Select a loaded Matrix room | 7.23 ms | 0.61 ms | Real SDK room, 200 messages, half outgoing, 200 readers on the latest message. Command through snapshot publication in the test fixture. |
| Format 1,000 Drive icon labels | 8.79 ms | 0.42 ms | Node 24. Every tenth filename needs truncation at 22 graphemes. All output strings compared equal. |
| Change selection in a 200-file Drive icon grid | 8.4 ms | 6.4 ms | Chromium 158, production React, synchronous render and layout read. Identical final DOM including accessibility attributes. |
| Encode a 1 MiB prepared photo for preview | 20.8 ms | 0.1 ms | Chromium 158, identical complete data URLs. Measures encoding alone. The candidate is near the browser timer resolution. |

The command and filename benchmarks use 5 warm-ups and 30 measured iterations. Browser samples use 5 warm-ups and 20 measured iterations with synthetic input and no service traffic. An independent browser run measured 10.5 to 7.9 ms for selection and 26.7 to 0.1 ms for photo encoding. Device speed, receipt distribution and folder contents affect the results.

Run the retained room benchmark from the desktop workspace:

```sh
ATUM_BENCH_ROOM=1 ../../node_modules/.bin/vitest run --project ui src/matrix/sdk-conversations.test.ts -t 'benchmarks selected'
```

## Reliability and verification

A deferred avatar body read reproduced a stale result when its SDK session ended between receipt of HTTP headers and completion of the body read. The shared download now rechecks session liveness before encoding or caching the body. The regression test failed before the fix and passed afterward.

The desktop typecheck, canonical unsigned build and 266 tests across ten focused files passed during the experiment. The browser fixture exercised selection and photo preparation separately from the SDK command benchmark. Installed-client acceptance, release signing and deployment are outside this branch experiment.


## Chat renderer startup

The canonical chat build now uses Vite's esbuild minifier on the split JavaScript output. Existing hidden source maps and the original stylesheet are preserved. The shared default for the pages and pet renderers still applies. No new runtime or build dependency was needed.

Against the experimental parent `943d90eb`, the ten JavaScript files referenced by the chat page's script and module-preload tags fell from 11,855,944 to 6,752,453 bytes. In nine alternating fresh-profile Chromium launches per build, median renderer navigation to a visible conversation and writable composer fell from **378.7 to 334.3 ms** (44.4 ms, 11.7%). The OS file cache was warm. Both versions loaded a deterministic in-memory snapshot, with network requests blocked. The clock begins when renderer navigation starts and ends after the composer and transcript appear and two animation frame callbacks have run.

Each launch then rendered a JavaScript code fence, verified Shiki's highlighted tokens and accepted a typed draft. Separate 1100 × 800 screenshots after the draft and code fence rendered were pixel-identical. This covers the previously documented black-window failure in generated code. Main-process initialization, account restoration and real server latency are outside this measurement.

With Playwright Chromium installed, run from the repository root:

```sh
node apps/desktop/scripts/bench-matrix-startup.mjs /path/to/baseline/dist-matrix apps/desktop/dist-matrix
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. A single build directory runs the same functional check and reports its own timings.

A build from before [Opening straight to a usable chat](#opening-straight-to-a-usable-chat) paints the conversation while the launch gate still holds the shell `inert`. Its gate lifts once the lazy startup screen has loaded, and the app then focuses the composer. Playwright's `fill` does not check `inert`, so typing before that point loses the text. The runner now waits for the app to focus the composer before it types. The launch timing is still taken when the conversation and composer first appear, so it does not include the time until the composer accepts typing.

The canonical build's renderer branding check and 11 focused branding, composition and source-map tests passed. A separate 200-message fixture took about 199 ms median to paint a single updated tail message across 30 cloned snapshots, making transcript refresh the next profiling target.

## Painting a changed message

The baseline for this comparison is `76ec267a`. A CPU profile of a 200-message conversation showed repeated ICU formatter construction in the bubble clock and its tooltip. Each room or thread now shares three native formatters for the current locale and device time zone. The bubble reuses its short clock in the tooltip. React can skip an unchanged timestamp subtree while Radix continues to handle tooltip focus and hover.

The renderer benchmark delivers a freshly cloned snapshot, changes only the last message, and measures to two animation frames after its text arrives in the DOM. Across three alternating runs of 30 updates per build, median latency fell from **249.2 to 198.1 ms** and the 90th percentile from **327.7 to 281.9 ms**. Run medians varied with host load (221–277 ms baseline, 182–274 ms candidate). The remaining paint time is noticeable; these timings describe a full transcript refresh in a browser fixture.

Run the same fixture from the repository root:

```sh
node apps/desktop/scripts/bench-matrix-startup.mjs --timeline /path/to/baseline/dist-matrix apps/desktop/dist-matrix
```

Both builds updated the displayed clock when Chromium switched from New York to Ho Chi Minh City and when the account language switched from English to Vietnamese. The focused tooltip displayed the full expected local date and time. Screenshots of the updated conversation matched pixel for pixel. The canonical build and 62 focused UI tests passed.

A separate 300-update candidate run kept one document, 5,272 DOM nodes and 2,028 JavaScript event listeners throughout. After forced garbage collection, JS heap usage was 78.0 MB initially, 85.5 MB at update 50 and 86.1 MB at update 300. This short single-room run does not establish long-session process memory usage.

## Composer and transcript ownership

Against `be350305`, the Matrix composer stops mapping every message into a second assistant-ui thread. It uses the native composer with an empty history. Matrix still supplies the selected room, reply and edit targets, attachment context, mentions and send destination. The displayed room and thread panel each keep their own transcript. Both pass a stable conversion function to assistant-ui, whose native external-store runtime resets its converter cache when that function changes. Each display row subscribes once to its projected metadata, including its read state, grouping and reply context.

In three alternating browser runs per build, each fresh 200-message chat received 20 identical snapshots, 20 last-message edits and 20 typed characters. The median of the run medians was 148 to 134 ms from edit to displayed frame, and 148 to 136 ms to settle after an identical delivery. Typing remained at 33 ms to the measured frame. Chromium renderer task time per character fell from 16.5 to 12.2 ms. Post-GC JavaScript heap fell from 86.3 to 78.8 MB. Timings include the two animation frames used by the fixture. Heap measurements cover the renderer after this sequence.

The retained `--timeline` check also presses Arrow Up, edits the last outgoing event by its original ID, and sends a fresh message to the same room. Keyboard focus, localized timestamps, and the final conversation screenshot were checked against the parent build. Redundant full-snapshot delivery remains expensive even after removing the duplicate composer history.

## Large chat rosters

The SDK previously scanned every entry in the account's `m.direct` event for every roster room, both for its direct-chat flag and for its timeline presentation. A snapshot now builds one set of listed room IDs from the SDK event. The room view and thread classifier share that lookup. Room previews, unread indicators and invitation filtering use one ignored-user set. Every new snapshot reads current account data. Standalone commands still consult the SDK at execution time. Membership checks and the distinction between a room's direct-chat hint and a private chat with at most two members still apply.

Against `b13242f7`, three alternating comparisons used real SDK rooms, each with a create event, a loaded message and a separate direct-chat entry. Each measurement covers a room-selection command through publication of the full snapshot. Numbers are medians of three run medians, each with three warm-ups and nine measured selections.

| Direct-chat entries | Parent | Experiment |
| ---: | ---: | ---: |
| 10 | 0.26 ms | 0.24 ms |
| 100 | 1.41 ms | 0.99 ms |
| 500 | 10.03 ms | 4.48 ms |
| 1,000 | 25.95 ms | 7.13 ms |

In the renderer, a closed roster context menu used to calculate pin limits, reporting eligibility and other actions for every row. Some of these checks sorted the full roster. The existing Radix portal now mounts those calculations when it shows the menu. Optimistic pin, mute and unread state stays with the row between openings.

In a separate built Chromium fixture, changing the last room's name in a 500-row roster took **81.5 ms before and 37.9 ms after**, measured from snapshot publication through two animation frames following the DOM change. Both builds ran three times in alternating order, eight updates per run. The open-menu screenshot matched pixel for pixel; Shift-F10 opened it and Escape restored row focus. An integration test verifies that unpinning elsewhere while the menu is open reenables the pin action. A real SDK thread fixture also verifies that adding and clearing a direct-chat entry changes both the room classification and the reply shown in its preview.

From the desktop workspace:

```sh
ATUM_BENCH_ROSTER=1 ../../node_modules/.bin/vitest run --project ui src/matrix/sdk-conversations.test.ts -t 'measures roster'
node scripts/bench-matrix-startup.mjs --roster /path/to/baseline/dist-matrix dist-matrix
```

## Drive directory reads and list selection

Against `70888387`, rereading a warm local directory of 500 real files fell from **21.1 to 6.0 ms** on macOS. This is the median of three alternating run medians, each with three warm-ups and fifteen timed reads. The test checks every row, its order and its opaque handle on each read. Main now reads metadata in batches of 16, matches prior handles by path, device and inode, and applies the latest engine exclusion facts together before publication. Each scan keeps the existing root and child checks, listing cap and partial-listing behavior.

A separate production Chromium fixture opens Drive from the chat rail and displays 500 files and folders with different sizes and timestamps. Median opening time was **214.2 to 176.3 ms** over three alternating launches per build. Changing the selected row took **66.3 to 34.0 ms** across 45 measured selections per build, including two animation frames. The renderer reuses its sorted listing and native date and number formatters. Drive, the consumer file browser, Google write cards and chat attachments share the localized unit formatter; their existing byte scales, precision and fallback behavior remain distinct. All 500 size and date labels matched reference output after locale and time-zone changes, and the final screenshots matched pixel for pixel.

The concurrent-open regression used a real temporary file and a deferred native opener. A directory read could publish the temporary Work open handle and then lose it when Work finished. Work now passes the revalidated file directly to the native opener, and only the directory publisher owns listing handles. The new test failed on the parent and passed after the change.

The old Drive availability hook and its private tests had no runtime or tooling consumers. The current app always offers Drive and tests its unavailable and recovery pages. Removed the unused hook, the constant-true navigation branches, the test-only Recents sorter and the status wrapper that only indexed the copy table. The Recents test continues to assert order and preview through the actual view. The focused native and UI suites passed 604 tests, and the application shell passed 22 additional Drive cases.

From the desktop workspace:

```sh
ATUM_BENCH_DRIVE_LIST=1 ../../node_modules/.bin/vitest run --project electron electron/matrix/drive.test.ts -t 'measures a warm'
node scripts/bench-matrix-startup.mjs --drive-list /path/to/baseline/dist-matrix dist-matrix
```

## Dead code and duplicate workspace declarations

The repository's `legacy-dependency-closure.mjs` identified one retained legacy Electron module outside its conservative source closure. A separate repository-wide search found the restart timing parser used only by its own test, and no caller for its host diagnostics function. Removed `electron/update-timing.ts` and that test. The live updater continues to log restart phases in its own main-process path. The closure scan now reports zero candidates within its legacy Electron scope; it does not cover all unused declarations in the repository.

Removed two repeated model-client workspace declarations from the package manifest and synchronized lockfile metadata. npm enumerated the same nine workspaces before and after, and a structural comparison verified every locked package and dependency edge stayed the same.

The inventory now follows the SDK window's generated JavaScript back to its TypeScript entry. It also records unresolved relative imports per import, even when an earlier import in the file resolved. Comparing to the canonical SDK bundle's source map found 183 local compiled sources. The old product closure missed 70 of them; the corrected closure contains all 183.

## Retired Matrix presentation code

Starting from `6cd35aa3`, checked modules outside the corrected Matrix build graph against references in other workspaces, fixtures, generated catalogs and design tests. Removed the disconnected agent-content dialog and summary, the old alias settings screen, the unused cloud enrollment error mapper and a pet-engine re-export shim. The mobile design contract consumes the agent-content copy table, and the native importer still uses the shared content types. Both remain available.

The live profile and assistant card use `MatrixHandleEditor`. Its tests now exercise the editor directly, retaining the checks for personal and assistant handle edits, confirmation, pending-intent recovery and late replies after switching targets or accounts. The pet tests now import the shared engine directly.

The canonical build and desktop typecheck passed. Fifteen focused suites passed 1,028 tests. The chat entry matched the parent bundle byte-for-byte after substituting the stylesheet filename. The stylesheet diff removed two utility rules formerly detected in the retired sources; neither class occurs in any emitted JavaScript entry or chunk. Screenshots of the built conversation fixture matched after locale and time-zone changes. This cleanup reduces maintenance surface; there is no measured runtime speedup attributed to it.

## Chat compiler trial and closed overlays

Against `90312d54`, tried the web workspace's pinned React Compiler and Rolldown Babel plugin on the Matrix event bubble alone. The compiler initially bailed on an optional-chain comparison inside a ternary. Naming the comparison separately allowed compilation. Across three alternating runs, edited-message paint was 144.7 ms on the baseline and 149.3 ms with the compiler (median of run medians). Retained renderer JS heap increased from 78.8 to 79.8 MB. The compiler configuration and workaround were discarded.

The retained change mounts each row's delete/report dialog on first request and keeps it mounted after closing so Radix can manage the exit and focus lifecycle. The quick-reaction buttons and ownership lookup now live inside the popover content, which Radix mounts on demand. The two copies of the received-message options menu were consolidated, retaining the check that permits reporting only another sender.

The standard `--timeline` fixture measured 90 changed-message updates per build. Median latency went from 144.7 to 138.6 ms; the 90th percentile went from 165.8 to 163.9 ms. In a second paired run that included typing and duplicate snapshots, post-GC JavaScript heap fell from 78.8 to 74.5 MB. Both measurements used a 200-message conversation.

The built-renderer comparison opened, cancelled, reopened and confirmed both dialog types against a synthetic bridge, checking exactly one command per confirmed action and matching dialog text and focus targets. An open reaction picker tracked a synced change, rendered a pixel-identical screenshot and sent the expected removal for that event. The report-dialog regression also checks that cancelling a draft reason clears it on reopening. The desktop build, typecheck and 520 focused UI cases passed.

## Cumulative renderer comparison

Built the experiment's original renderer from the committed `8d2658b5` source archive, using its own Vite configuration and the same installed dependency tree as the experiment. The current benchmark drove both outputs with the same local bridge fixtures. Each row below measures the complete interaction independently. Ratios are calculated directly from these paired builds.

| Renderer interaction | Original median | Current median | Speedup |
| --- | ---: | ---: | ---: |
| Navigation to usable chat | 385.2 ms | 341.3 ms | 1.13× |
| Paint an edit in a 200-message chat | 204.3 ms | 136.4 ms | 1.50× |
| Paint an update in a 500-chat roster | 78.6 ms | 33.9 ms | 2.32× |
| Open a 500-entry Drive list from chat | 219.8 ms | 174.0 ms | 1.26× |
| Select a file in that list | 53.2 ms | 33.9 ms | 1.57× |

The nine-launch startup run and three-run interaction comparisons include the browser and render frame boundaries described above. They exclude the Electron main process, remote services and real-account restoration. None of these end-to-end renderer medians reached 10×. Timeline updates still consumed the most time among measured interactions after startup and opening Drive.

## Renderer regression sweep and assistant-ui repository adapter

The full renderer suite on `742e02cf` completed all 941 files, including the separately scheduled device-approval integration. It passed 12,272 cases. The three skipped cases were two opt-in timing fixtures and a jsdom tooltip-focus case.

The retained desktop chat view uses an adapter for branchable assistant-ui repositories. Its implementation repeated native capability calculation, adapter state updates, optimistic-message construction and subscriber notifications, including casts to private runtime fields. The pinned assistant-ui core (0.2.19) already performs those operations. The adapter now delegates them to core and keeps a fast clear for a new repository with no messages in common with the previous session. An unchanged repository or an ordinary append avoids the disjoint-history check. An overlap anywhere in the repository leaves reconciliation to core.

A local comparison exercised seven transitions, including a branch change, running state, an optimistic answer, an empty session and a switch to a disjoint transcript. Visible and exported messages agreed across the old adapter, stock core and the reduced adapter. In a separate 500-message switch fixture, the previous adapter and reduced adapter took roughly 0.9 ms each; stock core took about 6 ms. These are runtime-core operations. The canonical Matrix renderer uses the stock array adapter already, so this cleanup carries no Matrix paint-time speedup claim. The adapter shrank from 207 to 80 lines. A retained regression covers overlapping branches and persistence across a pending answer and a session switch.


## Signup, Work discovery and service connections

Desktop stages Work 0.1.26 from companion revision `ba2464110b946e204f0c1ff0e963b92558faa782`. The pinned Work provider implementations distinguish subscription, API-key and custom-endpoint logins. Desktop's Work bridge supplies native observations to the first-run selector, which also requires relay publication, an eligible model and account consent for a cloud assistant. Google account sign-in and consent for Gmail, Calendar and Drive are distinct operations. Mac folder and Messages access follows the native permission state; browser import is explicit.

A reproducible first-run race caused a readiness signal arriving during a slow initial read to reuse the in-flight promise and disappear. The renderer now coalesces overlapping requests into a trailing pass with the latest roster. It reads plan labels, account OpenCode Go status and primary-assistant plans concurrently, and grants from the consent it just read. Account changes discard stale results and pending UI state. The welcome waits for the primary selection to settle or its existing six-second fallback. Secondary assistants can be updated afterward. Existing manual picks, stopped plans and the automatic-pick preference remain inputs to the decision.

Native Work status labeling and relay eligibility share the same subscription-login test. Failed probes, API keys, Bedrock and Claude custom endpoints cannot masquerade as a ready local subscription. A local OpenCode login keeps the Connect action available until an account OpenCode Go connection exists. Other ready, free and disconnected first-run list scenarios rendered pixel-identical comparison images in the isolated component fixture.

Remaining acceptance includes a newly registered account completing a real provider authorization and first provider-backed response, accurate freshness for stale remote-Mac connections, and end-to-end latency through the installed Desktop and Work pair. The companion source is inspected at the pinned revision; this change lands in Desktop's integration and onboarding code.

Verification used the packaged 0.1.26 Work executable with a verified binary digest, a temporary empty home, and loopback pairing. Desktop read the real Work provider inventory, saw Codex in the inventory, and correctly offered no subscription-backed default on that clean home. A separate fixture verified late paid-plan discovery, coalesced notifications, no duplicate consent, and primary-before-secondary selection. The full renderer suite passed 12,279 cases with one existing jsdom tooltip-focus skip. The first-run/Work focused run passed 333 cases before the additional greeting-order and custom-endpoint assertions. The complete installed signup-to-paid-reply journey still needs a disposable authorized provider account. The older full-window playground scenario did not expose the Connections list after orientation in the baseline either; the pixel checks here exercise the real Connections component directly.

### Work reads and first-signup acceptance

The two Desktop consumers of Work provider status (plan usage and local plan availability) now share an in-flight read for the same paired Work process. A later request opens a new ticket, an account or process change discards the old response, and an explicit provider refresh always runs its own probe. That refresh uses the pinned Work API's on-demand workspace option. Desktop needs provider auth, models and usage for this screen. The Work executable and its revision stay at 0.1.26.

| Simultaneous callers | Previous median | Shared read median | Owner requests |
| --- | ---: | ---: | ---: |
| 2 | 13.6 ms | 8.7 ms | 2 → 1 |
| 10 | 45.2 ms | 7.4 ms | 10 → 1 |

Each measurement timed the whole batch on the same packaged Work process with a paired, empty temporary home. Three warm-ups preceded ten timed batches per implementation and concurrency level, alternating order. Every response contained the Codex provider. Ten concurrent callers are a stress case. The two-caller case represents the two consumers overlapping. In a separate single-read experiment, a compact config stream took 7.66 ms versus 7.52 ms for the existing RPC. Desktop retains the existing RPC.

Connect now checks for a sign-in immediately after the provider screen opens. An already-connected plan can complete on the first response, saving the previous fixed three-second wait. An outstanding sign-in keeps its existing polling interval. Switching accounts clears the plan registry, sheet and pending consent work. A superseded provider screen or late consent response cannot replace the current one. First chat and Settings read the same account registry. A plan last seen only on another Mac now names that Mac in the first chat while retaining the account's saved connection.

Google onboarding and the native Desktop connection handler share the same confirmation rule. They accept a confirmed account even when the legacy per-service list is empty. A degraded response leaves Connect available for retry. The older per-service confirmation still works. The first chat uses the existing account consent and first-learning flow.

The full-window playground now models the cloud primary assistant, a reply to the actual welcome seed and the Work selection bridge. Its screenshot runner drives orientation, the greeting and “Choose what to connect” on fresh storage. It checks Claude only, ChatGPT only, both paid, neither, free only, sign-in in progress, a remote last-seen plan, Vietnamese, and Google account confirmation with no legacy sources. All nine scenarios passed in both light and dark mode with network requests disabled. On seven comparable cases per theme, all 14 Connections blocks matched the previous renderer pixel for pixel. Twelve whole windows also matched exactly. In the other two, fewer than 750 of 5,184,000 pixels differed, on icon and panel edges outside the block.

The paid accounts, Google consent and welcome reply in the window runs are fixtures. The Work pairing and provider inventory in the binary test are real. A newly registered account completing live provider authorization and receiving a paid-model reply remains unverified. The measured speedups apply to provider-status reads and removal of the initial polling delay.

For the paid-Claude full-window fixture, the median from renderer navigation through orientation dismissal, the greeting and a visible ready plan was 1,394.3 ms at `7b79d1cb` and 1,393.4 ms on this change, with the same window fixture for both. Each used nine measured fresh profiles after three warm-ups in alternating order. The matching times describe the renderer path with a fixture reply.

To repeat the real binary contract and offline window checks from `apps/desktop`:

```sh
ATUM_WORK_T3_BIN=/path/to/work-runtime/t3 ../../node_modules/.bin/vitest run --project electron electron/work/session/real-t3.integration.test.ts
node scripts/first-run-connections-shots.mjs file:///path/to/built-playground /tmp/atum-first-run-shots /path/to/chromium
```

The complete desktop UI suite passed 12,282 tests, including the ten real-crypto device approval cases, with three skips. The focused Work, Google and first-run run passed 471 cases. Its two opt-in packaged sidecar cases passed separately with the installed resources and a disposable OS home. The packaged test fixture now waits for child exit before deleting its temporary home after an observed teardown race. Desktop typechecking, the production Matrix build and changed-file lint error checks passed.

The first chat has since replaced “Choose what to connect” with an ask that shows ready plans, the account-wide plan consent and Google. The screenshot runner now drives that ask in English and Vietnamese: one, several, remote, free, missing and unread plans, sign-in in progress, Work off or absent, plans turned off, automatic selection off, read-only and earlier Google accounts, a partial Google grant and “Not now”. It also covers a 1180 × 610 window and the 400 × 620 minimum. Each state asserts its copy, controls and fit. Any off-origin web request, popup or page error fails the run. All 23 states passed in light and dark mode on `1f4be1be0`. The accounts and consents are fixtures.

### Real empty-profile signup and concurrent selection

A fresh Electron process on `17657d09` exited before presenting sign-in. During startup, the isolation status checked for pending local turns. The turn scope asked the account for its agent enrollment while signed out, raising `matrix_domain_signed_out`. Both a Matrix-only configuration and a configuration with a domain endpoint reproduced the failure. The scope now returns immediately when there is no signed-in user. For an authenticated cloud agent it still uses the roster identity, and only a configuration with a domain service consults local enrollment. The account's existing enrollment and authorization checks remain in the account layer.

The local Atum signup proof from platform `564af7b36` created a disposable user in `atumplatform.test`. It used the real Matrix Authentication Service and Synapse, the Atum email-registration form, a local mailbox verification code and PKCE. A second browser session signed in and confirmed the same Matrix identity. The built Desktop ran under Electron 44.10.1 with its own profile and a fixture vault. The first-language screen, welcome and email sign-in led to the real callback and a ready Matrix session. Desktop restored the account on restart. A cold login also succeeded after restarting the test services. This realm covers authentication and Matrix sync. It does not host the managed cloud assistant or grant paid-provider access. A separate empty Codex QA profile reported signed out. No paid subscription was purchased.

The renderer now passes the revision it observed during plan discovery to the platform's existing conditional selection write. That saves a second selection read on every automatic relay pick, including an empty selection whose revision is nonzero after an earlier clear. A concurrent manual pick on another device now wins the conflict. The interactive picker retains its existing retry. Each plan snapshot also obtains the owner's bearer once for its four concurrent reads and uses the existing subscription client to validate the consent and facts.

The retained cold-start regression launches the built app, chooses English and waits for the real sign-in screen. It needs a built `dist-matrix` and `ATUM_TEST_ELECTRON` pointing at the matching Electron executable. The real Work fixture also reports a failed executable launch or early process exit directly.

All 737 focused cases passed with the real Electron and pinned Work binaries enabled. The production build, Desktop typecheck and changed-source lint error checks passed. The 18 full-window signup cases passed again and every Connections block was pixel-identical to the preceding checkpoint. The disposable test realm is stopped and its account was retained for the paid-provider acceptance run.

Connecting Google in the first chat now settles the ask before learning closes the welcome. Previously the row moved into the transcript while the ask was still open. It offered “Connect Google” again and then showed the full source list until the next account read. With a 400 ms account read in the window fixture, that lasted about 470 ms from the first wrong frame. Two component tests cover the moved row and fail on the previous source.

### Allowing the plans picks one

The automatic pick never grants consent. On an untouched account it looks once, finds none and leaves Atum's own model. Settings asks it to look again after a consent change, but Allow in the first chat did not. The native consent write only refreshes the pickers, so the plan stayed unused until something else caused another pass, such as a plan status change or the window regaining focus. A confirmed Allow now makes the same request as Settings. The pick reads the account consent, plan status, current selection and hand picks again before it writes. A failed or refused write, Not now, or an account change makes no request.

Component tests run the real hook beside the first chat. They cover one selection after Allow and none for a hand pick, another device's selection, a disconnected plan, an unread plan status, a revoke before the read, and automatic selection turned off. A plan that reconnects is then selected once. The screenshot runner asserts the selection in every state that allows plans. It also asserts that a ready plan's tick stays beside its label, which previously wrapped below it at the 400 px minimum width.

### Opening straight to a usable chat

An account whose chats were already usable, as on a reload, was painted behind an `inert` shell until the lazy startup screen loaded and reported that there was nothing to show. The chat looked ready but ignored typing. The window now applies the startup screen's own predicates when the account's first snapshot arrives. A ready account opens directly and the composer takes focus as it mounts. Connecting, an account step, a required recovery key and an unreachable account still go through the launch. Until that screen loads, its own night background covers the inert shell.

In seven alternating Chromium launches per build on a development Mac, the median time from navigation to a focused, usable composer fell from 664 to 194 ms. The chat was painted at 193 and 194 ms. Text typed about 150 ms after the chat appeared was lost in every original launch and kept in every changed one. A connecting account showed an uncovered inert chat for 454 ms before and for at most one frame after. The changed build was the existing `1f4be1be0` output with the same edits made to its unminified chunks. A canonical build and the installed app remain to be checked.

### Time to the first welcome

The chat now waits for the dependency that can change its first reply. A ready local assistant can accept the greeting immediately. A starting local assistant gets the readiness window. A cloud assistant waits for automatic model selection when the Work bridge is available and the setting is on. Turning that setting off releases a waiting greeting. The existing six-second fallback still applies to a slow selection or startup.

| Built-window case | Welcome request, before → after | Visible welcome action, before → after |
| --- | ---: | ---: |
| Work bridge unavailable | 6,361 → 342 ms | 6,412 → 540 ms |
| Automatic selection off, paid plan available | 6,345 → 334 ms | 6,810 → 539 ms |
| Automatic selection on, paid Claude plan selected | 422 → 417 ms | 636 → 578 ms |

Measurements compare `f29335cd` with this change. Each cell is the median of three fresh Chromium profiles per build, with alternating launch order. Time starts at renderer navigation. The harness records the welcome request's local marker, dismisses orientation and observes the first visible “Choose what to connect” action. Both builds used the same deterministic assistant reply. The paid fixture selected Claude Sonnet in every enabled run. Live model and network response times are outside these measurements.

The signed-in language provider now initializes from the first-language choice or the saved account preference. This matters for an immediate welcome: the previous first frame could send a Vietnamese request before applying an English account preference. The greeting sender also keeps one record of overlapping attempts. A late failure cannot erase a successful retry, and a remount after failure leaves the next attempt to the existing retry controls. Coverage includes immediate, delayed, failed, overlapping and explicit sends. The full-window screenshot runner now includes the disabled and unavailable cases in both themes.

The pinned Work executable also distinguishes a stored ChatGPT login from the endpoint actually receiving Codex requests. In a disposable home, a deterministic Codex CLI fixture reported the same Plus account and model on two routes. Through the real Work 0.1.26 owner socket, the native route yielded a ready plan and selected Sol. The custom route carried Work's endpoint marker. Desktop now excludes it from plan discovery and automatic selection. A fresh local disconnection also overrides an older connected fact for that same Mac during account synchronization. A second Mac that still serves the plan keeps its own models. These checks exercised provider classification and did not perform paid inference.

The full renderer suite passed 12,287 tests with three skips. The native Work, relay and cold-start checks passed 100 tests, including the packaged Work runtime and built Electron window. Typechecking, changed-source lint error checks and the production build passed. All 22 full-window cases passed. The 18 Connections blocks with reference screenshots remained pixel-identical.

### Live subscription reply and embedded Work readback

An isolated QA profile authorized an existing paid ChatGPT subscription on the provider's device sign-in page. Packaged Work 0.1.26 reported the native plan as ready. Desktop's subscription selector chose `gpt-6.2-sol` from the returned models. One Work thread completed the test prompt with the exact reply “Atum QA welcome received.” Dispatch through the native thread command took 8.06 seconds in this single run.

After restarting Work with the same thread database, Desktop's Electron guest adapter paired a new owner view, loaded the QA project in its account partition, and displayed the saved reply. Readback issued no additional model request. This proves the paid Work turn and the embedded guest readback. The earlier MAS signup and Desktop login ran in a separate test realm. A first message dispatched from Desktop chat through the managed cloud assistant still requires that backend to be connected to the QA realm.

The managed controller's greeting handler was checked separately at platform revision `1dc68121e` using the bundled Hermes interpreter and an isolated home. All five first-greeting cases passed. They cover the selected Work model, an offline Work provider, an account without a plan, prompt language and duplicate suppression. The downstream providers in those cases are test fixtures. The documented hosted first-turn harness requires a separate synthetic realm with the controller, device authority and sandbox runtime. Its authentication and Matrix hostnames did not resolve, and the designated QA executor was absent in the documented region at the time of the check. A live newly registered Desktop user receiving a managed first-chat reply remains unverified.

### Public signup canary

One dedicated production account completed the public email registration flow, including the human challenge and mailbox verification. The original native callback expired during the challenge, and the experimental build signed in to the same account with a fresh callback. The production run exposed two Desktop defects. With neither a conversation-home override nor an account scope, the comparison could evaluate true and then read the revision of a missing override. After sign-in, the authoritative cloud roster identified the primary assistant but there was no local assistant session, so the welcome eligibility check stayed unknown. Desktop now checks for an override before reading it and uses the explicitly default cloud roster identity as the chat fallback. Existing dialogue, another assistant and unknown local identities retain their earlier eligibility rules.

On the corrected build the account reached Matrix sync, joined its primary cloud assistant room, marked the welcome open, and posted the automatic request and its timed retry. Both owner events appeared in the room. During observation there was no assistant-authored reply and the window reached its quiet recovery state. A production read-only transaction confirmed the test agent record existed, with zero Hermes runtime rows, zero placements and zero cloud enrollments for it. A separate read-only check found zero enabled Hermes placement hosts. The client displayed Ready during this interval despite the absent placement. The previously verified paid Work reply remains a separate result.

All 594 focused tests, Desktop typechecking, changed-file lint error checks and the production build passed. Support deletion was requested for this single test account. The public deletion service returned 503 before signup, so deletion completion needs support confirmation. The private test mailbox and its infrastructure were removed; no EC2 instance was started.

### Production signup preparation rollout

The existing production executor was healthy and running six Hermes containers. Its host registration matched the database, and its live image matched the configured image. The trusted chat host now runs the automatic rate-limit preparation service and timer. Its new database login inherits the preparer group; the effective Atum schema grants cover only the plan and receipt functions. The service successfully read the queue using verified TLS. The registrar authenticated to the expected MAS issuer, exercised a transient Synapse admin session, and completed revocation and deactivation. The initial queue was empty. The timer fired successfully, and its database and registrar credential files were verified root-owned with mode 0600. This verified readiness of the service; no real agent was queued in that check.

Placement remained closed. The deployed signup finalizer requires both a verified rate-limit receipt and a sealed payer model key. The live billing runner selects running Hermes runtimes; the separate preparing-placement worker was absent. Probing the deployed worker's queue query under the actual billing login returned PostgreSQL permission error 42501. That login also lacks execute permission on the signup claim and finish functions. Opening the first slot in this state would leave a new assistant waiting for its key. A gateway-side signup worker with a scoped queue and admission interface is the remaining rollout dependency.

### Gateway signup preparation and admission rehearsal

The existing gateway now has a one-shot signup worker. It uses the deployed billing service's provider-key management, custody and spending limits. The billing login can request one eligible placement from the experiment's time window and finish that placement. It cannot read the raw placement table or call the underlying session-claim function. A check using the live billing login returned an empty queue and rejected an unrelated agent. The worker exited successfully and its timer was stopped.

A production transaction exercised the placement configuration and rolled back before publishing a slot. A separate read found zero enabled placement hosts, zero canary windows, zero canary schedules and zero preparing placements. These checks exercised the empty-queue and cleanup paths. A new owner on this host reserves 20 GB of storage. Using its existing root disk would push usage above the production 80% alert, so the rehearsal did not allocate an owner volume or start a seventh runtime. The managed first reply still needs a live test.

### Live signup with one reserved placement

A fresh disposable account completed the human challenge and email verification in the T3 browser. The native callback signed it into the experimental Desktop. Desktop synchronized and posted the welcome request. The platform granted this account one placement using its normal allocator, with public admission closed before the transaction committed. The registrar verified the assistant and the authentication service created its device session. The room alias was absent on the public Matrix service, the placement had no saved room or sealed session, and the assistant did not reply. The key worker had no eligible item. No provider key, inference, EC2 instance or owner disk was allocated.

The platform room adapter sends its Matrix client calls to the admin origin. A regression test with distinct client and admin origins reproduced the incorrect destination. A private platform patch uses the existing trusted Matrix client origin for room operations and preserves the existing access-header rule for deployments sharing an origin. Both regression cases failed before the patch. All 41 transport checks and 51 signup checks passed afterward. The patch was tested against a source snapshot. Production still requires the platform change and a fresh signup-to-reply check.

The QA placement, admission configuration and expiry job were removed. The assistant session was revoked and verified. Both isolated native profiles had their grants revoked and were removed. The gateway test worker and timer were inactive, and the final database check found zero enabled test slots or preparing placements. The temporary email infrastructure was removed. The privacy service's mailbox was sent the QA account deletion request. Completion of account deletion is pending.

### Automatic retry while cloud signup is pending

The platform advances a deferred signup on a roster read. Desktop now uses the default assistant's `pending_trust` and `capacity` outcomes to request up to three extra reads at 21-second intervals. The platform gates its own retry at 20 seconds. The previous routine refresh runs every 15 minutes. A terminal outcome stops the extra reads. An omitted outcome cannot start a retry or cancel one already in progress because the next platform instance may have no previous outcome. Sign-out and account replacement invalidate the pending retry. The existing roster reader continues to coalesce overlapping requests.

The 21-second interval was verified with a fake clock. It measures when Desktop retries the roster, before any provisioning or model response time. All 404 focused native tests, Desktop typechecking, changed-file lint, the production build and the real Electron empty-profile sign-in check passed. The platform routing patch remains separate from the Desktop branch, and no new production signup was started for this change.

### Room routing verified against the local Matrix services

The disposable Matrix realm exercised the platform signup helper with real MAS and Synapse. Its placement database calls used an in-memory fixture. With the original room adapter, the helper created a local MAS assistant session and failed before reaching Synapse. With the routing patch, it created the private room, joined the owner using a temporary MAS session, revoked that session, and prepared the sealed assistant session for the signup store. A second invocation reused both the room and the sealed session, with only one room creation across the two calls.

The local owner then sent the actual Desktop welcome marker, and the assistant session read the same event back from Synapse. All 42 cases in the local room and transport run passed. The lab revoked its temporary sessions and the VM was verified stopped. This test covered room provisioning and Matrix delivery with local services. The managed runtime, billing and model reply still need one live check after the platform routing change is released.

### Production routing release and managed welcome canary

The Platform routing fix merged after all eight GitHub checks passed on the reviewed source revision. The production Matrix client origin was set to the documented chat endpoint. The exact prebuilt Linux x86-64 artifact passed its native binary audit and secret scan, and the production alias served the new build. All nine unauthenticated probe statuses matched the previous build on repeat.

One fresh production account completed email signup and signed in to the experimental Desktop. Its scoped placement had a verified registrar receipt, a private Matrix room, and a sealed assistant session. The existing gateway worker provisioned and sealed its model key, and the platform marked the placement active. This passed the production room setup step that failed on the earlier run.

The assistant container started and exited. Its scoped health records included owner-data-protection and account-preparation failures. In addition, the two Desktop welcome requests were in a different room from the placement's room. The real Desktop window reached the quiet welcome state without an assistant reply. This run did not establish that a new managed account can receive its first reply.

The temporary disk kept the shared executor at 76% root usage. The canary runtime and key were stopped, the key's final billing readback showed zero usage, and the assistant and native QA sessions were revoked. The temporary disk, its escrow, and the disposable mailbox were removed. Production checks found zero active QA runtimes, keys, admission windows, or canary schedules. The builder container was cleaned up and the builder instance stopped. The disposable account deletion request was accepted for delivery to privacy support. Account deletion remains pending.

### Desktop follows the managed signup room

The Desktop roster now carries the default assistant's managed room ID. For an untyped room, the native projection requires that exact owner-scoped ID, invite-only join rules, joined-only history, and the owner and assistant as the only members. The projection preserves the original Matrix room type. While a managed placement is pending, first-run landing waits for the room to appear in sync. The automatic welcome follows the managed room even when a fallback chat already exists. Existing-room navigation and the local assistant path retain their prior behavior.

A renderer regression reproduced the canary's two-room shape. It verified that the fallback receives no welcome while placement is pending and that the first welcome request is sent to the managed room. All 107 focused native and shared checks and all 494 chat-window tests passed. Desktop typechecking, changed-file lint and the production build passed. The rebuilt Electron app opened the sign-in screen on a fresh profile.

The canary teardown audit found two active backup timers for the disposable assistant. Both were disabled and both jobs stopped. One scoped backup readiness object existed and was removed with its object version. Its presence shows that backup preparation reached the storage check at least once. The canary's host still reported owner-data-protection and account-preparation failures, so the cause of the runtime exit needs separate verification before another live signup test.

### Missing Matrix-session reader on the managed executor

A read of the deployed host showed that the supervisor recorded the canary stop intent before either preparation alert. The deployed dynamic bridge has its model-key reader configured, but has no Shell Matrix-session reader. Its well-formed synthetic Matrix-session request returned the missing-reader HTTP 400. The separate production Shell route is reachable and rejected an unauthenticated request with HTTP 401. Secret custody metadata showed that the executor's three dedicated Matrix-reader TLS inputs are absent. No secret values were read.

The local proof used the real bridge and Shell reader over mutual TLS with a disposable certificate chain and fixture database facts. It reproduced the missing-reader response, retrieved a synthetic session with the reader wired, and refused a stale generation before forwarding it. Nine existing bridge tests and two installer tests passed. The installer verifies the certificate paths, private custody and rollback while preserving the existing model reader.

The production executor still needs the dedicated TLS inputs and its Matrix-session reader configured through the activation workflow. That shared bridge change and a fresh managed first-reply canary remain open. This diagnostic made no production change and left the local lab stopped.

### Matrix reader availability and retry classification

The public Shell hostname presented a valid server certificate for its hostname. Its observed TLS handshake did not request a client certificate. The public route probe therefore establishes reachability and application-level refusal for an anonymous request. The production release still needs the certified reader transport and its dedicated TLS inputs.

The existing bridge classified a missing Matrix reader as an invalid request. The host's actual wire adapter treated that response as a permanent refusal. A private Platform candidate returns a retryable dependency failure after checking the request, the authenticated host and the exact live runtime binding. The candidate retains the refusal for malformed requests, missing credentials and stale generations. The regression failed against the original bridge. All 38 focused bridge and host-reader checks passed with the candidate, including the local mutual-TLS and stale-binding proofs.

The candidate is prepared locally. The shared production bridge and its TLS settings were not changed, and no new canary was opened.

### Production Matrix reader activation

Platform PR 1001 merged after all eight checks passed on its final revision. The private gateway accepted the executor’s dedicated client certificate, forwarded the Matrix session route to Shell, and rejected requests without the certificate or with the wrong method or path. The activation installer verified the bridge, edge and tunnel and recorded a rollback snapshot. A credential-free executor probe then received HTTP 401 from the configured reader path. A successful live welcome still requires the new account to finish registration and its runtime to retrieve a session and answer in the managed room.

### Managed room and runtime verified in a fresh Desktop signup

A fresh signup completed its human challenge and email verification. Desktop's selected room matched the platform placement. Both automatic welcome events were in that room. Runtime preparation exposed a repeatable permissions conflict: the supervisor's restrictive umask had left two backup result drop-ins and the new owner's systemd slice at 0600, while the idempotent writer required 0644. The operator verified the exact non-secret contents, root ownership, regular file type and single hard link before correcting those three modes. Owner and backup preparation passed afterward, and the QA container started.

After the welcome retry, the running QA agent attempted its configured model. The model client reported a connection error and an HTTP 503. The host model listener recorded process-verification failures in that window. The disposable owner had no legacy Matrix executor or controller enrollment. This narrows the next investigation to the native model listener's process binding for fresh managed agents. A visible assistant reply remains unverified.

The QA placement and timers were stopped, the provider key retired, the native grants and runtime session revoked, and the test mailbox, temporary disk, storage escrow and backup probe objects removed. Final model usage and settlement were both zero. The deletion request for the disposable account was accepted for delivery.

### Production model-listener fix

The host now verifies a fresh managed assistant against its current host-issued process credential, owner, agent, computer and runtime generation. The model listener uses the existing device verifier when a legacy executor exists. The release also fixes the mode of public systemd files created under the supervisor’s restrictive umask and repairs previously affected files after validating their ownership, contents and link count.

All hosted checks cleared and the reviewed change merged. A baseline comparison found differences between the deployed authority bundle and a fresh build of the parent revision. The rollout applied only the reviewed compiled additions, preserving those differences. An isolated copy of the resulting production bundle accepted the fresh identity fixture and rejected mismatched and revoked identities. After activation, both services were active with a fresh supervisor heartbeat and all six original managed containers running. A new public signup receiving a visible managed model reply remains the outstanding acceptance check.

### Resume production onboarding checks from a verified account

The next public registration completed with one human CAPTCHA. The disposable mailbox initially bounced. After the mailbox became reachable, the operator requeued the original delivery job once for that pending registration. The authentication service sent a new code to the same address. Email verification and the original Desktop callback then completed. A second Electron process restored the same account from the isolated Desktop profile and reached ready without another signup. Keep that profile for downstream retries. The Platform repository's `deploy/chat/signup-proof/run.sh` exercises fresh registration unattended against a local mail sink.

The production account received its default assistant and a prepared room with a sealed session. The billing worker then failed before issuing a model key. Its deployed code calls `atum_private.hermes_runtime_enrollment_allowed(uuid,uuid,text)`. A check using the worker's actual database role reproduced PostgreSQL's undefined-function error. The function is part of Platform migration 0573 in the held account-deletion release. The earlier model-listener change has yet to receive a live first-reply test on this account.

Before opening the public signup page or allocating a test disk, run the enrollment check with the billing worker's existing database connection from the desktop workspace.

```sh
psql -X -v ON_ERROR_STOP=1 -f scripts/preflight-managed-welcome.sql
```

The check uses a read-only transaction. On a disposable PostgreSQL 17 instance it accepted the function definition from Platform main and rejected the wrong login, a missing function, missing schema access and missing execute permission. On production it reported the missing function. A pass covers this billing dependency. The end-to-end acceptance criterion remains a generated greeting visible in Desktop from the assigned assistant in the managed room.

Cleanup revoked the QA runtime session and placement, removed the temporary disk and mailbox, and confirmed zero active QA runtimes, model keys, backup timers or admission schedules. Observed and settled model usage were both zero. The disposable user and its isolated sign-in remain available for the retry.

### Resuming assistant creation after cloud capacity returns

Platform migration 0594 passed all eight hosted checks and was applied independently to production. Using its normal database role, the billing worker accepted the saved QA owner and assistant and refused missing identities. The account-deletion migration remained held.

The verified account created a second assistant without a paid hire. Its durable creation record showed a capacity refusal from the platform, a local room and an unfinished local enrollment. In a regression test using that record shape, Desktop resumed local setup even after the assistant became cloud-only. Desktop now checks the current execution policy before continuing an unfinished capacity fallback. It completes an ordinary creation in the cloud and retains a requested profile import for a later local attempt. An available local execution path still uses the existing enrollment and connection steps.

All 41 lifecycle tests, Desktop typechecking and the canonical Matrix build passed. The recovered-capacity transition was exercised locally. A model-generated response in the production Desktop window remains unverified.

### Live managed reply on the experimental Desktop

The same production signup account returned to Desktop without another human challenge. The QA operator assigned one temporary slot to its second assistant, Cedar. The platform prepared the managed room, issued its Matrix session and admitted the runtime. A provider spending guard limited this test to ten US cents of daily model usage.

On the experimental build at `067eb01a`, the test waited for the signed-in owner, Cedar's cloud roster entry and the exact assigned room. It selected that room, typed a unique short prompt into the visible composer and pressed Enter once. The acceptance check required the owner's sent event, a new event from Cedar's Matrix identity with the expected answer, and that exact answer visible in the window. All three checks passed. Send to visible confirmation took **21.0 seconds** in this single live run. The original default assistant's automatic signup welcome remains unverified end to end.

Final provider settlement was **$0.001867**. The test retired its provider key, revoked the runtime session and native sign-in grants, stopped its container and both backup timers, deleted its test disk, and removed its storage escrow and four backup object versions. The final audit reported zero active QA keys, running QA runtimes, enabled placement hosts, admission windows or canary schedules. The isolated Desktop profile was removed. The deletion request for the disposable account was accepted for delivery; account erasure is pending confirmation.

The two packaged Work integration tests ran against the installed Work binary in a disposable home. Across the Work, assistant lifecycle, welcome and first-run controller suites, all 73 tests passed.

### Automatic welcome in the browser fixture

The offline Connections screenshot run now waits for the generated welcome before opening Connections. In every fresh browser profile it checks that Desktop sent exactly one greeting seed with the expected language and owner name, selected the default assistant's room, and displayed the body of that assistant's reply to the seed event. The fixture replies only when the send targets its configured first-run room.

All eleven scenarios passed in both light and dark mode with network requests blocked. The two focused room-routing tests also passed, including the case where a fallback room already exists. This covers the automatic Desktop interaction with a deterministic reply. The live production result above covers a user-initiated message to a second assistant.

### Fresh production signup with capacity reserved

Before signup, one temporary slot was held on the existing executor with general admission disabled. A test email traversed the sending service and reached the disposable inbox. The fresh Desktop account completed the public human challenge, email verification and native callback. Its default assistant claimed the slot and obtained its managed Matrix room and session. This run used the experimental build from before the concurrent OpenCode Go changes.

**Uninterrupted cold start failed.** Desktop sent two automatic greeting intents in the assigned room. Both preceded the managed runtime's first sync. The card went quiet and no assistant response arrived after startup. Inspection of the deployed container image confirmed that first sync saves its cursor and discards the initial timeline. The ordinary retry can therefore expire before the runtime starts accepting messages.

**Recovery after reopening the window passed.** The operator reloaded the same signed-in Desktop window after runtime startup. No message was typed and the Retry button was never pressed. Desktop sent a third automatic intent. The generated card appeared, and the room contained a welcome from the exact default assistant with a Matrix reply relation to an automatic intent. That response introduced the assistant and asked whether the person wanted help building a profile. This test establishes the recovery path; closing the cold-start defect requires delivery of the pending welcome across the first-sync boundary.

Model settlement was **$0.004315**. The runtime, disk, model key, escrow, both backup timers and four backup object versions were removed or retired. The provider APIs confirmed mailbox teardown. Final admission and usage checks showed zero enabled placement hosts, active QA keys, running QA runtimes, admission schedules and windows. QA sign-in grants and the browser session were revoked, the local profile was removed, and the disposable account deletion request was accepted for delivery.

### Desktop first-run subscription detection and source setup

The primary assistant now settles on an eligible native Work subscription as soon as its local plan, consent and selection are confirmed. The account's OpenCode Go lookup starts concurrently and still supplies both the Connections status and the fallback when higher-priority routes are unavailable. A late initial Work projection or a failed initial read cannot replace a newer provider update. Completing a provider sign-in refreshes the account connection view once at the transition.

For already-authorized sources the first-run panel sends the eligible choices together through the existing trusted IPC handler. Main updates the account's existing full source record with its observed revision and confirms the resulting choices. Manual switches and older bridges retain the single-switch path. Google authorization, folder selection, Full Disk Access and Remote Login still use their existing user-facing flows. A failed initial source read leaves the automatic pass available and a window-focus event retries the read. The folder list reads each row's saved sharing flag directly. The settings projection now uses the same production save callback throughout.

| Measured Desktop path | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| Paid ChatGPT detected, navigation to rendered automatic welcome | 1,794 ms | 531 ms | 3.38× |
| Enable five already-authorized sources and return their confirmed native settings | 169 ms | 34 ms | 4.95× |

The browser comparison used the renderer at `dce80421` and the candidate, fresh Chromium profiles, one warm-up and seven measured launches per build in alternating order. A fixture delayed the lower-priority account subscription lookup by 1,200 ms. Both builds selected the same Codex Sol model and displayed the fixture assistant's own welcome. These timings cover Desktop orchestration under that delay. Identity-provider latency, human consent time and live inference are outside the measurement.

The native comparison used the real settings projection and account source synchronizer with a five-millisecond simulated service operation. Both paths ended with exactly the same five switches enabled and browser import off. The sequential and grouped paths used 35 and seven service calls respectively, with nine samples per path.

All 22 Connections panel screenshots matched pixel for pixel against the parent. Twenty of 22 full-window images also matched exactly. The two Google cases differed outside the panel in the clock and lower window chrome, including the animated pet. The 113 focused native tests included both installed Work binary checks. Desktop typechecking, the canonical build and changed-file lint passed.

With the simulated lookup delay removed, the same alternating browser comparison reached the visible welcome in **525 ms before and 502 ms after** (seven measured profiles each). The 3.38× result applies when an unrelated account lookup is slow. The full renderer suite on this change passed **12,295 tests across 941 files**, with three skipped.

### Google readiness arriving after Mac setup starts

A renderer regression delivered Google’s existing-account confirmation while the automatic Mac source write was pending. The previous first-run controller skipped Google for the remainder of the window. Desktop now finishes the initial write, then checks the current Google row once if the first-run ask is still open. The follow-up uses the existing account source switch. It skips rows already connected, skipped, denied or unavailable, and does not run the Google browser flow or the Mac setup again.

The regression failed on the parent revision and passed with the change. An additional controller check covers a confirmation arriving after “Not now.” The focused first-run controller, Connections, plan selection and chat-window suites passed 542 tests. All 22 light and dark browser fixture scenarios passed. These are client checks with a simulated Google confirmation.

### Changing accounts during first-run permissions

A regression reproduced an outgoing owner's “Sure” sequence continuing into the next account's Messages step after sign-out. Desktop now resets the onboarding choices when the Matrix identity changes. The Connections panel and the Work plan picker share the same account version. A delayed permission, plan or Google sign-in result must still belong to its original account before it can advance onboarding. Moving the Connections panel within the same account preserves its progress.

One test switches accounts with a Mac permission outstanding and verifies that the next account receives neither a prompt nor first-learning authorization. Another completes a simulated Google sign-in after an account switch and verifies that it cannot enable a source for the new account.

### Default welcome received across cold first sync in the local realm

The runtime candidate repeated the production ordering against local MAS and Synapse. A new owner joined the default assistant’s private room and sent the welcome intent and its retry before the assistant started. On its first sync the candidate dispatched the latest intent once through the normal Matrix dispatcher. The owner observed one fixture reply linked to that event. A separate SQLite restart test interrupted the process after it saved the batch and before dispatch, then verified recovery with both rooms’ original event boundaries intact.

This verifies delivery through cold first sync with a deterministic reply handler. Production acceptance still requires the matching provisioning code and runtime image, followed by a fresh signup displaying the automatic welcome without a reload. The local test used no paid inference and the VM was stopped.

The runtime change passed all 30 checks on `ffafd4d8` and merged into the backend at `52b59d53`. The isolated QA image staged on the existing executor passed the deterministic check with one early welcome delivered and the unrelated event skipped. The production acceptance run remains pending.

### Repeatable welcome benchmark

Build `matrix-playground.html` as a Vite entry from each revision. From the Desktop workspace, run the benchmark against the two build directories using the same Chromium executable.

```sh
node scripts/bench-first-run-welcome.mjs BASELINE_BUILD CANDIDATE_BUILD CHROMIUM_EXECUTABLE
```

The benchmark prints both sets of samples and their medians. It blocks network requests, checks that both builds select Codex Sol, alternates the builds, and discards the first run of each. The earlier version counted a greeting that rendered beneath the orientation overlay. The benchmark now records the Skip click, greeting insertion and overlay removal in the renderer. Time to the usable welcome is the later of greeting insertion and overlay removal in each run. Playwright separately confirms visibility and dismissal. Its polling interval is excluded from the timings.

| Fixture condition and endpoint | Baseline `dce80421` | Candidate `8d631618` | Speedup |
| --- | ---: | ---: | ---: |
| Slow account lookup, greeting rendered | 1,662 ms | 459 ms | 3.62× |
| Slow account lookup, greeting usable | 1,662 ms | 1,038 ms | 1.60× |
| Fast account lookup, greeting usable | 1,023 ms | 1,028 ms | 0.99× |

The automation clicked Skip about 489–515 ms after navigation. The orientation handoff took 523–524 ms from click to overlay removal, consistent with the 520 ms transition budget. These measurements describe the renderer fixture. The 3× target for the usable welcome remains open.

### Defer the terminal runtime until a terminal opens

The first-run renderer used to load xterm and its fit addon along with the lightweight controls for terminal offers. The pane now loads the same runtime when it opens. A read for the selected terminal waits for its initial backlog, and closing the pane during import cancels setup. The existing pane, read-only behavior and transcript handling remain in place.

The playground build manifest showed **421 KB less initial JavaScript** than `d32712b4` across the entry and its static imports. With no lookup delay, median time to the usable welcome fell from **1,029 ms to 1,005 ms**. With a 1,200 ms lookup delay it fell from **1,046 ms to 1,034 ms**. Each condition used seven measured fresh profiles per build in alternating order. Treat the timing change as modest. The orientation handoff stayed near 524 ms.

All 45 terminal and workbench tests passed, including an immediate read and closure during import. The canonical build, changed-file lint, typechecking, and the fresh Electron sign-in test passed. The production renderer emitted xterm as a separate chunk.

### Load the rich editor alongside its document

Both document panes now use one on-demand loader for the rich Markdown editor. Matrix starts loading the editor alongside its existing Markdown file read. The document lease, recovery and save paths continue to own the document state.

Compared with `1c825d30`, the playground entry and its static imports loaded **1.03 MB less JavaScript**. Median time to the usable welcome went from **1,058 ms to 1,028 ms** with a fast lookup and **1,020 ms to 987 ms** with the delayed lookup. Both versions already start the native plan path independently of the account lookup. The canonical build, lint, typecheck, and all 105 document pane and workbench tests passed.

### Defer Team Space on the personal signup path

The company workspace now loads when an eligible user opens Team Space. Personal settings and the Team Space eligibility decision use the existing routes. The company module shows the existing localized loading indicator during import.

Compared with `a804ac38`, the first-run playground loaded **583 KB less initial JavaScript**. Median time to the usable welcome fell from **982 ms to 947 ms** with a fast lookup and **996 ms to 963 ms** with the delayed lookup. Both versions retain the orientation handoff and the earlier plan selection fix. The benchmark ran seven measured fresh profiles per build for each condition. All 83 company and workspace tests passed, along with the canonical build, typecheck and lint.

### Publish roster readiness before reconciling task rooms

The native client used to wait for the Matrix task-room command before publishing its assistant roster as ready. The roster now becomes available once its account policy and retirement checks finish. Successive roster reconciliations still await the task-room command in order. If the account changes during that wait, the old pass stops before it schedules signup retries or arms task processing.

A local check ran the parent and candidate roster functions with the same delayed task-room command. The candidate published the ready roster before the command returned, while the parent waited. A simulated account change during the wait prevented the old pass from taking either follow-up action. All 26 focused welcome and task-room tests passed, along with lint, typecheck and the canonical build. The timing impact on a production signup is unmeasured.

### Evict the policy for every removed assistant

When a roster refresh removed multiple assistants together, the cache stopped deleting entries after the first successful deletion. An assistant that returned before its cache expired could use a stale execution policy. Desktop now evicts every removed entry and still emits one change notification for the removal batch.

The regression removed two assistants and restored the second before cache expiry. The parent returned revision 2 and the candidate fetched revision 3. All 63 focused tests passed across execution policy, roster recovery, first-run welcome, and Google setup.

### Overlap the execution-policy reads

The roster waits for an execution-policy view before making local runtime decisions. Once Desktop validates the policy, it requests execution status, off-switch support for saved policies, and names for eligible Mac destinations concurrently. It continues to publish the result together and checks the status against the same policy revision. A missing optional response still leaves the valid policy usable.

An alternating local benchmark ran the actual controllers from `cbc5f986` and the candidate with 100 ms simulated latency per read. Each variant used a fresh controller, one warm-up and five measured runs per policy. The validation checked that both controllers published the same policy revision, matching status and Mac name.

| Cold roster policy | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| Default policy with Macs | 306 ms | 203 ms | 1.51× |
| Saved policy with Macs and a cold capability cache | 408 ms | 205 ms | 1.99× |

These figures cover the roster policy step. All 78 targeted native tests passed across execution policy, device names, roster recovery, welcome, and Google setup.

### Keep the first-run Connections list inside the chat pane

With the assistant's details open at 1,180 × 610, the empty transcript's grid grew beyond the 426 px chat viewport. The Connect buttons and source statuses were clipped at the right edge. The fixed-height grid also left rows behind the floating composer. The transcript now constrains the grid to the chat width and grows with the content. In the open first-run checklist, the scroll area ends above the composer. The group headings move above their rows in a narrow pane, and the footer can wrap.

All 26 browser scenarios passed, including the new English and Vietnamese checks in light and dark mode. The new checks verify that the entire row stays in bounds, the composer leaves the scroll area clear, and both the ChatGPT and Settings controls receive pointer input. Twenty of the 22 existing Connections screenshots matched exactly. The two Vietnamese screenshots narrowed to the space available in the chat pane. All 57 focused renderer tests, lint, typecheck and the canonical build passed.

### Reuse the verified production QA session

One human CAPTCHA completed the disposable public signup. The mailbox received a real delivery check before the signup was submitted. The account passed email verification and Desktop received the OAuth callback in the isolated profile.

The default assistant was admitted on the pinned QA runtime image. The signup sent two automatic welcome requests before the runtime started. The temporary seeder did not write the expected welcome metadata into the runtime profile, including after correcting its path scope. This run verified public signup and the Desktop handoff. It did not verify automatic welcome recovery on the production runtime.

The executor's original seeder hash was restored. The runtime, backup timers, owner storage, scoped backup and escrow were removed. The temporary mailbox was removed, the QA model key was retired, and the provider recorded zero inference usage. The final audit found no active QA runtime, key, admission window or cleanup schedule. The exact assistant Matrix session was revoked and verified in the authentication service. The isolated signed-in Desktop profile was retained for follow-up checks.

### Verify the release seeder and recognize the welcome reply

The live executor reported source revision `d3f2756c5db`. Its active configuration pointed to the seeder from that revision, which lacks the first-welcome setting. An offline comparison ran the normal host profile preparation, the gateway's config loader and the SQLite-backed Matrix intake from the assembled release at `be2e27a6db3`. With the installed seeder substituted, the real config loader had no welcome setting and intake delivered neither queued request. The merged seeder populated the setting and the same intake delivered only the latest request. The comparison used deterministic Matrix events with no inference.

Desktop previously labeled the first event from another sender after an opening request as the welcome. It now prefers a reply to a sent opening or retry from the default assistant, ignoring notices, progress and replies to other turns. Older unthreaded welcomes and local turns can still use plain text from that assistant. The regression tests reproduce wrong attribution by a startup notice and cover the cloud default whose identity comes from the roster.

All 69 focused renderer tests and the 26 Connections browser scenarios passed. Typechecking and changed-file lint passed.

### Classify the account before importing its Mac source defaults

During a fresh sign-in, an identity can arrive before Desktop knows whether the welcome is open. That intermediate snapshot used to create the returning-account settings. The create-only consent store would then keep those settings when the welcome opened. Desktop now initializes the source policy from the confirmed welcome state. First-run defaults enable Google, location and Team spaces automatically and let the existing onboarding steps govern folders, Messages and browser access. Returning accounts retain their defaults and saved opt-outs. The existing migration still enables Google for a confirmed connection on the eligible older record.

Automatic account sync waits for a local policy before importing it. It uses an active assistant from an available roster with the same account and generation. An explicit switch still reads the current roster before applying its versioned write. The regression tests cover the wait, an empty roster, a stale roster, and the explicit switch path.

An alternating fixture measured the actual controller after the initial roster was available. With a 120 ms simulated roster read and 60 ms per source-gate operation, the median import was **309 ms before and 186 ms after** across five measured runs per version. Both imported the same first-run settings and confirmed the result. All 77 targeted native tests and 42 renderer tests passed, together with the canonical build, typecheck and changed-file lint.

### Read the assistant roster while Mac Access starts

Desktop used to wait for the Mac device service before requesting the signed-in account's roster. With the account grant available, it now starts both at once. The fetched roster still waits for Mac Access and local account activation before reconciling device connections or assistant custody. A grant that arrives during startup triggers a read for its current generation. An SDK host replacement or sign-out prevents a stale launch from activating local state or starting the assistant.

A local benchmark ran the actual Desktop startup and roster functions from `79757964` and the candidate with 150 ms simulated latency in each of the device and roster dependencies. Across five measured runs per version, median time to publish the ready roster went from **303 ms to 152 ms**. Both variants asserted that reconciliation and agent startup followed device readiness. All 57 focused native tests passed, along with the canonical build, typecheck, and changed-file lint error checks.

### Publish the managed roster while policy settings load

For an entirely managed roster, cloud placement comes from the authenticated roster and the host retains execution custody. Desktop now publishes roster readiness while execution policy requests populate the settings view. Rosters with a legacy assistant continue to wait for policy because that policy can determine whether this Mac keeps a local runtime.

The local startup fixture used 150 ms each for the roster read and Mac Access startup, with five measured runs per version. Compared with `8e2ca3a5`, the median time to the ready roster went from **354 ms to 153 ms** with a 200 ms simulated policy read and from **603 ms to 152 ms** with a 450 ms simulated policy read. Both variants requested the same policies. All 75 focused native tests passed, including the managed and mixed roster regressions. The canonical build, typecheck, and changed-file lint error checks passed.

### Open the provider's sign-in browser from embedded Work

The Mac mini's installed Atum 0.20.59 pairs a Work renderer that calls `atumWork.openProviderSignIn` with a Desktop preload that lacks the method. Antigravity reached the code-entry flow, but the browser button failed before opening Google. The same missing method also serves Work's native Codex and Claude sign-in buttons.

Desktop now opens provider sign-in from the current top-level Work owner view through a dedicated IPC. The allowed destinations are provider sign-in endpoints, including Antigravity's Google code and loopback variants. Work still exchanges the code and owns its sign-in state. All 52 focused Work tests passed, including the current view, stale owner, foreign origin and disallowed URL checks. The canonical build, lint and typecheck passed. A compiled-preload check confirmed the provider and original URL reach the same IPC registered by main.

The Mac mini's signed 0.20.59 bundle embeds Work 0.1.26 and lacks both sign-in IPC handlers. The machine has Antigravity CLI 1.5.17 installed. Work's ordinary web clipboard is unavailable inside the embedded view, so the copy button also needs a native bridge. The experimental Desktop now checks for a user gesture and lets the current owner copy a validated Antigravity sign-in link. The existing Work 0.1.26 card can open the browser with the Desktop fix. Copy also requires a packaged Work runtime with [the corresponding Work change](https://github.com/atum-platform/atum-work/pull/42).

All 56 focused Desktop tests passed. An isolated Electron run used the compiled preload and host to verify a click to open, a click to copy, rejection of an invalid redirect and rejection of copying at page load. The fixture intercepted browser and clipboard operations. The installed app and Google session on the mini still require a signed release and a live verification.

On December 4 the Mac mini was still running 0.20.59 with Antigravity CLI 1.5.17. Inspection of the installed bundle confirmed that both Desktop IPC handlers were absent. Both channels in the mini's signed-update feed still advertised 0.20.59. The 0.20.60 release merge predates the Desktop fix, and its Work 0.1.27 pin predates the Work copy change. Verify Open browser and Copy link on the mini with a signed candidate that includes both fixes and confirm that Google authorization returns to the existing Work instance. This check made no changes to the installed app or its provider sign-in state. [Desktop browser handoff](https://github.com/atum-platform/atum-desktop/pull/242) · [Work copy action](https://github.com/atum-platform/atum-work/pull/42)

### Restore the joined managed welcome room on launch

The window's remembered-chat restoration could select an empty fallback chat while the managed signup room was still joining. That consumed automatic navigation, so the client never reached the room that accepts the welcome request. Startup shows the existing waiting panel until the room named by the managed roster has joined. The window makes one selection, and the roster and welcome sender use the same room rule. The Chats button still restores the last chat, and an already open conversation stays selected. An empty fallback beside a managed welcome room keeps signup eligible. Real conversation history still ends eligibility and unknown history stays unresolved.

The new launch regression failed against the parent because the client selected the remembered fallback. The candidate selected the managed room once and sent the opening to it. All 514 targeted renderer tests, 16 native eligibility and welcome tests, and 26 Connections browser scenarios passed. All 26 Connections panels matched pixel for pixel against the prior verified renderer.

The cumulative renderer benchmark compared `dce80421` with this candidate in seven alternating fresh profiles per build. With no added lookup delay, the median usable welcome improved from **1,044 ms to 966 ms**. With a simulated 1,200 ms account subscription lookup, the usable welcome improved from **1,659 ms to 963 ms** and the greeting rendered in **386 ms**. The orientation handoff stayed near 523 ms. These are browser-fixture timings. The production executor still reports the older host seeder, so the live end-to-end result remains open.

### Retry a failed welcome-state write

A failed welcome-state write previously waited at least 30 seconds and required another published snapshot to try again. Desktop now schedules the first retry after **1 second**, then waits 5 seconds and at most 30 seconds between attempts. Each retry reads the latest signed-in snapshot and rechecks eligibility for the same account and device. An offline account resumes from its next eligible snapshot. A saved welcome or sign-out ends the pending retry, and a late failure from the old session leaves a new evaluation alone.

The fake-clock regression verified that a one-off write failure recovers with no additional snapshot. Additional cases passed for reconnection, account replacement, a welcome recorded on another device, and late failure after sign-out. All 77 focused tests passed along with the canonical build, typecheck, and changed-file lint error checks.

### Select a newly ready Work plan while the account lookup finishes

When native Work plans arrived during the initial OpenCode Go lookup, the readiness notification queued behind that lookup. Even if the next pass had a usable native plan, the automatic selection was blocked. A fresh readiness notification now releases the wait on the fallback read. Consent and model writes still run in order. Concurrent native status requests share a read, and an older response cannot replace a connection with a newer revision. The regression tests cover a late paid-plan discovery, out-of-order status replies, and an account switch during a read.

The existing renderer benchmark has a `--late-native` scenario. The first account lookup takes 3,200 ms, and a Work readiness notification arrives 200 ms into that lookup. It checks that both builds save Codex Sol before they render the greeting, and it measures a usable welcome after orientation closes. This scenario uses deterministic data and the browser renderer.

Across five alternating fresh profiles per build, the median usable welcome improved from **3,571 ms to 946 ms (3.77×)**. The orientation handoff was approximately 524 ms in both builds. The baseline used the renderer shared by `e24d608c` and `1e4fdb43`. The live signup measurement still requires the current welcome seeder on the executor.

All 93 focused tests and 26 browser scenarios passed. The 26 Connections panels matched the previous renderer pixel for pixel. The canonical build, typecheck and changed-file lint error checks passed.

### Verify native signup through the managed welcome on local Matrix services

The initial lab run saved both native grants but used an HTTP resource for the roster. The roster client requires HTTPS. With the fixture serving both MAS and the authority over trusted loopback HTTPS, three fresh profiles on `fd3cad32` completed the real registration and email verification forms, both native OAuth callbacks and the welcome in the assigned managed room. The local authority used the actual MAS grant to place the assistant and join the room on Synapse. The `ffafd4d` runtime adapter recovered the opening from its first Matrix sync. Its deterministic test handler sent the reply as the assistant, correlated it to the opening and left exactly one reply visible in Desktop.

The median from the start of the Matrix callback to a rendered welcome was **3,185 ms** across three runs (3,185, 3,557 and 2,456 ms). The harness could see the reply before the orientation overlay appeared, so these timings do not establish when the controls became interactive. A fourth run held the adapter's first sync until the automatic retry. Both openings reached Synapse before sync. The adapter processed one and the fresh Desktop rendered one correlated welcome in **21,171 ms**, including the deliberate wait for the retry. These runs use local services, a test authority and fixture reply text. The evidence covers native signup, real Matrix transport and the released intake behavior. Production host rollout, paid inference and measured production speedup remain open.

### Share overlapping native account identity reads

Startup consumers now share an active `/me` request for the same domain session, access token and account generation. A later read still checks the platform. The caller still checks account generation and session before using the result, and the existing token rotation and refusal rules still apply. Tests cover overlapping reads, a new read after completion, and cancellation while a newer generation is reading.

With a controlled 200 ms delay on the local identity endpoint, three fresh native signups per version reduced the median number of `/me` requests by the rendered welcome from **7 to 3** (7, 7, 7 before and 3, 3, 4 after). The callback-to-render durations overlapped, with medians of 2,390 ms and 2,501 ms. The final sample ran after a restart of local MAS because repeated signups reached its test realm's registration rate limit. Each measured signup rendered the correlated reply once. No production latency result is inferred from these runs.

All 386 focused native account, signup, Google and Mac Access tests and all 23 focused Work tests passed. Two Work cases ran against the installed Work 0.1.26 binary in an isolated home. The canonical build and typecheck passed. Changed-file lint reported zero errors. The local service project and disposable credentials were removed after the runs.

### Verify Google access when the owner returns to Desktop

The hosted OAuth request returns the account's pre-consent status after opening the browser. First run now checks the account again on return before enabling the Google source. A disconnected account leaves Connect available, including when the default Google sharing choice is already on. An existing grant is discovered through the same account status read and can join the automatic pass without opening consent. The opener and return check stay scoped to the same signed-in account. In Settings, a focus refresh can supersede an older response while the action still releases its controls when it finishes.

A fresh Electron signup against local MAS and Synapse completed the welcome and clicked its Connections control after dismissing orientation. This sample reached an interactive welcome **5,084 ms** after the Matrix callback. In the same profile, declining the simulated browser consent restored Connect. Approving the next attempt updated the Google row in **29 ms** from the test's focus event. The test used the production Desktop IPC path and a loopback provider fixture. It created no live Google grant.

All 604 renderer tests and all 148 focused native tests passed. The canonical build, typecheck and changed-file lint error checks passed. The local database, disposable Desktop profiles and browser fixture were shut down.

### Let managed chat start while Mac Access is still booting

During sign-in, Desktop waited for the Mac service before publishing the roster and releasing ordinary chat commands. Once the current roster is verified and all its active assistants use the managed runtime, native startup can complete while Mac Access and the local brain finish independently. Legacy or mixed rosters still await the local startup and execution policy that may determine who answers. If the owner signs out while Mac Access is starting, the old completion cannot attach its connection.

The local signup also exposed an untyped room case. Desktop previously projected dialogue only for its typed assistant chats. It now uses the same Matrix timeline reader for rooms matching the private managed signup shape. Partial history still stays unknown. The main process still binds the exact room and two joined members to the authenticated roster before using it for signup. Automatic launch leaves the remembered fallback alone while that managed room or the first-run account data is still loading. The Chats button retains its normal behavior.

The timing comparison used local MAS, Synapse and a deterministic reply from the released intake adapter. Both versions used the repaired room projection and renderer. With **8,500 ms** injected at Mac Access startup, the median native callback-to-interactive welcome fell from **10,115 ms to 4,965 ms (2.04×)** over three fresh profiles per version. The corresponding sign-in operation fell from **8,911 ms to 679 ms**. All three revised runs reached the welcome before Mac Access completed. With no injected delay, the single smoke pair measured **4,903 ms and 4,895 ms**. Each sample waited for orientation to leave and checked that the welcome's Connections button could receive a click. These are controlled local measurements.

The canonical build, typecheck and changed-file lint passed. All 574 focused renderer tests and 189 focused native tests passed. One opt-in retirement test skipped because it requires a private live SQL receipt. The local services, database and disposable profiles were removed after the runs.

### Start Work on the first idle tick and use the confirmed consent receipt

An attached Work account now schedules its hidden owner view on the next event-loop tick. A busy host or blocked update still uses the existing check interval and startup policy. The consent write and revoke return the platform's confirmed state directly. The detailed consent screen still has its read path. A provider sign-in followed by a refused or superseded grant leaves the Connect flow unsuccessful so it cannot report permission the account lacks.

Four alternating local runs per build used the real Desktop Work surface, consent and relay code, and automatic plan selection. With a simulated 150 ms owner-view startup and 200 ms service responses, the median from Work attachment to a saved Codex Sol selection fell from about **3.19 s to 0.98 s (3.24×)**. The path made five subscription reads and one roster read, down from six and two. The no-added-network-delay fixture measured **2.18 s to 0.18 s**. These figures cover the Work plan stage and include simulated service responses.

The packaged Work 0.1.26 binary detected the existing isolated QA ChatGPT login and its eight-model catalog without an interactive sign-in. One disposable Work thread requested Codex Sol, verified the expected live reply and was removed with the temporary Work profile. The existing QA subscription funded the reply. The production Desktop signup relay still needs a live check.

All 585 focused renderer tests and 62 focused native tests passed, including the two packaged Work cases. The canonical build, typecheck and changed-file lint passed.

### Send the managed welcome with the current Work plan

A fresh signup reproduced an opening sent while Work was still probing, followed by a valid Codex plan selection after the opening. The welcome now waits for a decision tied to the current Work catalog and plan revision. A starting Work catalog shares the launch's existing 15-second limit. Work's initial cached or unchecked inventory leaves the plan pending until a usable subscription arrives or the native refresh finishes. A new Work revision refreshes the decision before the welcome sends, and a stalled provider still has a bounded fallback.

The integrated local run used real MAS, Synapse, the Desktop renderer and native Work sidecar, and the released cold-start Matrix intake. The fixture supplied a local device admission, Connect publication receipt and idle host condition. The existing QA ChatGPT login backed the Work turn. The Codex Sol selection was saved **9,806 ms** after the Matrix callback, the live model turn took **6,368 ms**, and the correlated welcome became interactive after **16,765 ms**. One opening and one reply reached the assigned chat. This sample verifies native signup, automatic plan selection and a live paid reply behind the local authority fixture.

A read-only check of the production executor during this run confirmed that its activation seeder still lacks the welcome stanza. Production signup through the deployed relay and a production-wide speed result remain open.

All 617 focused tests, the canonical build, typecheck and changed-file lint passed. The fixture services, database and disposable profiles were removed after the check.

### Load the Work guest once on first sign-in

Work's pairing page exchanged the startup grant for a browser session and then reloaded the app. Desktop now posts the grant to Work's existing `/api/auth/browser-session` endpoint using Electron's isolated account session. It verifies the session cookie and Work's authenticated status before loading the Work shell. The grant stays out of page URLs and history. A failed or cancelled exchange or load closes the view and attempts to clear the partition and revoke any minted session. The existing stop and reset path completes cleanup before a retry.

Five alternating runs per version compared `bc367853` with the new flow in Electron 44.10.1 and packaged Work 0.1.26. Each run launched Work with a fresh local account and mounted the native Work guest. Median pairing time after Work started fell from **1,059 ms to 302 ms (3.51×)**. Median time from guest startup to the rendered Work sidebar fell from **1,460 ms to 1,150 ms**, and the full local Work startup fell from **3,601 ms to 3,227 ms**. The guest loaded two documents before and one after. Reopening Work reused the same authenticated session in every run. The fixture used no external provider sign-in or inference.

The canonical build, typecheck, changed-file lint and 273 focused Work tests passed, including the four opt-in tests against the packaged runtime. An Electron smoke test repeated the first-load and reopen checks after the final cancellation change. The local fixture processes and disposable profiles were removed.

### Let the current Work catalog proceed past stale reads

When Work became ready or the roster changed, the automatic picker queued a fresh pass behind the old plan and consent reads. The next pass can now proceed while a superseded read is pending. Consent and selection writes still run in order, and the picker waits for an active write to return before its next pass. A late label reply cannot replace what the current catalog shows. The welcome still waits for the primary assistant's current selection to settle.

Five alternating runs per version used the Desktop picker, Work surface and relay with simulated device service responses. Compared with `37e9aef3`, median time from a ready Work catalog to the settled decision that releases the welcome went from **1,996 ms to 414 ms** when an earlier plan read took 1,600 ms. When all service responses took 100 ms, the median went from **515 ms to 414 ms**. Every run recorded exactly one consent write and one Codex Sol selection, in that order. The timing ends at the selection receipt and excludes signup, Work startup and model generation.

All 329 focused renderer tests passed, including onboarding, consent, the picker and startup. The canonical Desktop build, typecheck and changed-file lint passed.

### Verify both Work changes in a fresh Desktop signup

Three alternating fresh Electron profiles per revision compared `bc367853` and `df84d854`. Both ran the real MAS registration form, delivered verification email through the local mail sink, used the native Matrix and account callbacks, and ran the packaged Work 0.1.26 sidecar with the released Matrix adapter's first-sync intake. A loopback authority supplied device admission and Connect publication. The native Work Codex driver used a deterministic app-server peer with a disposable profile so both builds reported the same subscription and model.

| Median from the native Matrix callback | Before | After |
| --- | ---: | ---: |
| Confirmed Codex Sol selection | 6,582 ms | 4,676 ms |
| Interactive welcome after orientation | 11,424 ms | 9,605 ms |

Every profile recorded consent, selected Codex Sol before sending one welcome intent, and rendered one assistant reply linked to that intent. The Mac device service started by the interactive welcome in all six runs. Desktop loaded two Work documents on the baseline and one on the current branch. The median callback-to-interactive improvement was **16%**. The sample starts at the callback and excludes typing, email delivery and visiting the verification page.

A separate current-build signup checked both outcomes of the hosted Google flow with a loopback consent page. Denying consent restored Connect and approving it showed Ready after the browser returned. The matched timed comparison used local providers and fixture authority. Production signup, actual Google consent and the full 3× target remain open.

An additional renderer trace drew the welcome at **6,995 ms** after the callback, about 60 ms after the reply reached Matrix. The startup screen cleared at **9,216 ms** and orientation cleared at **10,199 ms** after Skip. The Connections control passed its pointer check at **10,486 ms**. This trace locates the remaining post-reply wait in the startup screen and orientation.

The temporary TLS proxy, signup containers and database volume, and disposable browser and Work profiles were removed after verification.

### Use the brief launch finale for a ready first run

The native signup trace showed the welcome underneath the launch screen while the full eclipse finale played. A first-run account now uses the existing brief WebGL finale once every readiness check has passed. The flash, flight and cross-fade still lead into orientation in order. The launch continues to wait for the same chat, account, roster and Work checks.

Five alternating Chromium runs per revision compared `4bcd3843` with the new flow, using the real WebGL canvas and a fixture that published Work readiness after 2,400 ms. The median interval from Work readiness to the launch reveal fell from **3,613 ms to 2,413 ms**. The median from the fixture's first snapshot request to the welcome after Skip fell from **7,208 ms to 6,164 ms**. The orientation handoff measured **523 ms** in both builds. Each run selected Codex Sol, sent exactly one welcome intent, played the same phase sequence and verified that the resulting Connections control received pointer input.

The final smoke run confirmed the brief WebGL finale after adding a regression test that keeps the original timing when Work times out. All 357 focused renderer tests passed, including launch recovery, reduced motion, orientation and onboarding. The canonical Desktop build, typecheck and changed-file lint passed.

### Validate the Work theme once at packaging

The first Work launch used to wait for a separate Work process to install Atum's palette. Packaging on the runtime's architecture now runs the pinned Work theme command in a disposable home and checks that it publishes the same bytes and selects Atum. Desktop records the validated digest with the bundle. Under the existing per-account home lock, a fresh profile with that digest can populate Work's native theme directory and default setting before the server starts. The native theme command still covers older packages, a mismatched digest, and theme changes for existing homes.

Five alternating runs per version compared `f1360cfc` with the candidate in Electron 44.10.1 and packaged Work 0.1.26 in desktop mode. Median time to a verified Work listener fell from **2,009 ms to 1,510 ms**. Median time to the authenticated sidebar with the Atum palette applied fell from **3,184 ms to 2,706 ms**. Fresh profiles made one startup theme command call before and zero after. Both builds opened one Work page with the same theme and reused the authenticated session when reopened.

All 297 focused Work and packaging tests passed, including real startup with a validated theme, fallback with a mismatched digest and preservation of an owner's cleared theme on restart. The canonical build, typecheck, changed-file lint and syntax checks passed. The disposable Work profiles and resource overlays were removed.

### Isolate the slow OpenCode catalog on first run

Two experiments exercised the Desktop composition, Electron 44.10.1 and Work 0.1.26 in isolated profiles. Starting the native refresh immediately after owner authentication moved the request ahead of the Work page load. In five alternating ordinary paid-plan runs per revision, median time from the Work listener to plan readiness rose from **1,405 ms to 1,805 ms**. Work's own config stream can already publish a usable paid plan in that case.

The second experiment used the native `server.refreshProviders` instance parameter on one owner socket to check only Codex, Claude, Antigravity and OpenCode. With a deterministic ChatGPT Free account and the installed OpenCode 2.3.2 CLI, the full probe settled after **12,581 ms** from the Work listener in the matched baseline smoke. The scoped probe settled after **12,834 ms**. A separate scoped trace measured Antigravity at **523 ms**, Claude at **576 ms**, Codex at **1,287 ms** and OpenCode at **11,949 ms**. OpenCode returned an installed warning with unknown sign-in state. Both Desktop experiments were discarded after these measurements.

The same OpenCode 2.3.2 executable, started directly with a separate empty profile, announced its loopback listener after **195 ms**. Its native server-info request took **26 ms**, and its model-list request returned 12 entries in **303 ms**. This isolates the slow case to Work's OpenCode integration or its launch environment. The comparison used local provider reads and disposable profiles, which were removed. [OpenCode server and model endpoints](https://opencode.ai/docs/api)

### Isolate OpenRouter Free from normal OpenCode

The native OpenCode server returned HTTP 200 with empty model and provider lists inside Work. Work's environment merger returned the shared process environment when an instance had no explicit settings. OpenRouter Free then installed its private XDG paths and provider policy into that shared object, so normal OpenCode could launch with the Free instance's restrictions. In the isolated repro this made Work retry the empty catalog and ultimately report an unknown OpenCode login.

Desktop now supplies the existing project-configuration restriction as an explicit environment setting for OpenRouter Free. This invokes Work's native per-instance copy before the Free driver adds its private policy. When opening an older Work home, the supervisor merges the setting into an OpenRouter Free instance with an empty environment. The migration respects saved enablement, names and nonempty environments. Normal OpenCode's loopback catalog returned 12 models after the change.

Five alternating fresh Electron profiles per version compared `17303335` with the fix using packaged Work 0.1.26, installed OpenCode 2.3.2, a deterministic ChatGPT Free account and the old empty OpenRouter Free environment. Median time from the verified Work listener to confirmed plan readiness fell from **12,512 ms to 3,016 ms (4.15×)**. Median time from opening Work to confirmed plan readiness fell from **14,708 ms to 5,167 ms (2.85×)**. The candidate confirmed OpenCode's local catalog in all five runs and correctly found no OpenCode Go subscription.

The packaged Work smoke also recognized a simulated ChatGPT Plus subscription. All 273 focused Work tests passed, including the saved-profile migration. The canonical build, typecheck, changed-file lint and Python syntax check passed. The disposable profiles, loopback observers and temporary runtime overlays were removed.

### Run the full local signup with no eligible paid plan

The matched signup comparison used `bc367853` and `88229d94` with fresh Electron profiles, real local MAS registration and email verification, native Matrix and account callbacks, Work 0.1.26, installed OpenCode 2.3.2 and the first-sync welcome adapter at `ffafd4d`. The fixture supplied a deterministic ChatGPT Free login to Work's native provider drivers. A loopback authority supplied device admission and Connect publication. The assistant's fallback reply came from a deterministic local responder.

The three baseline profiles reached the interactive welcome in **20,157 ms**, **20,408 ms** and **20,858 ms** after the Matrix callback. All three used the bounded fallback while the catalog was unconfirmed. The first two candidate profiles confirmed the catalog before opening and reached the interactive welcome in **10,775 ms** and **17,710 ms**. A third candidate received one correlated welcome, but its initial catalog read was unavailable. The catalog assertion stopped that sample before the interactivity timing. The Mac device service started during all six signups. A separate candidate signup exercised both responses to simulated Google consent. Denial restored Connect and approval showed Ready after the browser returned.

### Retry an unavailable Work catalog during first launch

A failed Work catalog read previously waited for the next periodic refresh before making another attempt. A newly paired owner view now makes one retry after 250 ms when its first read fails. The retry and its result belong to the same current account and Work process. A successful catalog confirms the model decision through the existing path, and the welcome continues to use its bounded fallback for a provider that stays unavailable.

A fresh local signup deliberately returned an unavailable result for Work's first catalog request. The second request ran the native refresh and confirmed the fallback at **7,066 ms** after the Matrix callback. The app showed one correlated reply at **7,836 ms** and the Connections control accepted pointer input at **10,860 ms**. The launch screen cleared at **9,825 ms**, then orientation cleared at **10,552 ms** after Skip. The Mac device service was ready at the interactive welcome. The TLS proxy, signup containers, database volume and disposable profiles were removed.

All 300 focused Work and Desktop composition tests passed, including the retry and its cancellation at quit. The canonical build, typecheck and changed-file lint passed.

### Overlap Work preparation and login-shell discovery

With the OpenCode environment fix in place, five paired trials of a plan-only vendor refresh moved median time from the native listener to confirmed fallback from **3,578 ms to 3,714 ms**. Three paired trials starting Hermes after the Work listener moved median time to the listener from **2,383 ms to 2,081 ms**. Median time from launch to confirmed plans in those trials went from **5,751 ms to 6,054 ms**. Both trials were discarded.

Work now captures the login-shell PATH while it prepares its connector. The supervisor starts after both finish. Stopping an in-progress launch aborts its shell command through Node's native process signal and waits for preparation to finish cleaning up. A canceled capture is discarded so the next launch can read the shell again.

Five alternating fresh profiles per version used packaged Work 0.1.26 and injected 450 ms into each of the two setup steps. Compared with `49961dca`, median time for both steps fell from **1,251 ms to 789 ms**, and time to the verified Work listener fell from **3,266 ms to 2,778 ms**. A separate test stopped Work while a two-second login-shell command was running. Retirement took **2,037 ms before and 31 ms after**.

The packaged runtime restarted successfully with a fresh PATH capture after cancellation. All 301 focused Work and Desktop composition tests passed, including the real shell termination check. The canonical build, typecheck and changed-file lint passed. The disposable profiles and runtime overlays were removed.

### Confirm a hosted Google grant that arrives after focus

Returning to Desktop during the hosted Google token exchange can yield a disconnected status before the grant is recorded. The Connections row restores Connect on that first status, then rechecks the existing account status in the background. It makes at most four additional reads within its 16-second observation window. A confirmed grant enables the source through the existing consent path. A new Connect attempt, Skip, closing the list or changing accounts invalidates the earlier recheck.

The regression test reproduced an early disconnected reply that previously left the Google source off. In built Chromium fixtures, a grant recorded 120 ms after focus was confirmed and applied after **259 ms in English** and **261 ms in Vietnamese**, with one browser open and one source write. The denial fixture kept Connect available. The pre-connection Google rows matched pixel for pixel in the 1,180 × 610 light and dark fixtures.

All 194 focused renderer tests passed, including the delayed grant, retry, account switch and unmount cases. The canonical build, typecheck and changed-file lint passed. The temporary renderer bundles were removed.

### Handle early returns from macOS Full Disk Access

The first-run Messages step could miss a return that arrived before the native System Settings open call resolved. Repeated permission notifications could also start two source writes before React cleared the waiting state.

One permission attempt now records blur and focus before requesting the native pane. It checks the current permission when the pane has opened and the person has returned. An ungranted read releases the guided step and keeps the existing native watch available for a later grant. A grant claims the attempt before starting the Messages write. Skip, account changes and unmount prevent a stale notification from acting on the source.

Both regressions failed against `8221d2a7`. The built English and Vietnamese panels handled a focus return during the simulated open call and turned two grant notifications into one Messages write. The initial Messages rows matched pixel for pixel. All 209 focused renderer tests passed, including skipping Messages with a permission notification still queued.

The canonical build, typecheck and changed-file lint passed. The temporary renderer bundles were removed.

### Share overlapping Work account plan reads

Each simultaneous picker or onboarding request used to make the same four account plan reads. Desktop now shares the in-flight account reads for the same device service, owner grant and plan read revision. Each assistant still loads its own selection and selection revision. Account switches, catalog updates and plan access changes move new requests to a fresh revision. Reads during an in-progress access change each take their own snapshot. The shared reads are discarded when they settle.

Five alternating local runs per version compared `766c14e9` with the candidate using the Desktop Work surface, consent client and first-run picker. The fixture ran three overlapping picker and onboarding reads with 100 ms simulated device-service latency. Subscription reads fell from **13 to 5**. Both builds made one eligibility-roster read and one consent write, then confirmed the same revision-checked selection. With three concurrent request slots, median time to the stored plan went from **834 ms to 628 ms**. With capacity for all requests at once it went from **429 ms to 428 ms**. The fixture measures the model decision stage.

All 305 focused native Work and Desktop composition tests passed, including the two packaged sidecar tests run separately. The canonical Desktop build, typecheck, changed-file lint and diff checks passed.

### Confirm the chosen Work plan independently

Saving plan consent and the model selection used to wait for every provider's pending report. Both writes now wait for the chosen provider's report. Work still sends the other reports in the background through the same device service. Reports for a provider stay ordered, with a shared wait for every provider when the device enrollment changes or the owner withdraws reporting. Concurrent enrollment repairs still share the same device repair.

The local timing fixture compared `02f910e2` and the candidate using the Desktop picker, Work surface, relay and consent client against a simulated device service with 100 ms per request. With a 2,000 ms delay on a background Claude report, five alternating runs per version went from a median of **2,412 ms to 538 ms (4.48×)** from the picker starting to the saved Codex model selection. Each run sent the same two reports, performed one consent write and stored the same revision-checked model selection. With no added delay, the medians were **548 ms and 550 ms**. These measurements cover the plan step.

The native IPC regression saved Antigravity consent and selection with a Claude report still pending. Other tests covered same-provider ordering, a delayed enrollment refusal, enrollment rotation and explicit withdrawal. All 360 focused native tests passed, including Work 0.1.26 and first-run integration, along with 165 renderer tests. The canonical build, typecheck and changed-file lint passed.

### Measure the cumulative signup path with a connected plan

Three fresh profiles per version compared `bc367853` with `6e03b910` in an alternating sequence. Each profile completed the local MAS registration and email verification forms, both native OAuth callbacks, and automatic consent and selection through Work 0.1.26. The fixture configured the native Codex driver to use a disposable app-server peer that reported a ChatGPT Plus login and Sol model. A loopback authority handled device admission and the plan records. Real Synapse carried the opening, and the released first-sync adapter sent one correlated reply with deterministic text. Each run skipped orientation and verified that the Connections button accepted pointer input. No external model was called.

| Median from the Matrix callback | Before | After |
| --- | ---: | ---: |
| Managed room placed | 596 ms | 713 ms |
| Mac device service started | 376 ms | 430 ms |
| Codex Sol selection saved | 8,708 ms | 6,568 ms |
| Interactive welcome | 13,250 ms | 11,082 ms |

Interactive timings were **12,838, 13,250 and 14,673 ms** before and **9,674, 11,082 and 11,176 ms** after. The median fell **16%**. Every run saved the same selection before sending exactly one opening. The Work listener still took a median of **3,773 ms** after Work started in the candidate. Desktop loaded one Work document per candidate run and two per baseline run. The remaining median from saving the model to the interactive welcome was **4,027 ms**.

The last candidate also exercised the hosted Google connection with a simulated consent page. Denial restored Connect in **164 ms** after focus. Approval showed Ready in **124 ms** after focus. The test observed Mac device service startup without changing macOS privacy permissions. Production timing and the full 3× target remain open.

### Repeat the cumulative comparison without a paid plan

Six more fresh profiles used the same two revisions and the same signup fixture, with the Codex peer reporting ChatGPT Free and no OpenCode Go connection. The released first-sync adapter delivered one correlated Atum fallback reply in every run. No run wrote plan consent or a paid selection.

| Median from the Matrix callback | Before | After |
| --- | ---: | ---: |
| Opening received by the welcome adapter | 17,586 ms | 7,924 ms |
| Interactive welcome | 20,394 ms | 11,747 ms |

The candidate confirmed the Work catalog by the time the adapter received the opening in all three trials. The baseline reached its bounded fallback with the catalog still unconfirmed in all three trials. Interactive timings were **20,341, 20,394 and 20,673 ms** before and **10,651, 11,747 and 11,887 ms** after. The median fell **42% (1.74×)**. The local containers, database volumes, proxy and disposable Desktop profiles were removed after the comparisons.

### Keep onboarding pending through a cold Work process exit

Three timestamped starts of packaged Work 0.1.26 measured a median **1,461 ms** between spawning the Work process and its first native keybindings startup log. Three starts with the normal logging reached a verified listener in a median **1,974 ms** in the isolated sidecar fixture. Each start exchanged its credential through the real local browser-session route. The traced gap ends at the first native startup message.

A local signup injected one supervisor exit before the Work listener opened. On `4e1a5cfa`, Desktop reported Work unavailable and sent its opening **4,598 ms** after the Matrix callback with no Codex selection. The paid-plan fixture refused that opening.

Desktop now gives an early Work startup, control-pipe or listener failure one retry after **250 ms** while the view remains in its starting state. Sign-out, account replacement and switching off Work cancel that retry. Work still uses its existing pairing and crash recovery for failures after a view exists. A failure outside the startup wait or a refused update goes directly to the existing unavailable state.

In three local fault-injection runs, Desktop started Work exactly twice, saved Codex Sol and sent one opening before rendering one correlated and interactive welcome. Callback-to-interactive times were **9,213, 10,230 and 10,873 ms** with a simulated provider and reply. These runs show recovery from a cold-start failure.

A separate final-build run overlapped the build verification jobs. Work started on its second attempt, but the catalog remained unconfirmed when Desktop sent the fallback opening at **22,417 ms**. The paid-plan fixture rejected that opening. This run records a remaining failure under concurrent load.

With the other verification jobs finished, the final build used exactly two starts, saved Codex Sol at **7,657 ms** and reached the interactive welcome at **11,271 ms**. All 365 focused native tests and 165 renderer tests passed. The canonical build, typecheck and changed-file lint passed. The disposable signup services, TLS proxy, runtime overlays and profiles were removed.

### Reuse one Work connection for the first catalog refresh

Desktop previously requested separate owner tickets and sockets for the initial provider refresh and the live config stream. It now sends those requests on the same authenticated Work socket. If the ticket or connection fails before the first refresh completes, Desktop makes one new connection after 250 ms. Work still uses the native refresh reply to confirm the Atum fallback and uses streamed updates to follow in-app sign-ins. A refused Work default-model write leaves the catalog stream available.

Six fresh local signups compared `1268e82e` and the shared connection using Work 0.1.26, a simulated ChatGPT Plus login, and the real local MAS and Synapse services. Each pair saved Codex Sol before one opening and one correlated reply.

| Ticket condition | Requests before | Requests after | Interactive welcome before | Interactive welcome after |
| --- | ---: | ---: | ---: | ---: |
| Normal | 2 | 1 | 10,355 ms | 9,520 ms |
| One ticket at a time, with 800 ms per request | 2 | 1 | 9,960 ms | 9,924 ms |
| First ticket refused | 3 | 2 | 9,360 ms | 10,269 ms |

The measurements contain one pair per condition. They verify the request reduction and recovery from a refused ticket. The full startup gain and the catalog timeout under concurrent host load remain unverified.

A final-build signup used the simulated ChatGPT Free login and refused the first ticket. Desktop requested two tickets, confirmed the catalog before the welcome adapter received the opening, made no paid-plan writes and showed one correlated interactive welcome. The disposable signup services, database volume, TLS proxy and profiles were retired.

All 371 focused native tests and 165 renderer tests passed, including retry after a stalled refresh, account cancellation, and continued catalog reporting after a refused Work default-model write. The canonical build, typecheck and changed-file lint passed.

### Compare overlapping the Work catalog and page load

The experiment started the native catalog watch when Electron verified the owner session and buffered its results until the hidden Work page loaded. Three alternating fresh local signups per build compared `c735a86e` with the experiment. All six selected Codex Sol with the same simulated paid login and reached one correlated welcome.

Median hidden Work page load rose from **376 ms to 1,010 ms**. From the Matrix callback, median time to the recorded selection rose from **4,679 ms to 5,079 ms**, and median time to the interactive welcome rose from **8,268 ms to 8,924 ms**. The overlapping native read was discarded. The disposable signup services and profiles were removed.

### Return keyboard focus when orientation closes

The orientation already released pointer input at the start of the exit animation. It now releases keyboard focus at the same point. A replay returns focus to the prior control if it still accepts focus. A fresh signup moves focus to the first chat composer. The fading cards become inert while the existing mark animation and fade finish.

Three paired Chromium runs per motion setting used the same first-run screen and skipped orientation with the keyboard. The candidate focused the composer in **4–6 ms** after Skip and accepted a draft during the fade in every run. The baseline kept the focus on the cards and the typed draft never reached the composer during the fade. The card layout and text matched across builds. The fade still took about **0.53 s** in standard motion and **0.41 s** in reduced motion. All 168 focused renderer tests passed, along with the canonical build, typecheck and changed-file lint.

### Warm the native Work compile cache during browser signup

Desktop runs the installed Work binary's version command in a temporary empty home while the browser handles sign-in. Node writes its compile cache under the Desktop profile, and the normal Work server reads it in Node's read-only mode. Work can start during normal signup even when preparation is incomplete. Opening Work or quitting Desktop cancels unfinished preparation. A receipt for the installed executable and Work pin avoids repeating the work and retires the previous cache on an install change. The signed bundle and staged update runtime are outside the cache.

The relocated-cache pilot found that Node 26.13.1 picked a user-specific directory when the portable and read-only flags were enabled together. With a portable cache protected by file permissions in the scratch fixture, the relocated executable accepted the cache and its median version-command time fell from **450 ms to 259 ms**. The retained implementation uses the current user's nonportable cache and Node's read-only mode. [Node module cache documentation](https://nodejs.org/api/module.html#module-compile-cache) · [Pinned Node cache implementation](https://raw.githubusercontent.com/nodejs/node/v26.13.1/src/compile_cache.cc)

Five alternating fresh packaged Work profiles per condition checked the real listener and browser-session exchange. Cache preparation took a median **659 ms** and stored about **12.2 MB**. With preparation outside the measured boot interval, the median from starting Work to the verified listener fell from **2,970 ms to 2,104 ms**, and time to an authenticated browser session fell from **2,983 ms to 2,120 ms**. The server left the cache unchanged.

Three fresh local signups per build compared `0e3cecf5` and the candidate. The cache finished before the Matrix callback in all three candidate profiles. Every trial saved Codex Sol and received one correlated interactive welcome with the same simulated provider and reply. Mac Access started in each trial.

| Median from the Matrix callback | Before | After |
| --- | ---: | ---: |
| Codex Sol selection saved | 6,264 ms | 5,245 ms |
| Interactive welcome | 10,076 ms | 9,106 ms |

The interactive samples were **8,366, 10,076 and 10,579 ms** before and **8,741, 9,106 and 15,266 ms** after. The slow candidate took **6,581 ms** to expose its Work listener and still completed the paid-plan welcome. The sample shows a lower median, with startup variation still present. The local signup services, disposable profiles, compiler probes and temporary builds were retired.

All 373 focused native tests passed, including cancellation, duplicate warm requests and replacement of a stale cache. The canonical Desktop build, typecheck and changed-file lint passed.

### Give Work priority when the first welcome needs it

Work could defer its speculative launch for **30 seconds** while a Mac reported high load. The first welcome could use its **15-second** fallback before Work had tried to find a subscription. Once the account confirms an open first welcome for a cloud assistant, Desktop now starts Work through its existing session path. Work-off and update gates still apply. Returning accounts with settled onboarding keep the normal load deferral.

Three fresh local signups per version compared `4f20dc93` with the new startup order. The fixture forced the busy-host check, supplied the same admitted device and simulated ChatGPT Plus login, and used the real local MAS and Synapse services. The baseline sent its opening while the catalog was still unconfirmed in all three runs. The candidate started Work and confirmed Codex Sol before sending in all three runs. Every profile reached one interactive welcome with a deterministic reply.

| Median from the Matrix callback | Before | After |
| --- | ---: | ---: |
| Opening received by the welcome adapter | 16,103 ms | 5,806 ms |
| Interactive welcome | 20,149 ms | 8,609 ms |

The interactive samples were **20,014, 20,149 and 20,157 ms** before and **8,325, 8,609 and 8,881 ms** after. The median fell **57% (2.34×)** in the forced-deferral fixture. Mac Access started in every run. These timings measure the scheduling change with controlled inputs. Live host contention, real device enrollment delays and the overall 3× target remain open.

The final build, including the prepared-update gate, repeated the busy-host signup. It saved Codex Sol and reached one interactive welcome after **8,811 ms**. All 375 focused native tests passed, including ordinary load deferral, one owner view per first run, and Work-off and update gating. The canonical build, typecheck and changed-file lint passed. The disposable signup services, TLS proxy and profiles were removed.

### Enroll the Mac before settling the first Work choice

Main used to start device reconciliation from the first SDK-ready event before publishing the ready snapshot. The owner check still saw a connecting SDK, and that attempt could consume the retry interval. Desktop now reconciles after publishing readiness. Requests during the connecting state leave the retry interval available.

The controller-key read and registry lookup now overlap when both are required. The identity and approval signatures for enrollment overlap after the request is assembled. The registry still checks both signatures and the verified Matrix device fingerprint before the Mac becomes eligible for Work. In five alternating isolated runs with 750 ms per registry read, 300 ms per signature and 150 ms for registration, median enrollment fell from **2,268 ms to 1,213 ms**. Both builds made the same reads and one signed registration.

A first welcome that starts while this Mac is enrolling for Work now waits for the current Work decision within the existing 15-second budget. This prevents a fallback chosen before Work attaches from winning after the Mac enrolls. Disabling automatic plan selection still releases the welcome immediately.

Three fresh local signups per revision compared `2073096e` with the candidate using a real local Matrix SDK and software device keys. A simulated registry verified both signatures. The baseline sent the opening on Atum in every run. The candidate verified the device a median of **1,862 ms** after the native Matrix callback and selected Codex Sol before sending one opening in all three runs. Each profile received one correlated interactive welcome. Candidate welcome timings were **9,047, 9,177 and 11,844 ms** after the callback. The baseline's earlier fallback and the candidate's paid-plan welcome followed different routes. These runs verify the selection sequence with simulated provider responses and device authority.

The final build verified its device after **1,845 ms**, saved Codex Sol after **5,718 ms**, and reached the interactive welcome after **9,360 ms**. A separate probe verified both concurrent native signatures with disposable Secure Enclave keys. The focused suites passed 2,149 native tests and 173 renderer tests. Ten opt-in native tests skipped. The disposable signup services, database, TLS proxy, profiles and signing fixtures were removed.

The canonical Desktop build, typecheck and changed-file lint passed.

### Prepare Work while a new Mac enrolls

For a verified first-run owner with a fresh Work home, Desktop now starts the private runtime through the existing Work session recovery path while Mac enrollment is pending. Enrollment authorizes the owner view, connector requests, model routing and plan publication. The surface reuses the same startup after enrollment. An unadmitted startup expires after the existing 15-second welcome budget. Sign-out and account replacement retire it through the same lifecycle.

Three fresh local signups per revision compared `877335af` with the candidate. The fixture requested device admission 4.5 seconds after the native Matrix callback and used the same simulated ChatGPT Plus login. In all three candidate runs, the Work listener was ready before the admission request. Every candidate kept the Work view hidden before admission. Both versions saved Codex Sol before sending one opening and rendered a single correlated interactive welcome.

| Median from the Matrix callback | Before | After |
| --- | ---: | ---: |
| Codex Sol selection saved | 11,509 ms | 8,874 ms |
| Interactive welcome | 12,628 ms | 9,636 ms |

Interactive timings were **12,044, 12,628 and 13,497 ms** before and **9,591, 9,636 and 9,760 ms** after. The median fell **24%** in this delayed-admission fixture. The production admission path and overall 3× target remain open.

The final build repeated the delayed admission, exposed zero Work model keys before admission, and delivered one Codex welcome. With admission withheld, the fixture observed the private Work process exit, the view stayed hidden, and Desktop delivered one Atum welcome with no paid-plan writes. All 2,164 focused native tests passed, with ten opt-in cases skipped. The canonical build, typecheck and changed-file lint passed. The disposable signup services and profiles were removed.

### Finish Connect publication during the first Work plan decision

The native Work link can be active before it has a tunnel hostname. Desktop now rechecks that state within 1.75 seconds of scheduled delays. First publication retries a transient metadata read and an inconclusive native discovery probe once each. Both use the current owner's abort signal. Registration and token minting still happen once, and the platform acknowledges the lease before Desktop can use it. Work's native auth commands reuse the already-warmed compile cache for the same runtime and user.

When Work confirms an eligible subscription and is publishing its first lease for this device, the first welcome uses its existing startup budget to wait for the decision. Publication or failure prompts a new decision. The bounded fallback still applies when no plan is eligible or publication cannot complete.

Across three alternating pairs with packaged Work 0.1.26, median publication with a healthy simulated tunnel fell from **1,535 ms to 906 ms**. The fixture sent OAuth registration, token exchange and discovery to the actual local Work runtime, with a simulated tunnel and platform lease acknowledgment. With a late hostname and one transient failure each on metadata and discovery, the baseline's first attempt created no lease. The candidate published one in **2,385 ms**, with one token exchange.

Four fresh local signups used local MAS and Synapse, the packaged Work auth flow, a simulated tunnel and ChatGPT Plus account, and one deterministic welcome each. Compared with `908d2744`, both candidate runs published one lease and saved Codex Sol before the opening, after **7,243 ms** and **6,692 ms** from the Matrix callback. Both baseline runs opened on Atum without publishing a lease. Interactive welcome timings were **10,839 ms** and **8,540 ms** on Atum before, and **10,907 ms** and **10,540 ms** on Codex after. That comparison verifies paid-plan recovery. The production tunnel and the overall 3× target still need a comparable end-to-end measurement. The disposable signup services and profiles were removed.

All 393 focused native tests passed, along with the canonical Desktop build, typecheck and changed-file lint.

### Use the running Work server to approve the first connection

Desktop now requests the one-time MCP approval code from Work's authenticated loopback pairing endpoint. Work checks the current owner session and grants only the requested MCP access. The owner cookie stays in the local Work partition. OAuth client registration, PKCE exchange, native discovery and the acknowledged platform lease still follow the same sequence. The CLI still handles session lookup and revocation, including when the Work server has stopped.

Five pairs of fresh profiles compared `6641fbaa` and the candidate with packaged Work 0.1.26, a warmed native compile cache and a simulated healthy tunnel. From the publication request to the lease acknowledgment, median time fell from **668 ms to 344 ms**. The number of Work auth subprocesses fell from two to one. Every profile exchanged one token and published one lease. A separate check exercised the packaged Work authorization endpoint, confirmed that it refused an anonymous request, and verified the authorized OAuth token through native MCP discovery.

### Read the welcome card from its first line in a narrow chat

The Connections list became the welcome card's short question and moved to the top of the ordinary transcript, so the rule that kept its scroll area above the composer no longer matched. The transcript also opened the card at its end. In a 1,180 × 610 window the person first saw the Google services, with the question and the account-wide consent scrolled away, and lines of the card showed behind and below the composer. At 400 × 620 the text column was 160 px wide.

The transcript now opens the welcome card at its first line, through the scroll library's own target option, and follows new messages again once the chat takes over. The card's scroll area ends above the composer. In a narrow card the choices use the full width under the assistant's picture. Ordinary chats keep floating under the composer, and no wording changed.

| Fixture, English / Vietnamese | Before | After |
| --- | ---: | ---: |
| Consent text width at 400 × 620 | 160 px | 244 px |
| Consent text width at 1,180 × 610 | 256 px | 340 px |
| Form height at 400 × 620 | 813 / 802 px | 620 / 586 px |
| Form height at 1,180 × 610 | 586 / 586 px | 480 / 530 px |
| Controls that take keyboard focus out of sight at 400 × 620 | 5 / 5 | 0 / 0 |

The first-run screenshot script now fails when the card opens anywhere but its first line, when its scroll area runs behind the composer, or when a focused control is out of sight. It also covers the smallest window in English.

### Keep a refused AI-plan question refused in the first chat

Not now on the AI-plan question was held by the Connections block itself. Refusing Google next takes that block out of the welcome card and draws it again under the welcome message, so the question the person had just refused came straight back. The refusal now sits in the first run's session state, beside the Google answer that already survived this move. Nothing is written or saved: another account, or the next launch, starts from its own state, and Settings can still allow the plans.

The first-run screenshot script refuses both questions in either order, then sends a message. It fails on the previous build at the first order and passes now with no consent write, no Google request and no plan picked.

## December 31 · First chat and returning to Teams

Keep both setup answers when the welcome card moves into chat. Account
authorization, plan availability on this Mac and Google access remain separate.
A ready chat snapshot can skip the launch view. A blocked sign-in, security
step or missing snapshot still goes through the usual startup path.

The rail test retains the 25 screen transitions for each of the two room
states. A fresh window per starting screen prevents a slow case from taking
over the next one. Abort before each click. The pin test waits for the lazy menu
before checking that revoked permissions hide Unpin. Timeouts are unchanged.

Run on Node 24 with the locked dependencies

```bash
npm run typecheck --workspace apps/desktop
cd apps/desktop
app=src/matrix
../../node_modules/.bin/vitest run --maxWorkers=1 src/app/connections/ "$app/app.test.tsx" "$app/founder/" "$app"/{first-run,team-space,login-startup,startup,virtualized-transcript}*test.* "$app/company-work/team-space-work.test.tsx" electron/matrix/{account-subscription-flow,google-connections,workspace-startup}.test.ts
```

All 1,180 checks across 33 files passed. Type checking, the import boundary
and focused lint passed with 177 warnings and zero errors. The offline
first-chat harness exercised 26 scenarios across English and Vietnamese in both themes, with
156 captures, including the answered forms. Nine runs of the ready-chat
renderer benchmark had a 224.5 ms median and a 485.2 ms maximum. Measure
packaged cold launch, a real login and live permission changes separately.

### Returning to chat after Google access changes

The welcome card's last Google confirmation can keep the summary visible
while chat reads the account. It cannot enable a source. After a disconnect,
the next visit forgets the old confirmation even if the new read fails.
Choosing “Not now” when Google asks again keeps that choice for the session.

The two first-run connection and controller test files passed all 118 cases
with the command above restricted to those files. Fixtures cover a withdrawn
grant with the source switch on or off, a failed account read with the switch
off, and leaving and returning after declining to reconnect.
