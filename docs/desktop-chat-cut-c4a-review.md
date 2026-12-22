# Desktop Chat Cut C4A review

REQ-CHAT-NATIVE-ELEMENTX-CUT-50-01 · 2026-12-23

The first cut removed the native sweep dispatcher and its model authorization.
The loopback proxy then forwarded the retired `atum-followup-sweep` alias to
the ordinary gateway. On a protected route it rewrote the alias to the Google
model. Both routes returned 200 against a mock upstream. The proxy now rejects
this alias with 403 before resolving a bearer or contacting the gateway.
The Settings read and save handlers still use the account transport.

Two standalone scripts depend on code outside the app entry points.
`scripts/verify-hiring-task-seam.mjs` needs the public execution descriptor
parser. `electron/matrix/groups/floor-proof.mjs` bundles the group chain and
correction helpers from an in-memory entry point. Keep those dependencies
while the proofs run. The desktop tests now invoke both scripts directly.

The managed-model, desktop proof, sweep settings and setup method suites
passed locally (56 tests). Before integration, run the full desktop checks
and repeat the private overlay import scan on the assembled revision.
