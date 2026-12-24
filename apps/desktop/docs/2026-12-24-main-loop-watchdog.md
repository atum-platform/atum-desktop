# Main-loop and native consent diagnostics

Both Matrix builders set the boolean `NSAppSleepDisabled` in the main app
plist. The battery policy still releases the system sleep blocker. A local
stock Electron 44.10.1 probe already returned true for the corresponding
user default with no plist key. The packaged setting alone cannot establish
the cause of a stall. Verify the final signed app on battery with its window
hidden and check consent requests across sleep and wake.

Darwin libuv uses a clock that advances through sleep. An overdue reporting
timer can run before Electron delivers resume. The watchdog disables native
sampling on suspend, resets and enables it on resume, and removes both
listeners when stopped. A regression test reproduced the false alarm with
the original implementation. A main-process smoke test using synthetic
power events ignored the suspended interval and detected the awake block.

The watchdog reports a delay of at least two seconds once the loop can run
again. Consent timing starts inside the authenticated GET handler, so it
excludes time waiting for dispatch. The log contains duration, status and a
failure flag only. Correlate both records with caller timeouts.
