# M-C6 (Desktop half): retire the dead legacy chat trees + pin the SDK send scheduler

Date: 2026-12-10 · Desktop source cut, no runtime behaviour change. Plan row `M-C6` of
REQ-WHOLE-SYSTEM-LEAN-PASS-01 (inputs `N-T1-C6`, `F-T1-C7`). The mobile SDK-pack and Rust-fork
parts of `M-C6` belong to other repos and are not in this change.

## What was deleted (-40,251 product LOC, -14,574 test LOC, 217 files)

The shipped Desktop renderer is built only from `matrix.html`, `matrix-pages.html`, `matrix-pet.html`
and `src/matrix/sdk-entry.ts` (`scripts/build-matrix-candidate.mjs`). The old Hermes chat renderer
booted from `index.html` → `src/main.tsx` → `src/app/index.tsx`; nothing built, served or tested
that entry any more, but every file under it was still typechecked, linted and tested.

| Tree | Files | LOC |
| --- | ---: | ---: |
| `src/app/chat/**` (everything except the reused primitives below) | 127 | 25,788 |
| `src/app/session/**` (legacy gateway message stream / session actions) | 21 | 7,889 |
| `src/store/` (`atum-dm-workspace`, `projects`, `review`, `coding-status`, `pane-focus`, `session-color` + tests) | 13 | 5,493 |
| `src/components/assistant-ui/` (legacy thread, tool fallback/approval, clarify tool) | 14 | 4,701 |
| `src/app/contrib/**` (legacy shell wiring, controller, panes, surfaces) | 13 | 3,215 |
| `src/app/shell/` (model menu, status bar items) | 5 | 2,057 |
| `src/app/right-sidebar/` (review / files panel) | 7 | 1,653 |
| `src/app/settings/` (legacy settings view + config/plugins/sessions panes) | 6 | 1,367 |
| `src/app/command-palette`, `src/app/messaging/**`, `src/app/hooks/use-keybinds`, `src/app/index.tsx`, `src/app/model-picker-overlay.tsx`, `src/components/prompt-overlays.tsx`, `src/main.tsx`, `index.html` | 11 | 2,662 |

Method (reproducible): a read-only closure over the TypeScript module graph, the same approach as
`apps/desktop/scripts/legacy-dependency-closure.mjs`. Roots were every live consumer: the four
Matrix HTML/SDK entries, the playground and fixture pages (`matrix-playground.html`,
`agent-place-fixture.html`, `picker-relay-fixture.html`, `updates-graft-fixture.tsx`), all of
`electron/`, `shared/`, `scripts/`, `e2e/`, `vendor/`, `contracts/`, and other workspaces
(`packages/browser-client`, `evals/`) that import Desktop source. Edges included static, dynamic,
`import type`, `require` and `vi.mock` specifiers. The deletion set is the named targets
(`src/app/{chat,dm,messaging}`, `atum-dm-workspace`, `main.tsx`, `index.html`) that no root reaches,
plus every unreachable file that imports one of them (so the remaining program still compiles), plus
the tests of those files. No surviving non-test file imports a deleted file, and the shipped bundle
graph is unchanged by construction (none of the deleted files was reachable from a build entry).

## What was kept on purpose

- **The reused primitives, still imported by live Matrix code:** `src/app/chat/document/**`
  (the rich document editor), `composer/composer-surface`, `composer/hooks/use-mic-recorder`,
  `composer/voice-activity` (with their small helpers `focus`, `inline-refs`, `rich-editor`, `types`,
  `hooks/use-composer-actions`), `sidebar/reorderable-list`, `sidebar/atum-account-form`,
  `right-rail/preview-markdown`, `pane-mirror`, `thread-loading`, `workspace-text-file-pane`, all of
  `src/app/dm/**` (including `dm-intake-dialog`), and the `src/app/atum/` chrome (`shell-frame`,
  `shell-surface`, `panel-layout`, `assistant-avatar`, `app-view`, `chat-transcript`,
  `consumer-file-icon`, `workspace-surface`, `auth-view`, ...).
- **Stores the dev playground still renders** (`store/atum-messaging`, `store/gateway`,
  `store/profile`, `store/session`, `lib/atum-auth`, `app/atum/auth-view`). The playground is the
  retained fixture surface for the screenshot/proof scripts (`docs/canonical-build.md`). The build
  guard that keeps these legacy roots out of the shipped renderer is unchanged.
- **The legacy plugin SDK** (`src/sdk/**`, alias `@hermes/plugin-sdk`) and its loader
  (`src/contrib/plugins.ts`, `runtime-loader.ts`) plus the one chat file it re-exports
  (`src/app/chat/composer/contrib.ts`). The alias is an advertised plugin contract checked by
  `hermes_cli/plugin_validate_desktop.py`; retiring it is a separate decision.

## Guards and tests touched

- The build-time forbidden-root guard in `scripts/build-matrix-candidate.mjs` and
  `check:boundary` are unchanged.
- `src/store/atum-messaging.test.ts` exercised the deleted DM workspace through the store's
  composition seam. It now spies on the seam itself (intents handed over once, only for the
  foreground specialist conversation; dependents cleared at account boundaries); all 55 cases pass.
- Source-reading contract tests that read the deleted legacy chat view, `index.html` or `main.tsx`
  dropped only those assertions (`design-contract`, `kit-shell`, `startup-ownership`,
  `overlay-inventory`); `single-rail.test.tsx`, which only read the deleted sidebar, was removed.
- `scripts/atum-branding.test.mjs` no longer checks the deleted `index.html` title, and
  `scripts/ci/classify_changes.py` drops the paths that no longer exist.

## F-T1-C7: send-scheduler contract test

`src/matrix/sdk-scheduler-contract.test.ts` pins the `matrix-js-sdk` 42.4 behaviour that the custom
send queue in `src/matrix/sdk.ts` (REQ-CHAT-CANT-SEND-RETRY-01) depends on:

- `MatrixScheduler.prototype.{queueEvent, setProcessFunction, getQueueForEvent, removeEventFromQueue}`
  exist, `QUEUE_MESSAGES` puts messages in `"message"` and state events in no queue, the
  `EventStatus` values are unchanged, and `Room.prototype.updatePendingEvent` keeps its
  `(event, status, eventId)` signature;
- `createClient({ scheduler })` installs its process function through the instance
  `setProcessFunction`, which the wrapper overrides;
- the head event stays in `getQueueForEvent` while it is sending (`isSchedulerTracked` relies on it),
  the retry function is called as `(event, attempts, err)`, and returning `-1` rejects queued
  successors (why the wrapper returns `0` for an already-delivered event).

A dependency bump that changes any of these now fails this test instead of silently breaking sends.

## Follow-up (not in this change)

The same closure still finds about 390 unreachable legacy renderer files (~80k LOC) that import none
of the deleted trees: the rest of `src/app/settings`, `src/app/session`, `src/app/right-sidebar`,
`src/components/{chat,pane-shell,pet,onboarding,ui}` leftovers, and many legacy `src/store` and
`src/lib` modules. They compile and are harmless, but should be retired in a follow-up cut together
with the playground-only legacy stores and the plugin SDK decision.

## Verification

See the commit message for the exact command results (vitest UI suites, typecheck of UI, Electron
and consumer-browser projects, `check:boundary`, eslint, `public_guard.py`).
