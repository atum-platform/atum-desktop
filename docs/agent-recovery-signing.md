# Agent recovery after an interrupted identity upload

A Mac can have all three private signing keys locally even when the
homeserver never accepted the matching identity. The SDK can skip the next
upload in that state. The native agent setup now checks the signed-in device
and the server's master, self-signing and user-signing keys before storing a
recovery key or starting a backup.

| What the Mac can confirm | Action |
| --- | --- |
| Neither side has signing keys, and storage and backup are empty | Create once and confirm publication. |
| Both sides have the same keys, but the first upload lost its reply | Reuse the identity. Sign this device if needed and wait briefly for sync. |
| Only the Mac has keys | Stop before writing anything. Preserve the local keys and original recovery material. |
| Keys disagree, a device is missing, another recovery setup appeared, or a read failed | Stop. Do not replace a key, rotate a backup or infer that storage is empty. |

The pinned SDK exposes no supported way to re-upload an unpublished
identity after reopening its store without resetting keys. Repeating setup
cannot repair that case. A timeout waiting for the device signature can
be retried after sync. No new login, key reset or change to the owner's
manual recovery flow is part of this change.

## Verification

Run from the repository root with the locked dependencies installed.

```sh
npm run typecheck --workspace apps/desktop
cd apps/desktop
../../node_modules/.bin/eslint --max-warnings=0 src/matrix/{security,owner-recovery-setup.test,agent-backup-restore.integration.test}.ts
../../node_modules/.bin/vitest run --project ui --maxWorkers=1 --no-file-parallelism src/matrix/{owner-recovery-setup.test,security.test,agent-backup-restore.integration.test,agent-trust-identity-import.integration.test,device-isolation.integration.test,decryption-restore.integration.test}.ts
```

The six focused suites passed 78 tests. The integration fixture uses the real
Rust crypto implementation with an in-memory homeserver. It interrupts the
first upload on either side of acceptance, closes the client and reopens the
same device and encrypted store. The separate history test restores an earlier
message on a replacement device. Live sign-in and server policy are separate
release checks.

## Assembly with the current client

The gateway process health update changed its Python reader, test and
notes. The Matrix sources and desktop dependency lock stayed byte-identical
during integration. The same six focused suites and lint command above
cover the combined tree.
