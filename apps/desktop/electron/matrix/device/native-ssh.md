# Native Mac setup

The adapter uses Hermes SSH through macOS Remote Login, the existing device
enrollment epoch, and the authenticated S1 owner session. It registers the host
with `ssh_prepare` / `ssh_enroll` and reconciles validated ed25519 agent keys in
one scoped `authorized_keys` block every minute while the app runs. Bytes outside
the block survive rotation and revoke. SSH directory/file modes are 700/600.

On S2 accounts, both this Native SSH link and the Device Hub WebSocket link
(`DeviceConnection` / `DeviceService` over `wss://devices.atumplatform.com/v1`)
run independently alongside each other whenever the authenticated roster has an
active cloud-answering agent (including `runtime: 'hermes'`). Native SSH carries
shell (`terminal`) and Work plan delegation, while the Device Hub link carries
structured file tools, GUI `computer_use` (through `GuiBroker`, menu-bar Stop,
and audit), `device_send_file`, and hub fleet presence without surfacing legacy
S1 hub repair banners. The per-Mac “Assistants can use this Mac” switch controls
both links. Disconnect fences work immediately and prevents automatic hub
redial, including after restart. Connect rechecks the current roster. A failed
SSH health check alone does not disable the hub. On wake, main rechecks
the roster after clearing the sleep state so a refresh during sleep cannot
strand the link. The roster, enrollment, native SSH and Settings tests cover
the off switch, saved choice, reconnect and wake ordering.

## Tunnel packaging and ownership

Both Matrix packaging configurations run `scripts/stage-cloudflared.mjs` before
packing. It downloads Cloudflare's Apache-2.0 2026.11.0 archive, verifies the pinned
SHA-256 and target Mach-O architecture, and stages `cloudflared` beside the other
unpacked, signed helpers. Unsupported architectures and missing/corrupt helpers
fail packaging. The running app uses only that packaged executable.

One per-user LaunchAgent (`com.atum.desktop.native-ssh`) invokes cloudflared
directly with `KeepAlive`. launchd owns recovery. Setup installs the job
idempotently, including recovery from interrupted bootstrap. A changed app path
or old shell-wrapper configuration replaces the job. The app has no tunnel PID,
metrics port, readiness probe or restart supervisor. `connected` reports successful
setup and registration. Cloudflare ingress must route the prepared hostname to
`ssh://localhost:22`.

The token is an atomic 600 file within a 700 Application Support/Atum/native-ssh
directory. Only its path appears in launchd arguments. Sign-out and disconnect
attempt remote revoke, launchd removal, managed-key removal and token deletion
independently. Cleanup also removes the previous adapter's Keychain item and shell
wrapper. A cleanup failure remains retryable. Managed sessions opened with the
revocable authorized-key command close on withdrawal (see containment below).
Remote Login remains the owner's system setting.

## Window adapters

Settings reads the setup result when opened, after actions and on window focus.
Remote Login offers Allow…, with Open Settings after an unsuccessful administrator
prompt. Other existing copy, controls and layouts are preserved. The renderer
has no polling timer or speculative settling period.

The Full Disk Access reminder is acknowledged only after Settings opens
successfully for the enrollment that offered it. The existing encrypted outcomes
store persists `native-ssh:full-disk-access-hint:<deviceServiceId>:<enrollmentEpoch>`.
Reconnects and restarts preserve acknowledgement. Each new epoch offers it again.
Opening Settings acknowledges the reminder and supplies no evidence about TCC.

The authenticated owner's agent messages retain Hermes's command and reason.
The card responds with an event-specific ✅ / ❌ reaction. The sender's seeded ✅
is the waiting signal. Its absence closes the card immediately, with no timed
reaction-seeding lifecycle. Approve performs a fresh Electron Touch ID prompt.
Where Electron cannot offer Touch ID, the existing native helper's `presence`
command uses zero-reuse LocalAuthentication with the Mac password fallback.
The password path refuses biometric-capable hardware and returns success without
loading keys or creating a signature. Cancellation
sends no reaction. This flow has no GUI-broker pause coupling.

## Verification

Focused Vitest covers setup, key rotation/revoke, cleanup, protected token files,
restarts and epoch-scoped acknowledgement, presence cancellation and fallback,
and the two renderer adapters. Packaging tests cover digest rejection and target
staging. The helper can be compiled without invoking a system prompt. Real
launchd installation, live tunnel reachability and native authentication remain
installed-app acceptance work. Tests use temporary homes and mocked process calls.

