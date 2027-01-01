# Keep the chosen Drive folder on a Mac upgrade

Older versions could save the name supplied by the folder picker while the
sync engine recorded the spelling on disk. On a case-insensitive volume both
names can point at the same directory. A failed check during reconnect could
then discard the saved choice and show a different, empty default folder as
ready.

When a saved custom folder fails validation, Drive now checks the directory
entry before falling back. Only a missing entry (`ENOENT`) allows that switch.
If the entry exists or the lookup fails for another reason, Drive keeps the
choice, stops before starting the engine, and shows the existing folder-change
recovery. Selecting the folder again runs the normal owner, marker and
directory checks. The client never rewrites a marker to make it match. The
app-owned default keeps its existing recovery behavior.

The same distinction applies to pending engine cleanup. An inaccessible
configuration directory leaves cleanup pending and blocks a new connection.

## Verification

From `apps/desktop` with the workspace installed and Node 22 active, run

```sh
ATUM_BENCH_DRIVE_LIST=1 node ../../node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism electron/matrix/drive src/matrix/drive
node ../../node_modules/typescript/bin/tsc -p tsconfig.electron.json --noEmit --pretty false
node ../../node_modules/eslint/bin/eslint.js electron/matrix/drive.test.ts electron/matrix/drive.ts
```

All 601 tests in 25 files passed locally, including the opt-in directory
read benchmark. Type checking passed. Lint reported existing blank-line
warnings and no errors. Regression tests cover the picker and marker
disagreeing, listing and searching a preserved file after reselection, a
failed parent lookup, a genuinely deleted folder and blocked cleanup.
These are local tests with disposable folders and a simulated sync engine.
