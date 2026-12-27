# Desktop Wave 12 review

The review covers the five slices on top of the Desktop 0.20.100 release. The package version and overlay paths stay unchanged.

## Async ownership

- Register host startup before publishing enrollment. Stopping the role invalidates that startup even before a window exists. Check the live runtime, ready enrollment and cancellation before committing a scanned home, caching it or retaining it. Recheck home ownership against the latest index and retained paths.
- Reserve a Drive preview before opening its descriptor. After closing the descriptor, check the live owner, generation, binding, row and lease for all preview kinds. Superseded requests fail with the existing file-unavailable error.
- Keep failed audit writes ahead of later entries, retry without blocking device operations and await the drain even if device teardown fails. A synchronous flush cannot overtake a submitted OS write. A forced process exit or persistently unwritable disk can still lose memory-buffered entries.

## Display and compatibility

Security changes and display clears bypass coalescing. The workbench, shared media and files, and citation labels follow the open room independently of account renders. Filter the internal greeting intent consistently with the transcript. Keep default loopback ports for null operator values and discard obsolete iCloud slots without discarding valid Google connections.

## Verification

Focused tests cover stop during startup, a withdrawn enrollment, competing home claims, overlapping previews, account changes, audit failure and recovery across UTC days, immediate display clearing, legacy migrations and new files arriving with stable account props. Verify the committed revision with the desktop typecheck and boundary, changed-file lint, public guard, overlay comparison, Electron and renderer tests and the candidate bundle. Renderer tests exercise simulated DOM transitions and do not measure native frame timing.
