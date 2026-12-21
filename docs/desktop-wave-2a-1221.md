# Desktop Wave 2A review, 2026-12-21

The retired store was the last consumer of the Word companion bridge. After
its removal in #409, the optional global and its type module can be deleted.
Matrix uses the existing room document grant for saved Word files. A legacy
link requires reselection. The workbench shows the unsupported preview state,
and a confirmed invocation captures the saved file, including its original
extension. Unsaved Word edits are outside this path.

The desktop peer verifier still uses strict Ed25519 keys and the same decoder.
The personal peer session is cleared synchronously on sign-out. Company Work
keeps its own child and link. Removing the opt-in phone runtime also removes
its cleanup hooks. This change does not migrate old opt-in phone data.

Local review verified the bridge has no callers, compared the strict decoder
and native layout with the base, and exercised reconnect, saved bytes, room
isolation and removal with a temporary document test. The three main-process
VM suites passed 55 tests. Repeat desktop typecheck, build, changed-file lint,
focused tests and the public guard on the committed revision before handoff.
