# Multi-Mac Work failover: Desktop (D0, D1, D2)

`REQ-MULTIMAC-T3-FAILOVER-01`. Desktop part only. Nothing here is live until the platform and Work parts ship.

## What changed

**D0: trust between the owner's Macs**

- A Mac signs `work_desktop_peer_host_set`, `_host_clear`, `_assertion_mint` and the new `_check` with its enrolled
  identity key (`electron/work/peer/proof.ts`, contract `atum.work-desktop-peer/1.1`). It never creates a key to do so.
  Without a usable key nothing is published or minted.
- A verified assertion gives a full binding (`electron/work/peer/binding.ts`), not only a caller id. Each assertion works
  once, also across a restart (`work/peer-assertions.json`).
- Work asks `POST /desktop-peer/check` on the loopback connector before each peer action. Desktop asks the platform as the
  target Mac. No answer is cached. No answer means refused.
- Peer access that ended is kept in `work/peer-revocations.json` until Work confirms it
  (`electron/work/peer/revocations.ts`): a removed or re-enrolled Mac, a new route, sign-out, "Disconnect this Mac",
  device revocation and company restriction. Sleep, quit, turning Work off and outages are not removals.
- The MCP credentials from #417 (`sidecar/forward-grants.ts`, `sidecar/t3-mcp.ts`) are untouched. Peer cleanup never reads
  or writes them.
- `readRelayPriority` and `setRelayPriority` return a result with the platform's status (400, 403, 409 or 503). A failure is
  never an empty order. Known Mac rows carry `priorityRank`, and a change to the order alone changes the peer snapshot's
  revision.

**D1: Settings › Connections › AI plans › Mac priority**

- `src/app/settings/mac-priority-{store,section,copy}`. Move up, move down, remove, Reset to Automatic. A save names the
  revision it was made from. On 409 the newer order is loaded and nothing is saved again without the owner.
- After any refused or lost save the order is read again before anything is said about it.
- "Company only" comes only from that Mac's own Work floor record. A missing fact reads "Status unknown".
- The model picker and the assistant card say when an assistant is pinned to one Mac and ignores the order.

**D2: "Answered on {Mac}"**

- `shared/matrix-served.ts` reads exactly `{version: 1, place: "mac", deviceServiceId}`. `src/matrix/message.ts` takes it only
  from a final answer as first sent and held by the server. `src/matrix/app.tsx` then requires the account's own assistant,
  the owner-private room and the owner's own question. The name comes from the owner's device list
  (`src/matrix/owner-macs-store.ts`). An unknown or unnamed Mac draws nothing.

## Loopback contract with Work

| Call | Request | Reply |
|---|---|---|
| Work → `POST /desktop-peer/verify` | `{assertion, environmentId}` | 200 `{ok: true, callerDeviceServiceId, owner, callerKind, callerDeviceId, callerEnrollmentEpoch, targetDeviceId, targetEnrollmentEpoch, targetRouteEpoch, targetEnvironmentId, assertionId, expiresAt}`, else 401. `expiresAt` is epoch milliseconds. A phone also gets `mobileSessionRef`, which is its assertion id |
| Work → `POST /desktop-peer/check` | `{version: 1, action, binding}`. The caller may be named `callerDeviceId` or `callerId` | 200 `{ok: true, status: "current", assertionId}`, 200 `{ok: false, status: "revoked", reason, assertionId}`, or 503 `{ok: false, status: "unavailable", assertionId}` |
| Desktop → `POST /atum-work/desktop-peer/revoke` | `{version: 1, id, owner, targetDeviceId, callerDeviceId, keep, issuedBefore, reason}` with the connector bearer | 204 confirms. Anything else stays owed |

Reasons: `device_removed`, `epoch_changed`, `route_changed`, `signed_out`, `host_withdrawn`, `company_restricted`,
`session_revoked`. The check also answers `revoked` for access that ended here, so Work learns of it without the notice.

## Decisions

- The desktop has no unsigned fallback. The platform must ship first, because an older one refuses the signed shape.
- Languages other than English and Vietnamese show the English strings. No other copy is approved.
- The locked `drag_handle_a11y` string is unused: there is no drag, only buttons.
- A Mac in the saved order that is no longer on the account stays listed without its name, so the owner can remove it.
  The platform refuses to save an order that names it.

## Known limits

- Every checked action costs one signature and one platform call. Measure both with a real Secure Enclave key while a peer
  streams.
- Not tested here: two real Macs, a real tunnel, the real platform SQL, or the Work server's side of the loopback calls.

## Checks

```sh
cd apps/desktop
npm run typecheck
npx vitest run --project electron electron/work/peer electron/work/connector electron/work/surface electron/work/sidecar electron/matrix/main-work.test.ts
npx vitest run --project ui src/app/settings src/matrix/message.test.ts src/matrix/owner-macs-store.test.tsx src/matrix/model-picker.test.tsx src/matrix/assistant-card/model-destinations-row.test.tsx src/matrix/app.test.tsx
npx vitest run shared/matrix-served.test.ts
npm run build
```

## Unified gate, 22 December ICT

The owner-authenticated 1.1 directory returns confirmed company restrictions.
An unreadable or duplicate row makes the snapshot incomplete. A failed read
stays at revision zero even when the order is known. A restricted host cannot
be exchanged, and its peer sessions are explicitly revoked on discovery.

The phone reference on authenticated loopback is the signed assertion ID.
Work returns it as mobileSessionRef. Reject a mismatch before consulting
the platform, which alone resolves it to the admitting account sessions.
The target still checks each batch online. Work groups waiting output for
250 ms and rejects an in-flight approval superseded by revocation.

The relay's original m.text answer carries an io.atum.turn UUID, its direct
reply relation and io.atum.served. A legacy io.atum.result or status notice
does not establish that this Mac answered. Sender, owner and room checks
remain at render time. The #417 grant and MCP implementations are unchanged.

Work 0.1.50 is the local arm64 candidate from 62321777de50666a63f9c3f1eb31ac52db091443.
The packer's SHA-256 matched the archive, packaged loopback pairing passed,
and stageWorkRuntime verified the pinned archive, architecture and theme.
This is an ad hoc local candidate. No release or installation was performed.

Run the checks listed above plus the stage-work-runtime Vitest suite,
ESLint on changed files, and scripts/public_guard.py against the parent
of the feature. Real cross-Mac and live account tests remain release work.

The final focused Vitest run passed 1,619 tests. Its two resource-dependent
sidecar tests passed separately with ATUM_WORK_TEST_RESOURCES pointing to
the newly staged arm64 runtime and the review's Python 3.14 environment.
Typecheck passed. ESLint reported warnings and no errors.

The attribution test reuses the existing public turn fixture.
