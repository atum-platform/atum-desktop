# Disposable macOS foreground acceptance attempt

The scratch branch runs a single standard GitHub-hosted macOS job against product
revision `7188f6529cb7e040bf17d922b49a5626d4e59aa0`. The job checks its Aqua
session and input permissions, exercises the existing probe, then wraps the
exact Matrix renderer and main-process build in an offline app.asar. It uses
only reserved fixture endpoints. It records launch and link handling, window
stacking, and real Dock pointer input when the runner grants event and
accessibility permission. It records the absent notification source in the
signed-out package. The workflow and test harness stay on the scratch branch.

## Recorded attempt

[Run 47140448480](https://github.com/atum-platform/atum-desktop/actions/runs/47140448480)
ran on macOS 15.8.2. The capability snapshot showed a frontmost process,
zero on-screen normal windows, and permission to use accessibility and post
input. The gate used the wrong Core Graphics console-session key and stopped
before opening Finder or launching either probe. The result does not establish
whether this runner can run foreground tests. No packaged action was attempted.

For a future authorized attempt the gate uses the SDK's actual key for the
diagnostic and checks for a real on-screen Finder window. This correction is
published with the push workflow skipped to preserve the single-run budget.

## Corrected run

The corrected preflight is authorized to run on a new disposable runner. The
checkout includes the original product commit so the build can select and
verify it before packaging.

[Run 47141167864](https://github.com/atum-platform/atum-desktop/actions/runs/47141167864)
on macOS 15.8.2 passed the corrected preflight. Aqua reported an active console,
accessibility and event-posting permission. Finder became the frontmost app and
its window was present in the WindowServer stack. Checkout and the clean build
stamp verified the expected product revision, and the offline bundle assembled.

| Case | Observed result |
| --- | --- |
| Electron foreground reopen | Passed. The reopen produced `show`, visible and focused. |
| Electron background startup | Failed its expected-state wait. The next `open -g` produced `startup/show`, visible and focused, indicating the probe had already received activation. The run did not establish why. |
| Electron activation after a deferred start and cold foreground start | Unreached after the background setup failed. |
| Offline packaged cold foreground launch | The process was alive and active, with no normal candidate window in the on-screen stack and no matching startup/focus log within 18 seconds. The harness did not capture startup stderr, so the cause remains unknown. |
| Offline packaged background reopen | The harness could not hide the candidate, so it never sent the background reopen. |
| Offline packaged Dock click from hidden or minimized state | Hide failed and the window for minimization was unavailable. No Dock click was posted. |
| Offline packaged validated link | Hide failed before the URL was sent. |
| Offline packaged notification click | Unrun because the signed-out offline bundle had no live message or device notification source. |

This run verifies that the hosted runner can expose a usable GUI. It does not
establish a product failure from the offline package startup or complete
foreground acceptance. The prior isolated background stacking proof still
stands. Product code and the product PR remained unchanged.

## Paired package diagnostic

The next scratch run uses the repository's Electron Builder configuration and
the same arm64 Electron payload for base and candidate. It omits the normal
release resource staging hooks and supplies a signed-out loopback configuration.
Independent cold launch, cold link, and background-then-reopen cases capture
window transitions, main logs, and redirected stdout and stderr. Either
variant runs even if the other fails. This tests the window behavior only if
the base starts in the reduced package; a shared startup dependency belongs
in normal release-candidate acceptance.

[Run 47143160641](https://github.com/atum-platform/atum-desktop/actions/runs/47143160641)
built and ad hoc signed both bundles. Electron Builder used the configured
executable name for the bundle directory. The launch test now discovers the
single built bundle and verifies its identifier before opening it.

[Run 47143909981](https://github.com/atum-platform/atum-desktop/actions/runs/47143909981)
opened the base sign-in window. The candidate started, briefly became active,
and stalled before the renderer's presentation decision. Both logged the same
missing bundled runtime warning. The test could not retire the base process with
SIGTERM and therefore never reached either variant's later scenarios. Different
ad hoc signatures also reused Electron's Atum Safe Storage Keychain service.
The next comparison retires only the test bundle's own PID and gives each
scenario a fresh runner-local Keychain so those inputs cannot leak between cases.

[Run 47145070769](https://github.com/atum-platform/atum-desktop/actions/runs/47145070769)
passed with fresh Keychains and isolated process teardown. Aqua, event-posting
permission, and Finder's on-screen window were available. The base and
candidate source revisions were verified from their build stamps.

| Case | Base `db74cf92` | Candidate `7188f652` |
| --- | --- | --- |
| Cold foreground launch | Active before its window appeared. Logged `launch window ms=2320`. | Active before its window appeared. Logged `reason=startup action=show` and `launch window ms=1859`. |
| Cold validated link | Link accepted in stderr, window frontmost. | Link accepted in stderr, logged `reason=deep_link action=show`, window frontmost. |
| Foreground reopen from Finder | The running window returned to the foreground. | The running window returned to the foreground. |
| Inactive startup and deferred reveal | LaunchServices activated the app despite `open -g`. No inactive launch was observed. | LaunchServices activated the app despite `open -g`. No inactive launch was observed. |
| Native Dock and notification input | Unrun. | Unrun. |

The initial blank candidate did not reproduce after isolating process and
Keychain state. This change does not prove which of those fixture conditions
caused the earlier stall. Both variants reported missing release runtime and
Drive resources and a signed-out domain. Those shared messages did not prevent
the sign-in window from appearing. The successful candidate caught activation
before presenting its first window; the run found no missed-activation
failure. The earlier exact-head background stacking proof and isolated
foreground reopen evidence still apply. Packaged hidden/minimized Dock clicks
and authenticated notification clicks remain normal release-candidate checks.
