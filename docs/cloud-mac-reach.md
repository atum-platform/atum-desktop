# Cloud agents reaching the owner's Mac (Hermes-native route)

The original cloud host gave each owner agent one `mac` delegation profile
whose terminal backend was SSH. The coordinated cloud-side named-Mac rollout
adds `terminal(device="list")` to check reachability and
`terminal(device="<Mac name>", command=...)` to select a Mac. Both native and
relayed turns use the owner agent's terminal through the same SSH route.
Environment pairing is unavailable in Atum chat.

## Desktop reconciliation checkpoint (2026-11-28)

The enrolled desktop starts reconciliation on launch and retries once a minute.
If a saved token has missing or invalid metadata, the app stops the old job
and asks the registry to prepare a fresh route under the signed-in owner and
current device. A registry `not_prepared` refusal also triggers re-prepare on
the next tick. Successful setup, pending enrollment, an unavailable port 22,
and a saved Disconnect are distinguishable in the log.

On installed 0.20.55 the native connector was observed running after relaunch.
The enrolled route answered a read-only Cloudflare SSH command with its
registered host key pinned. Focused tests cover the new legacy-state retry,
registry refusal recovery and preserved Disconnect behavior.

## Mac connectivity and Agent Card recovery (2026-12-14)

REQ-MAC-CONNECTIVITY-RELIABILITY-01 keeps the existing device list schema.
S2 accounts can show an online Mac without legacy source data as ready.
Legacy accounts still require that data. Presence expires at 90 seconds and
allows up to 30 seconds of forward clock skew. An explicit disconnect,
revocation, or changed enrollment overrides any earlier local health signal.

Every 30 seconds the desktop checks Remote Login and the launchd job before
reporting an online SSH tunnel. The POST contains only the operation,
deviceServiceId, enrollmentEpoch and tunnelState. A 400 pauses writes for
five minutes while local checks continue. Sleep and teardown supersede queued
online writes. Quit allows up to 1.5 seconds for the final best-effort write
before SDK shutdown, so the server freshness window still matters on abrupt exits.

Agent Card and Desk read retries wait 2, 5 and 12 seconds. Reopening a card
can recover a cached transient failure. A policy refusal waits for a manual retry.
Focused tests cover registry projection, setup and heartbeat races, launchd
output, HTTP refusals and the retry budget. Installed-app acceptance still
requires a live suspend, resume and disconnect with a registered Mac.

## SSH ControlMaster socket path

`tools/environments/ssh.py::_control_dir()` keeps `<tmp>/hermes-ssh` while the socket path fits the AF_UNIX limit
(103 usable bytes including SSH's 17-byte suffix). Hermes points `TMPDIR` at `<home>/cache/scratch`, which under a deep
home (for example `/computer/agents/<uuid>/private`) overflows it and SSH fails with "ControlPath too long"; then the
existing `hermes_constants.socket_safe_tmpdir()` root is used in a private per-user directory (`hermes-ssh-<uid>`, 0700).
Shallow homes and the normal macOS `TMPDIR` are unchanged.
