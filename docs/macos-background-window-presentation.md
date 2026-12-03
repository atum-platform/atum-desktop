# macOS background reopen and startup

Electron's macOS `activate` comes from AppKit's reopen delegate. LaunchServices
also sends it for `open -g` against an already running app. The 0.20.59 Matrix
bundle called `show()` and `focus()` unconditionally from that callback. The
logged reason `dock` identified the callback and carried no click provenance.
[Electron macOS application delegate](https://github.com/electron/electron/blob/main/shell/browser/mac/electron_application_delegate.mm)

The latest two sampled 0.20.59 entries (11:12:35Z and 13:16:14Z on December 3)
followed LaunchServices making the existing Atum PID frontmost. A restart
teardown from a separate PID preceded the latter. Those records establish when
the OS switched applications. They do not identify the sender of either reopen.

Use AppKit activation and resignation events to track whether macOS has already
activated Atum. A reopen can show or restore the main window only in that state.
The log calls this `mac_reopen`. A background cold launch, or a startup whose
renderer becomes ready after the user switches away, leaves the window hidden
until AppKit reports activation. Electron's macOS `showInactive()` can order
the window above another app even while that app retains focus.
Login-item startup still leaves the window hidden. A validated link delivered
before the window exists retains its explicit reveal when the window is ready.
Notification and warm link callbacks use their existing explicit reveal paths.
[Electron macOS window presentation](https://github.com/electron/electron/blob/main/shell/browser/native_window_mac.mm)

The staged updater still confirms a healthy hidden launch through its existing
handoff once startup completes.

The prior embedded page and app-view focus checks still require an already
focused host. The pet popup's focus and the Work composer focus follow clicks in
their own UI. The background pet window uses `showInactive()`. Direct duplicate
process launches on macOS still leave the main window alone. The native updater
uses LaunchServices for its requested Restart and recovery opens. A foreground
open can activate the app before Electron receives its reopen, so an
application-side guard cannot undo such an OS transition. The same applies to
scripts and other apps that explicitly ask LaunchServices for a foreground open.

## Verification

On a Mac with the desktop dependencies installed:

```sh
node apps/desktop/scripts/window-focus-mac.mjs
```

Keep another application frontmost. The probe clones the workspace Electron
bundle under a temporary bundle ID with a fresh profile, records the frontmost
application, and verifies a real background reopen leaves a hidden window
hidden and a background startup defers presentation. It checks the probe is
absent from the WindowServer's on-screen window stack as well as checking
application and window focus. It uses the same Electron version as the desktop
workspace and imports the product policy. Both background cases passed on
Electron 44.10.1.

In a disposable GUI session, run the foreground counterpart:

```sh
node apps/desktop/scripts/window-focus-mac.mjs --foreground
```

That variant deliberately activates the probe via LaunchServices and checks a
foreground reopen, activation after deferred startup, and cold foreground
startup. For packaged
acceptance, run a candidate in a disposable macOS user session. Close and then
minimize the product window and reopen it with an actual Dock click after each.
Verify a normal launch, a valid Atum URL and a clicked notification each present
the window. Put another app in front and reopen the running test bundle with
`open -g -a "/path/to/test.app"`. The other app should stay frontmost, and the
test log should show `reason=mac_reopen action=none`.

The foreground and packaged checks above require a separate GUI session and
were not run against the active desktop.