### ChatGPT relay forced command (removed 2026-11-22)

The SSH ChatGPT relay, its forced-command helper (`atum-chatgpt-relay`), its local socket and its device-frame handler are removed
(self-work plan §12; `docs/work-subscriptions.md`). A task on the owner's plan now runs as a Work session on the Mac, through the Work gate.
What remains of this section's contract is the fail-closed half: the desktop still requests
`{"operation":"ssh_authorized_keys","purposes":true}`, but a list that carries a `relay` row (or any purpose other than `shell`) is refused whole before
anything is installed, and `managedKeys` writes shell keys only, replacing any earlier managed block (so an old forced-command line is
overwritten at the next reconcile). A `ChatGptRelayRequest` device frame is answered `refused 403 relay_disabled`. The text below is
kept only as the record of what the old contract was.

<details><summary>The old relay contract (historical, no code behind it)</summary>


The desktop requests `{"operation":"ssh_authorized_keys","purposes":true}`.
The plain operation returns only shell rows in the legacy three-field shape.
Unknown purposes are refused before installation. An `ssh_authorized_keys` row with
`purpose: "relay"` binds its existing `agentId` to the current signed-in owner
principal and this Mac's enrollment epoch. Missing purpose and `"shell"` retain
the terminal restrictions. Full reconciliation replaces both purposes; a removed
relay row immediately leaves the live binding list and cancels its socket calls.
Sign-out clears both purposes through the existing disconnect path.

Packaging compiles `native/chatgpt-relay.swift` into `atum-chatgpt-relay` beside
cloudflared in `app.asar.unpacked`. Its forced command takes only owner UUID,
agent UUID and enrollment epoch. It never reads `SSH_ORIGINAL_COMMAND`, accepts
no socket path, and locates the account home via `getpwuid`. It sends one JSON
envelope after stdin EOF, then reads one response through EOF. Both wire
directions are capped at 800,000 bytes; there is a 65-second I/O deadline and a
70-second hard process deadline.

The running desktop serves `~/.atum-chatgpt-relay/relay.sock` (0600) in a directory
owned by the account (0700). Unsafe directories, symlinks and non-socket files
are refused. The existing saved relay enablement, live account authority,
owner/agent/model checks, relay revision authorization, expiry, replay fence and
account-local Hermes process apply to both transports. SSH replaces only the
device-session admission check with the reconciled owner/agent/enrollment-epoch
binding; `connectionId` remains a syntactically valid legacy envelope field.
No token crosses the socket or SSH. The existing cloud training-confirmation
admission remains required; this adapter creates or resets no confirmation.

No app or disabled relay means no listening socket. Before submission the helper
returns `{state:"refused",status:503,code:"unavailable",retryable:true}`. Once a
write starts, loss/timeout/oversize fails without retry permission. Host code must
map pre-submission unavailable to its existing fallback and never replay an
ambiguous submitted call. Host/platform wiring and installed-Mac qualification
are separate steps; the device-hub path remains until that parity is verified.


</details>

Validation uses mocked filesystem/socket tests plus a compiled Swift helper and
real Unix sockets under a temporary home, with fake inference. No real SSH keys,
LaunchAgents, settings or provider calls are needed.

## B1 canonical hostname repair — 2026-11-18 (built, not live)

Owner request: implement bounded engineering fix B1 from the November 18 release
audit in the existing native Mac checkout; parent owns assembly and activation.
This checkpoint fixes setup/enrollment source and tests only. Installed acceptance
and live SSH proof remain open; no route, DNS, Access or token was changed live.

Existing primitives inventory / immutable contract evidence:

- `native-ssh.ts`: authenticated `ssh_prepare` and `ssh_enroll`; existing protected
  token file, serialized reconciliation, signed enrollment identity/epoch and
  encrypted `outcomeStore` supplied by `matrix/main.ts`.
- Platform origin/main `aa9a421828a5596558b278ef8542ca384187c802`,
  `apps/shell/src/lib/mac-cloudflare.ts`: `macHostPrefix`/`macHostSuffix` and
  `macProvisioner.prepare` return `mac-<opaque 32-hex label>.atumplatform.com`.
  The label is registry state, not a UUID transform. `prepare` disconnects and
  rotates an existing connector before obtaining its token.
