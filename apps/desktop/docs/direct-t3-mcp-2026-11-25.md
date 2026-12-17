# Direct T3 MCP desktop handoff

2026-11-25. Owner request: “get Sol workers on the shave down plan right now.”
Desktop C1 is built locally. Activation depends on the coordinated Shell and
Hermes changes and a desktop release.

- **F2, credential custody.** Main records the native T3 session ID, Connect URL and
  expiry in the existing per-account Keychain-backed, mode-0600 Work store.
  A live publication survives app and Work restarts, including a changed loopback
  port. Rotation starts inside the seven-day expiry window or when the Connect
  URL changes. A pending bearer stays encrypted until Shell acknowledges it, so
  a lost reply retries the same token. Main revokes the old native session after
  replacement and uses T3’s session list to recover relay sessions left by an
  interrupted mint. Only the exact relay client label is swept.
- **F2 and F9, withdrawal.** Sign-out, an account switch, a Connect withdrawal and
  a revoke delivered to this Mac use `t3 auth session revoke` against its Work
  home. Local revocation runs even if the Matrix scope or platform bearer has
  ended. A device revoke relies on SQL to remove the Shell row. A failed native
  revoke keeps a retirement record for retry. The Mac that issued the credential
  performs native revocation when it receives the device revocation.
- **F4, shared mint.** Gate and Connect publication share the gate’s existing
  dynamic registration, pairing approval and PKCE exchange. Registration uses
  the published Connect URL. An authenticated loopback token response contains
  T3’s signed session claim `sid`, which identifies its own mint without a
  global session-list diff. Connect reads use the existing owner partition and
  the temporary setup-bearer issuance has been removed.
- **Automatic linking.** For an unlinked Work home, main uses the native Connect
  challenge, Work’s link proof, relay link and local relay-config endpoints.
  Only the relay receives the Atum assertion. Work receives its existing owner
  cookie on loopback. The managed link defaults to notifications and Live
  Activities off, following the local Connect acceptance fixture. A linked
  tunnel can come up asynchronously.
- **Unlink and retry.** Main records a desktop-created link in the per-account
  encrypted Work store before applying its local config. An unlink then
  withdraws the Shell credential and revokes the native T3 session without
  recreating the link. Turning Work back on from Settings allows a fresh
  automatic link. Native Connect still controls its explicit revocation state.
  Relay attempts back off from two minutes up to 30 minutes while native link
  state is still checked on the usual cadence. If local config application has
  an ambiguous result, the record is retained so an applied link followed by an
  owner unlink cannot be mistaken for a failed first attempt.
- **Withdrawal diagnostics.** Shell clear and native revoke each report a
  fixed failure code. When either fails, the publication is retained for retry.
  Device revocation notifications are accepted only for the Mac's local
  enrollment, whose ID remains available after it is marked revoked.
- The old native OAuth consent, agent connector routes and renewal UI were
  removed. The loopback Ask connector remains. The app branch's Mode B provider
  calls the staged native T3 MCP endpoint directly, and removes
  `work_runtime.py` and `work_relay.py`. Mode B does not consume the desktop
  gate, D9 route events or agent grants. The desktop gate still serves
  settlement and subscription facts. Gate removal is a separate decision.

Local verification passed 81 focused tests covering fixture-driven Connect,
native auth and Shell calls, including unlink across restart, explicit opt-in,
relay backoff, withdrawal failures and device-scoped revoke. Electron type
checking, the client boundary check and lint for errors in changed files also
passed. Installed-app and cloud acceptance remain with the coordinator.

## November 26 credential recovery

The desktop resets native auth before a Work runtime update. It removes the
signing key and revokes sessions before taking the trial snapshot. The installed
0.1.17 trace shows the first refresh receiving a loopback link-state 401 while
the owner view was being restored. The retry completed Connect registration and
the loopback OAuth token exchange at 07:17:29 UTC. The active replacement
session's expiry matches the expiry reported by the cloud stager to within
one millisecond. Subsequent requests to the same Connect hostname reached Work
and failed signature verification. The exact bearer presented by Hermes still
needs to be distinguished from the one it staged.

