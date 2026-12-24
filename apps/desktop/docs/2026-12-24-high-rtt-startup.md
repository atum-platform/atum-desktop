# Desktop 0.20.94 cold startup

The first Matrix main import sets Node’s per-address connection timeout to at least
5 seconds. Work uses the same setting through a fixed option in the supervisor’s
child environment. Work 0.1.51 accepts the option in its packaged Node executable.
The SDK renderer uses Chromium, the device host runs Python, and the bundled local
brain CLI speaks over standard I/O.

## Assistant recovery

Before the first renderer snapshot, the saved account can load display rows and
model choices from the encrypted device cache. The homeserver, account key and
Matrix user must match. The active session generation fences writes. A fresh install
or upgrade needs a successful sync before a later offline launch can restore data.

Only a live roster can select the default runtime, start readiness or decide
retirement. A confirmed empty roster removes the displayed rows and saved photos
and retries discovery without deleting enrollment data. A failed read keeps the
last good rows. A late model seed cannot replace a live bootstrap. Signing out or
losing the domain grant invalidates pending cache writes.

## Verification

The cold-start test exercises failed roster and model reads, room assignment,
a same-revision model change and an empty roster. Cache tests cover foreign scopes,
image validation and late writes. Run these alongside the sign-out and readiness
tests and the packaged Work sidecar tests when changing startup order.