- Activation source `4264325779` has the same prepare behavior and owner route
  in `apps/shell/src/lib/device-services.ts`. Its presence is not deployment proof.
- `0513_native_mac_cloudflare.sql` binds enrollment to the prepared route and
  current owner/device epoch; `device-services.ts` exposes no owner read-only
  hostname lookup. The controller-only `list_native` metadata contract is not
  an owner credential path and must not be called using the desktop session.

The client now accepts the authenticated prepare hostname only for the default
platform namespace and exact opaque-label shape; rejects nested/foreign hosts,
URLs, ports, paths and trailing whitespace; and sends the canonical hostname
unchanged to enrollment alongside the existing local ed25519 host key. Custom
platform hostname profiles require a separately reviewed client configuration;
they are not implicitly trusted by this production client.

The existing encrypted settings store persists
`native-ssh:route:<ownerUserId>:<matrixDeviceId>:<deviceServiceId>` with the host
and SHA-256 digest of the tunnel credential, never the credential itself. The
secret remains solely in the existing 0600 token file. Matching metadata lets
restart and epoch rotation reuse the token without prepare. Epoch changes still
force enrollment with the current host key and device epoch. A new token requires
new matching metadata; stale/interrupted writes cannot associate it with another
route. Sign-out/revoke clears metadata independently with the existing token,
managed-key and LaunchAgent cleanup. No new persistence service or platform API.

Recovery as of 2026-11-28: an existing token with absent, corrupt or
digest-mismatched metadata stops the old job and retries prepare under the
current authenticated owner and device enrollment. Prepare rotates that device's
tunnel credential, so valid matching metadata continues to reuse the token. The
registry's `not_prepared` enrollment refusal invalidates cached metadata so that
the next normal reconciliation can repair it. Other registry refusals retain
the normal retry behavior. An explicit Disconnect remains off across restarts.

The enrollment fixtures now use the current platform-shaped opaque hostname
rather than the legacy `founder.mac`/UUID shape. They are adapted cross-contract
fixtures, not claimed byte-identical copies of older platform spec fixtures.
Focused tests exercise first setup, restart, epoch change, explicit revoke/route
rotation, sign-out, metadata write failure, corrupt/mismatched metadata, owner and
Matrix-device isolation, malformed/foreign prepare and unchanged shell/relay key
restrictions. Temporary homes and mocked authenticated HTTP/processes only.

Packaging/activation handoff:

1. Parent assembles this source into the Matrix Electron main bundle
   (`scripts/bundle-electron-main.mjs` → `matrix-main.mjs`) and packages/signs it.
   This patch changes no Swift/Python runtime, cloudflared version/digest,
   LaunchAgent arguments, forced command, release manifest or build scripts.
   Updating scripts or a Python-only runtime cannot activate this fix in an old
   installed Electron bundle. Existing native helpers must still be staged/signed.
2. Preserve the existing installed app/settings/token for rollback. Prefer a
   fresh authorized test device; for legacy missing metadata use the explicit
   recovery above, with awareness that revoke/prepare invalidates the old token.
   Rolling back the app does not restore a revoked token or fix its old hostname
   derivation; re-enrollment under the fixed client may be needed.
3. Parent verifies the authenticated prepare host matches platform registry,
   Access wildcard and DNS, then proves host-key-pinned terminal/file read/write
   in a safe temporary directory, restart/epoch rotation, revoked/foreign keys,
   sign-out, sleep/wake and app replacement using the installed app. No live
   route calls or inference were performed for this checkpoint.
4. Capacity discrepancy for assembly: this owned base `8aa853e16` still has
   800,000-byte caps in `native/chatgpt-relay.swift`, `chatgpt-relay-socket.ts` and
   `chatgpt-relay-process.ts`; it does not contain the stated 16 MiB relay change.
   This fix leaves every relay cap and forced-command behavior untouched. Parent
   must retain the separately assembled 16 MiB work and validate it there.

Local validation for B1 (2026-11-18):

- `vitest run --project electron electron/matrix/device/native-ssh.test.ts electron/matrix/device/chatgpt-relay.test.ts electron/matrix/device/chatgpt-relay-socket.test.ts`:
  3 files, 71 tests passed; all network/process paths mocked, no live route call.
