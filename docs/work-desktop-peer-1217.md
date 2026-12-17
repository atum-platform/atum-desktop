# Work desktop machine picker, main process and preload

REQ-WORK-CODE-MACHINE-PICKER-01 implements the Desktop portion of
`atum.work-desktop-peer/1`. This is a local build checkpoint. Release still
requires the matching Work sidecar, Platform migration 0657 and two-Mac verification.

## Personal host

Matrix Work starts discovery alongside existing publication. The peer holder
reads the shared managed link after the initial MCP attempt so the two consumers
do not independently create a new tunnel. With plan reporting disabled, peer
publication can acquire the link directly. Desktop reads the verified child's
environment descriptor over loopback. It publishes a 45-minute lease, renews
after 20 minutes, and rechecks after wake, network recovery and tunnel changes.
Only the personal sidecar with a private connector gets
`ATUM_WORK_DESKTOP_PEER_ENABLED=1`. Company children use their existing isolated
environment and connector.

The authenticated connector accepts `POST /desktop-peer/verify` with
`{ assertion, environmentId }` and returns `{ ok: true, callerDeviceServiceId }`
on success. Admission requires the current personal account, child, enrollment,
route, environment and acknowledged lease. It verifies the pinned issuer's
Ed25519 signature using the existing JWKS cache with strict key validation.
Replay records survive child changes, are pruned on admission and cover at
least 90 seconds including any remaining clock tolerance. Sign-out, revocation,
unlink, Work disable and quit fence local admission synchronously. Remote
withdrawal follows any pending write and is best effort. A missed clear
expires with the lease.

## Caller

The Work owner frame can invoke `getPeerEnvironments()` and
`refreshPeerEnvironments()` on `window.atumWork`. Main revalidates the frame
after asynchronous work. Both methods return a numeric revision and sanitized
peer rows. The Platform implementation also uses a SHA-256 directory revision,
so Desktop accepts that form and maps its first 52 bits to a numeric change
tag. Treat it as an equality token. Enrollment epochs can start at zero.

The existing 30-second heartbeat drives polling. Explicit refresh bypasses
the in-memory bootstrap cache for one-use pairing credentials. A successful
mint must match the directory's device, epochs, environment and HTTPS tunnel
origin. Exchange sends only the assertion, forbids redirects and credentials,
and limits replies to five seconds and 16 KiB. Discovery errors yield an empty
snapshot and a failed exchange only affects its own row. No assertion, owner
bearer or raw Platform response is projected to Work.

## Local verification

The 17 focused Vitest files passed all 272 tests, including 56 peer tests.
Electron TypeScript passed. ESLint found zero errors on 23 TypeScript files
and 408 warnings on unchanged lines. The tests use generated Ed25519 keys,
a loopback connector, and mocked Platform and tunnel responses. They do not
exercise a deployed two-Mac sign-in. The coordinator should verify both
directions with two enrolled Macs, including wake, switch, unlink, and the
one-time bootstrap exchange through Work's native OAuth flow.

## Changed files

- `apps/desktop/electron/matrix/main-work.test.ts`
- `apps/desktop/electron/matrix/main-work.ts`
- `apps/desktop/electron/work/bounded-text.ts`
- `apps/desktop/electron/work/company/company-work-host.test.ts`
- `apps/desktop/electron/work/company/teammate-client.ts`
- `apps/desktop/electron/work/connector/http.test.ts`
- `apps/desktop/electron/work/connector/http.ts`
- `apps/desktop/electron/work/peer/admission.test.ts`
- `apps/desktop/electron/work/peer/admission.ts`
- `apps/desktop/electron/work/peer/host.test.ts`
- `apps/desktop/electron/work/peer/host.ts`
- `apps/desktop/electron/work/peer/platform.ts`
- `apps/desktop/electron/work/peer/runtime.test.ts`
- `apps/desktop/electron/work/peer/runtime.ts`
- `apps/desktop/electron/work/phone/admission.ts`
- `apps/desktop/electron/work/sidecar/host.test.ts`
- `apps/desktop/electron/work/sidecar/host.ts`
- `apps/desktop/electron/work/sidecar/managed-link.ts`
- `apps/desktop/electron/work/sidecar/peer-contract.ts`
- `apps/desktop/electron/work/sidecar/preload.test.ts`
- `apps/desktop/electron/work/sidecar/preload.ts`
- `apps/desktop/electron/work/sidecar/process-settings.test.ts`
- `apps/desktop/electron/work/sidecar/process.ts`
- `docs/work-desktop-peer-1217.md`
