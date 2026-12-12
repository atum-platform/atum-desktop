# REQ-RECOVERY-KEY-SETUP-RESUMABLE-01

Local Desktop implementation on `2fbd032b`, following the first item in
[the restart follow-ups](restart-refusal-honest-1212.md#7-follow-ups-not-in-this-lane).
Acceptance on an installed app and a homeserver remains open.

## What survives Restart, Cmd-Q or a process crash

The quiet first-Mac path still starts only when an assistant needs it. Before requesting
any setup write, main saves the Matrix SDK's generated key and UUID in the existing
`MatrixOwnerKeys` encrypted slot and reads them back. The slot is bound to issuer,
subject and Matrix user. A pending entry (version 2) also names the originating device.
The existing safeStorage and atomic file replacement protect this write. Ordinary
readers see only confirmed entries (version 1). Pending material cannot enter the
legacy record, reveal flow, iCloud mirror, device approval or agent trust.

After initial sync the security queue checks for a pending attempt even if the server
has no default yet. It runs the native-only `ownerRecoverySetup` on the human SDK.
A timed-out request holds its queue position until the actual SDK reply or host teardown.
The update-quit latch remains in effect. Main checks the current host, owner, device and
pending entry again before replacing that slot with a confirmed device-custody key.
A failed promotion leaves the pending attempt available for another verification.
Explicit Forget removes the same slot. The existing typed recovery path remains available.

## How the SDK resumes

The pinned matrix-js-sdk 42.4.0 provides the cryptography and the device store. Its
`ServerSideSecretStorageImpl.addKey` accepts a caller-supplied ID. Reusing the protected
UUID lets a retry recognize a key added before the default was published. Fresh account
data reads bypass the SDK sync cache. Signing discovery compares all three server public
keys with `getCrossSigningKeyId` and refuses unknown or mismatched identities.

* An empty account can bootstrap signing. After signing, setup checks again for competing
  recovery and backup state. A pre-existing key description must pass the SDK's IV and
  MAC check with the pending key before it can become the default.
* A matching default permits completion of partial signing exports via
  `bootstrapSecretStorage({})`, with no replacement key callback. Existing secrets must
  decrypt under the reserved key alone. A backup requires SDK trust and a matching
  cached private key. After an interrupted export the SDK can save that key into storage.
* Only an explicit protocol 404 with `M_NOT_FOUND` permits new backup creation.
  SDK `BackupManager.setupKeyBackup` calls `deleteAllKeyBackupVersions` first, so Desktop's
  SDK fetch adapter refuses backup-version DELETE requests even if another device created
  a version after the last check. Desktop has no authorized backup deletion flow.
* Confirmation checks the active backup version, its trust and private key against
  fresh storage, secret-storage readiness, all three signing secrets, signed device,
  signing identity and current default key. The SDK returns only the verified ID.

## Limits

This preserves the generated key across process interruption on the original device.
It cannot reconstruct lost native vaults or Rust crypto stores. The SDK can persist
signing keys before uploading them, or publish a backup version before caching its
private key. If evidence is insufficient to resume either interval safely, the attempt
stays pending. No identity reset, backup deletion or second key is attempted. A device
change, conflicting default, ambiguous response or unreadable vault also blocks automatic
promotion. Matrix offers no atomic transaction across these operations. Concurrent
clients racing in the last interval between a read and a write cannot be serialized by
the local security queue. The store's existing rename semantics cover process restarts,
without an additional guarantee for power loss. The person-led Settings flow still
requires the existing saved-key confirmation and cannot start setup over a pending key.

## Local evidence

Only synthetic fixtures were used. The SDK adapter tests use local Matrix secret-storage
cryptography with in-memory signing, backup and account data. They recreate the adapter
after each of eight committed writes, then verify a completed retry does no further
writes. Native tests reopen a temporary encrypted store using a stand-in for safeStorage.
They cover failed staging, read-back, failed promotion, account and device switches,
late replies, queue timeouts, sync readiness, conflicts and explicit forget.

From `apps/desktop`, 259 tests passed across the following 12 Vitest files with
`--no-cache --configLoader runner --maxWorkers=2`.

* `electron/matrix/{owner-recovery,owner-keys,owner-unlock,main-owner-unlock-retry,main-restart-warnings,security-queue,ipc-policy}.test.ts`
* `src/matrix/{security,secret-storage,owner-recovery-setup,media,sdk-host-queue}.test.ts`

Focused TypeScript syntactic and semantic checks on the changed files passed under
the renderer and Electron configurations. ESLint reported no errors. Existing spacing
warnings remain. No install, app build, live account, networked SDK, release or CI run.

The synthetic local signing flag is named localSigning to distinguish it from
the server signing flag. The earlier property access resembled a local network
hostname to the public identifier check. No policy exception was added.

## Integration verification

The full Electron project caught a narrowing issue in the versioned vault
reader. After handling version 2, the reader now requires version 1 before
reading confirmed fields. The malformed-record test also checks missing
and unknown versions. The Electron project typecheck and all 259 focused
tests passed after the correction. No live profile was accessed.

## R1 correction for signing back in

The previous device's unfinished record no longer throws on every unlock
after the account signs back in on a new Matrix device. Only the original
device can continue setup writes. For the same account on a new device,
an existing published default matching the protected ID can be restored.
The SDK checks the current key ID and verifies the signing identity,
device signature, secret storage, backup version, trust and key match before
promotion. Main verifies the current owner and pending entry again.

An absent default allows the normal person-led Settings setup subject to
the SDK's existing creation checks. Quiet creation cannot overwrite the
previous attempt. A conflicting or incomplete published recovery requires
the person's key. The app never silently discards the previous entry.
Both sign-out surfaces allow explicit Forget for a pending entry without
claiming that it is confirmed or available from iCloud. Forget defaults off.

The reopening test and two sign-out dialog controls failed on 0dc0f939.
The correction passed 282 tests across 13 suites, including sign-out and
a synthetic second device restoring a matching setup without creating a
new identity, default or backup. The full SDK is not run against a live
account. Offline or ambiguous server state may still require a retry.

## Integration on December 12

Merged Desktop main at 3f350719 after the independent second review cleared d7396691. The intervening panel and Preferences changes touched no recovery files. Installed-client acceptance remains outstanding.