- Desktop `npm run typecheck`: passed, including client boundary, renderer,
  consumer browser, Electron and E2E TypeScript projects.
- ESLint on `native-ssh.ts` and `native-ssh.test.ts`: passed without warnings.
- Desktop `npm run lint`: blocked by the existing
  `cloud-agent.ts:73` `@typescript-eslint/consistent-type-imports` error (inline
  NativeSshRequest import annotation present unchanged at base `8aa853e16`), plus
  existing package warnings. Left the adjacent shared transport file unchanged.
- `git diff --check`: passed. No packaging, live SSH/launchd, native prompt,
  DNS/Access, cloud deployment, provider call, PR/CI or push performed.

## macOS login names

Enrollment preserves the spelling of the short account name, including uppercase letters. The first character must be an ASCII letter or underscore. Subsequent characters can also include digits or hyphens, up to 32 characters total. Deploy compatible server-side enrollment validation before releasing the client.

## Setup step reasons and Disconnect

Native SSH reports the failing step (`prepare`, `authorized_keys`, `write_keys`,
`start_tunnel`, or `enroll`) through the existing `matrix:native-ssh` IPC.
The view contains the step and an allowlisted code. Main logs the same pair.
Registry response text and process messages stay out of both. The saved token
and the enrollment-scoped Full Disk Access reminder retain their existing
recovery and acknowledgement rules.

After a relaunch with an enrolled device, the adapter reconciles immediately
and every minute. The log now distinguishes successful setup, missing
enrollment, unavailable localhost port 22, saved Disconnect, and stale route
metadata. A successful setup means the registry accepted enrollment and launchd
started the job. The agent checks end-to-end SSH availability separately.

The current Connections row calls `nativeMac.ssh('disconnect')`. C4 can call
the same action from its Connections pane. This action disables automatic
reconnect for the signed-in account on this Mac, revokes the SSH route and
removes the local tunnel, managed keys, token and route metadata. It also cuts
off delegated plan use and withdraws this Mac's acknowledged Work plan fact
through the existing Work publisher, even if Work is stopped. Missing plan
facts or a missing Work ledger require no platform call. The publisher withdraws every acknowledged native plan.
The action preserves provider sign-ins.

Window focus uses `nativeMac.ssh('refresh')`, which respects the native service's
saved Disconnect setting. Only an explicit Connect restarts setup and resumes
plan-fact publication. Connecting a plan grants all account assistants use,
including scheduled turns (Q1/Q2); the per-Mac switch is the off switch. A failed revoke or withdrawal stays visible as a retryable Disconnect,
including after an app restart.

Verification uses mocked owner responses, process calls and Work reports, plus
temporary homes and real Work ledgers. The focused tests cover all five failing
setup steps, credential redaction, cleanup and retry, focus and restart after
Disconnect, and published fact withdrawal.


## Session containment — 24 November 2026 (built, not live)

