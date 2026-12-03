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
