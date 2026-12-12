import type { MatrixSdkCommand } from '../../shared/matrix'
import type { MatrixOwnerRestore, MatrixOwnerStatus, MatrixRecoveryCheck, MatrixRecoveryKey } from '../../shared/matrix-security'

/**
 * The owner's recovery key on a first Mac (golden path §3 step 0; owner decision
 * 2026-10-04): made quietly the first time the assistant needs it, kept in this Mac's
 * protected storage (the account vault, encrypted by safeStorage with a key the macOS
 * Keychain holds for this app only), so the first hello is never held behind a recovery
 * step. The person writes it down later: Settings › Privacy & Security, or before signing
 * out (sign-out.tsx). A second Mac still asks for it, because the account already has one.
 *
 * Matrix owns the key's cryptography: the human SDK's own `recoveryCreateKey` and
 * `ownerRecoverySetup`, which refuse to replace any recovery, signing identity or key backup the
 * account already has. The key is never logged, printed or sent anywhere but the SDK.
 */
export interface MatrixOwnerRecoveryPort {
  /** The key this Mac already keeps for the account, if any. */
  remembered(): string | undefined
  /** Whether the account has a recovery key on the server (synced account data); unknown
   * until the person's first sync. */
  storage(): 'present' | 'absent' | undefined
  /** The human SDK (main → SDK only). */
  command(value: MatrixSdkCommand): Promise<unknown>
  pending(): MatrixRecoveryKey | null | undefined
  previous?(publishedId: string): MatrixRecoveryKey | undefined
  stage(made: MatrixRecoveryKey): void
  /** Replaces only this pending attempt, after authoritative SDK confirmation. */
  remember(key: string, keyId: string): void
  /** Throws once the account, device or SDK this work belongs to has changed. */
  assertCurrent(): void
}

/** The longest key the SDK's recovery format produces, with room to spare. */
const KEY_MAX = 256

/**
 * The owner's key for the assistant's trust step: the one this Mac keeps, or (on a first
 * Mac, whose account has no recovery yet) a new one made and kept now. `undefined` means the
 * account's key lives elsewhere: the person enters it on this Mac (recovery_required).
 */
export async function ensureMatrixOwnerRecovery(port: MatrixOwnerRecoveryPort): Promise<string | undefined> {
  port.assertCurrent()
  const remembered = port.remembered()

  if (remembered) {
    return remembered
  }

  const storage = port.storage()

  if (storage === undefined) {
    // Not synced yet: never guess "first Mac" (that would offer to replace a real key).
    throw new Error('matrix_recovery_unknown')
  }

  const pending = port.pending()

  if (pending) {
    return finish(port, pending)
  }

  if (pending === null || storage === 'present') {
    return undefined
  }

  let made: MatrixRecoveryKey | null

  try {
    made = (await port.command({ kind: 'recoveryCreateKey' })) as MatrixRecoveryKey | null
  } catch (error) {
    // The account already has a signing identity or a key backup this Mac cannot see the key
    // for: never replaced. The person uses their key here instead (recovery_required).
    if (error instanceof Error && error.message === 'matrix_recovery_exists') {
      return undefined
    }

    throw error
  }

  port.assertCurrent()

  if (
    !made ||
    typeof made.id !== 'string' ||
    !made.id ||
    typeof made.key !== 'string' ||
    !made.key ||
    made.key.length > KEY_MAX
  ) {
    throw new Error('matrix_recovery_invalid')
  }

  // Synchronous, protected write and read-back. On failure the SDK's short-lived
  // staging buffer is disposable. No remote mutation has been requested.
  try {
    port.stage(made)
  } catch (error) {
    await port.command({ kind: 'recoveryDiscard' }).catch(() => {})
    throw error
  }

  return finish(port, made)
}

/** A different sign-in may restore an already published key, never finish the old device's setup. */
export async function resumeMatrixOwnerRecovery(
  port: MatrixOwnerRecoveryPort, status: Pick<MatrixOwnerStatus, 'storage' | 'keyId'>
): Promise<string | null | undefined> {
  port.assertCurrent()
  if (status.storage === undefined) {return undefined}
  const pending = port.pending()

  if (pending === undefined) {return undefined}
  if (pending) {return (await ensureMatrixOwnerRecovery(port)) ?? null}
  if (status.storage === 'absent') {return undefined}

  const previous = status.keyId && port.previous?.(status.keyId)
  if (!previous || previous.id !== status.keyId) {return null}

  const { key, id } = previous
  const matches = async () => {
    const check = await port.command({ kind: 'recoveryCheck', key }) as MatrixRecoveryCheck
    port.assertCurrent()

    return check?.valid === true && check.keyId === id && port.previous?.(id)?.key === key
  }

  try {
    if (!(await matches())) {return null}
    const restored = await port.command({ kind: 'ownerRestore', key, expectedKeyId: id }) as MatrixOwnerRestore
    port.assertCurrent()

    if (restored?.keyId !== id || restored.signed !== true || restored.backup !== true || !(await matches())) {
      return null
    }
  } catch (error) {
    port.assertCurrent()
    if (error instanceof Error && ['matrix_recovery_key_invalid', 'matrix_recovery_incomplete', 'matrix_recovery_exists'].includes(error.message)) {
      return null
    }

    throw error
  }

  port.remember(key, id)

  return key
}

async function finish(port: MatrixOwnerRecoveryPort, made: MatrixRecoveryKey): Promise<string | undefined> {
  port.assertCurrent()

  try {
    const id = await port.command({ kind: 'ownerRecoverySetup', id: made.id, key: made.key })
    port.assertCurrent()
    const pending = port.pending()

    if (id !== made.id || pending?.id !== made.id || pending.key !== made.key) {
      throw new Error('matrix_recovery_incomplete')
    }
  } catch (error) {
    port.assertCurrent()

    if (error instanceof Error && ['matrix_recovery_exists', 'matrix_recovery_key_invalid'].includes(error.message)) {
      return undefined
    }

    throw error
  }

  port.remember(made.key, made.id)

  return made.key
}
