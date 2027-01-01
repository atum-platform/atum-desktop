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

On macOS, Qt writes the composed spelling (NFC) of names such as `Tài liệu`
even when Node returns decomposed characters. Drive accepts that exact
spelling when both paths resolve to the same directory. An existing binding
must still match the device and inode. The folder picker and reconnect
share the marker reader, including the owner, server, journal and space
checks. Changing the letter case or switching accounts still fails validation.

## Verification

From `apps/desktop` with the workspace installed and Node 22 active, run

```sh
ATUM_BENCH_DRIVE_LIST=1 node ../../node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism electron/matrix/drive src/matrix/drive
node ../../node_modules/typescript/bin/tsc -p tsconfig.electron.json --noEmit --pretty false
node ../../node_modules/eslint/bin/eslint.js electron/matrix/{drive,drive-folder}{,.test}.ts
```

All 603 tests in 25 files passed locally, including the opt-in directory
read benchmark. Type checking passed. Lint reported existing blank-line
warnings and no errors. Regression tests cover the picker and marker
disagreeing, listing and searching a preserved file after reselection, a
failed parent lookup, a genuinely deleted folder and blocked cleanup.
These tests use disposable folders and a simulated sync engine.

For an additional local check on APFS, create a disposable directory with
`café` in its path, once composed and once decomposed. With a synthetic
owner, use the bundled Qt 6.11.1 library's `AtumRootBinding::acquire` to
enroll, release the lock, add the journal fixture and reopen under both
spellings. Check the saved marker with `matrixDriveRootEnrolled` and
`matrixDriveFolderProblem`. All four combinations reopened under the
same owner and folder. This exercises native folder binding only. No live
account was used and no files were synced.