The desktop now verifies the retained bearer with native stateless
`server/discover` on the published Connect URL. An explicit native
`invalid_token` triggers replacement even while the session ID is listed.
Network or tunnel failures preserve the last publication. A pending bearer is
published only after discovery accepts it, and a lost acknowledgment can still
retry the same bearer. The bearer stays in the existing encrypted Work store.
Legacy receipts rotate once because they contain only session metadata.

## December 2 mini startup and Luna relay

The mini's installed Desktop 0.20.57 logged nine `t3_mcp_refresh_failed`
events, each 0.187–0.641 seconds after the sidecar reported ready. On
December 1 at 10:40:05.757 UTC the refresh failed, the owner browser
session was issued at 10:40:15.365, and the relay session was issued at
10:40:25.945. The 15:07 startup also logged the failure before its owner
browser session existed. The mini's historical HTTP traces had already
rotated. An unauthenticated GET against the installed mini's loopback
link-state endpoint returned 401, matching the November 26 trace above.

The server-ready callback starts the minute timer before the owner view
has paired. The MCP publisher uses that view's session for
`GET /api/connect/link-state`. Publication now checks the same current
incarnation's owner pairing that native provider probes already use.
The pairing callback refreshes immediately and the timer handles later
renewals. A replacement sidecar waits for its own owner session.

The mini's native relay session was unrevoked during inspection and its
Connect tunnel registered again on December 2 at 04:27:13 UTC. The local
encrypted index has a publication entry. That entry can hold pending or
acknowledged state, so cloud staging and an actual Luna relay turn still
need verification. Direct T3 MCP dispatches through native T3. The local
gate ledger tracks the earlier relay path.

To enroll a Mac, use the owner's Atum account, keep Work enabled in
**Settings > Devices & Macs**, and connect the desired plan under
**Settings > Connections > AI plans** on that Mac. The chat model picker's
**Connect** menu also opens the plan's Connect flow. That flow attempts to
record assistant consent and add this Mac where the account uses named
devices. Work then links native Connect and publishes an authenticated
credential to Shell. Luna's model picker saves a plan and model. The cloud
runtime uses the conversation's Mac pin or the first staged endpoint by
name. It falls back to the everyday model when that Mac is unavailable.

The regression failed on the original code because the publisher was
called before pairing. With the guard, it passed alongside the other five
focused desktop suites (165 tests total). Verification used Node 24 and
the lockfile's Vitest 4.1.12 with one worker. The tests ran from a scratch
copy on the internal disk after the external-volume install stalled.
The changed source and test files were compared byte for byte before testing.
Targeted ESLint and `git diff --check` passed.

## December 17, 2026 · Mac wake and picker recovery

REQ-MODEL-PICKER-LOCAL-MAC-STALE-UNAVAILABLE-01. The picker could keep
showing this Mac as unavailable after a missed resume even while its plan
facts were fresh. A late suspend suppressed heartbeats, and losing the last
managed-link holder during hostname assignment could invoke native unlink.

Electron focus and macOS activation now use the same Work recovery path as
resume. Foreground Work and picker reads and a network-online edge can also
clear a stale suspend when Electron reports recent user activity. A burst
of reads shares the probe. Only a verified, acknowledged publication can
send an online heartbeat. The acknowledgement refreshes model bootstrap.

If the native managed link remains enabled but the connector has no hostname
after the existing grace period, MCP keeps its hold and retries through the
native Connect proof and relay-config flow. Failed repairs back off from two
to thirty minutes. The existing encrypted credential becomes pending until
discovery and publication succeed again. A previously linked home reporting
an unlink, a revoked link, or a disabled tunnel does not authorize repair.
If an older build already erased the link, native state cannot distinguish
that from an owner unlink. The existing explicit Work off/on action allows
setup again.

Account updates repeatedly invoke activation. Personal floor checks still
run before startup, with one warning per enrollment per continuous failure.
Regression coverage in `main-work.test.ts` and `t3-mcp.test.ts` exercises
missed resume, background wake, cooldown, republishing and concurrent unlink.
Installed acceptance still needs a sleep and wake cycle with Wi-Fi returning
late, followed by a picker check and a successful relay turn on this Mac.
