# Matrix chats show agent tool progress again (2026-12-11)

Owner decision (2026-12-11): "I'd rather see the tool progress".

`MATRIX_NARRATION_DISPLAY.platforms.matrix.tool_progress` (`apps/desktop/shared/matrix-turn-style.ts`) changes from
`'off'` (commit 1b035c60, "keep Hermes tool logs out of Matrix chats") to `'all'`. Hermes's Matrix gateway posts its
tool-status lines ("📚 Reading skill …") into agent chats again.

The value is written explicitly instead of dropping the override: homes an earlier build configured with `'off'` keep
that value under a config merge, so only an explicit `'all'` switches them back on. A changed full-profile write makes
the launch-time model check re-apply the profile once on each Mac. `'all'` matches what cloud agents showed before
(Hermes's global default); the narrower `'new'` (only when the tool changes) would hide repeated steps.

Platform holds its controller deploy (which now builds from the public pin) until it re-pins to a commit that contains
this change, so cloud agents never lose the lines in between.

Verified: `shared/matrix-turn-style.test.ts` and `electron/matrix/hermes-setup.test.ts` pass; electron typecheck passes.

## Review round 1 fix (2026-12-11)

Cross-family review found that existing Mac homes would keep `'off'`: the full profile (which carries `display`) is
applied once per home behind the `matrix-full-hermes:<executor>` marker, so a changed value never reaches a home that
already has the marker. Fix: `applyMatrixManagedDefaults` (run on every model check) now also deep-merges the one
Atum-owned key `display.platforms.matrix.tool_progress` (`MATRIX_MATRIX_TOOL_PROGRESS`), and the model check's writes
include it, so this build re-runs the check once on every Mac and switches the key to `'all'` without re-applying the
rest of the profile or touching any display setting the person chose. Tests: `hermes-setup.test.ts` covers the
managed-defaults payload and an already-marked home; 50/50 across setup, model-check and full-profile suites.

Known P2 (not fixed here): Hermes's progress lines are ordinary `m.text` messages, so a turn that posts progress and
then stalls clears the no-reply banner as if the agent had answered (`src/matrix/no-reply-banner.tsx`). This was also
true before 1b035c60 turned progress off.

## Review round 2 fix (2026-12-11)

Round 2 found that a model repair or a signed-out-plan fallback returns from `prepareMatrixHermesModel` before the
managed defaults run, then saves a new stamp, so tool progress could stay `'off'`. The endpoint write used by those
paths (`configureEndpoint`) now carries `display: MATRIX_MATRIX_TOOL_PROGRESS` too. Tests: both recovery paths send the
key (they fail without the change); 52/52 across setup, model-check and full-profile suites.
