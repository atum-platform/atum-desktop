# Desktop performance experiment

The experiment starts from desktop 0.20.58 at `8d2658b5`. The objective is to make desktop interactions faster and more reliable while preserving their layout and behavior. Measurements below use disposable fixtures on macOS. They establish costs for these operations. Cold launch, authenticated first paint, scrolling during sync, and long-session memory are still unmeasured.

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