Native OpenSSH [authorized_keys command=](https://man.openbsd.org/sshd.8#AUTHORIZED_KEYS_FILE_FORMAT)
provides per-key attribution without changing system sshd configuration or unrelated keys.
`native-ssh-system.ts` writes a private Perl/POSIX supervisor and per-key epoch
markers beside the existing tunnel token custody. macOS's Perl must exist before
keys are installed. Authorized keys retain all forwarding prohibitions and add
`no-user-rc` plus the forced supervisor command. The supervisor executes the
original command through the login shell, or starts the login shell interactively;
command bytes are not re-encoded. It checks the matching epoch every 250 ms.
Missing or changed authority closes only its attributable descendant process tree,
then ends the SSH channel. Re-grant generates a different epoch; old channels
cannot regain authority. Ordinary refresh preserves the current epoch.

Removing a key clears its marker before the authorized_keys rewrite. Stopping
invalidates all session markers and attempts launchd bootout independently, even
when one cleanup fails. Tunnel job replacement during routine setup uses a
transport-only stop so it does not revoke freshly written markers. Corrupt key
blocks, symlink fences, account scoping, forwarding restrictions and token cleanup
remain intact. Remote withdrawal is observed through the existing one-minute
reconciliation; the local off action withdraws immediately.

Limits: pre-wrapper sessions cannot be retrospectively attributed safely; drain
them during upgrade before claiming revoke closure. A shell running as the OS
login user can deliberately detach work, kill its supervisor or alter user-owned
markers. This is bounded session cleanup, not confinement of malicious OS-user
code. A dedicated account or privileged OpenSSH session boundary is required for
that stronger promise. Do not remove the cloud's existing full-runtime authority
stop on the strength of these local tests. Real sshd PTY/job-control, SFTP subsystem,
multiplexing, two keys/owners and restart acceptance remain required before release.
No real Mac authority, sshd configuration or administrator prompt was exercised.

Source base: origin/main before the Mac repair PR. Minimal unavoidable overlap
with that repair is `native-ssh.ts` managedKeys signature/formatter only; keep its
shell-only projection and recovery edits during assembly. Most new work is the
system adapter and new session module/tests.

Verification (Node 22, existing shared dependencies only):
- `vitest run --project electron electron/matrix/device/native-ssh-session.test.ts electron/matrix/device/native-ssh.test.ts`: 94 pass, exit 0. Real temporary filesystem and Perl/shell subprocesses; key withdrawal and stop close commands/descendants while unrelated processes survive; quoted paths, normal command exit status, epoch retention and stale-epoch refusal covered.
- `tsc -p tsconfig.electron.json --noEmit --tsBuildInfoFile <temporary-file>`: exit 0. Initial `--incremental false` invocation exited 2 because composite projects require incremental compilation; corrected invocation above passes.
- Focused ESLint: exit 0. `git diff --check`: exit 0.
- Public guard is run against the committed source separately and reported in the final handoff.

No push, PR, CI, deployment, cloud/prod access, credentials or nested agents.

## Steady-state helper verification and text-file I/O

Each routine refresh continues to read and SHA-256 verify every byte of both
the bundled `cloudflared` helper and the staged `cloudflared-<digest12>` copy
without relying on `stat` shortcuts or digest caches. Verification now streams
through a single reused 256 KiB buffer instead of loading whole multi-megabyte
buffers on the main thread, keeping peak memory and event-loop stalls low while
still catching missing, truncated, or same-length corrupted bytes.

On cold install or repair, the helper streams fresh 256 KiB chunks directly
through the shared `writeFileDurablyAsync` helper (`work/session/files.ts`,
which owns exclusive `O_NOFOLLOW` temp creation, `0755` mode, `fsync`, atomic
`rename`, failure cleanup, and directory sync), hashing each chunk as it is
yielded and aborting before commit if the source length or SHA-256 changed
mid-copy. Staged binaries with wrong permissions (including special bits) are
repaired to `0755`, while hardlinked, foreign-owned, or damaged staged files
are atomically replaced; symlinks remain refused.

Routine key reconciliation skips durable temp-file/fsync rewrites of
`session.pl` and `~/.ssh/authorized_keys` only when the existing file opened
with `O_NOFOLLOW` is a single-link regular file owned by the current user, has
exact mode `0600` (including zero special bits), and already matches the exact
expected UTF-8 bytes. Any byte, permission, link-count, owner, or file-type
drift triggers the existing atomic durable repair while preserving unrelated
lines outside the managed block and refusing symlinks. Token handling, refresh
schedules, readiness checks, key lifecycle, and revocation semantics are
unchanged.

### Rechecking unchanged helper state

From `apps/desktop`, run `node ../../node_modules/vitest/vitest.mjs run
--maxWorkers 1 --no-file-parallelism --project electron
electron/matrix/device/native-ssh.test.ts
electron/matrix/device/native-ssh-session.test.ts
electron/work/session/files.test.ts`. The fixtures use temporary homes and
substitute the service manager. Check both repeated refresh and repair after a
changed file. Stable content alone is insufficient when the mode is wrong.

Use the `node:fs/promises` overload `writeFile(handle, data)` for the
exclusive temporary file. It accepts an asynchronous sequence in the pinned
Node type declarations and keeps the original file descriptor open for
sync. Run `npm run typecheck --workspace apps/desktop` from the repo root
alongside the runtime tests.

The macOS command and Drive tests await the same temporary directory
lookup as Desktop startup before caching the first sandbox profile.
Without it, both `mktemp` and a control write to a test folder outside
the temporary home fail. The tests keep the production policy and the
original assertions.

Revocation tests check the detached group and the reported child with the
same three-second deadline used for orphan cleanup. A supervisor can exit
before the OS finishes removing its children. A failed process listing
can no longer count as evidence that the command is gone.
