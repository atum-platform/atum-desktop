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
