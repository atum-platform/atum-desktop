/**
 * LiveKit's per-participant indexed key provider (plan §3.8): a key is set for one participant
 * identity at one key index. `sharedKey: false` is what makes `BaseKeyProvider` per-participant;
 * `ExternalE2EEKeyProvider` forces `sharedKey: true` and is never used here.
 *
 * Keys are random per MatrixRTC rotation and never ratcheted, so the ratchet window is 0.
 * Raw key bytes are zeroed as soon as they are imported (the imported HKDF key is not
 * extractable). Nothing here logs or persists a key.
 */
import { BaseKeyProvider, createKeyMaterialFromBuffer } from 'livekit-client'

/**
 * MatrixRTC rotates through key indexes 0-255 (one byte in LiveKit's frame trailer), so the keyring
 * holds all 256 slots; LiveKit's default of 16 would stop rotation at index 16.
 */
export const KEYRING_SIZE = 256

/** Byte lengths accepted for a media key (matrix-js-sdk MatrixRTC makes 16-byte keys). */
export const KEY_LENGTHS: ReadonlySet<number> = new Set([16, 32])

async function importAndZero(bytes: Uint8Array): Promise<CryptoKey> {
  const copy = bytes.slice()

  try {
    return await createKeyMaterialFromBuffer(copy.buffer)
  } finally {
    copy.fill(0)
    bytes.fill(0)
  }
}

export class ParticipantKeyProvider extends BaseKeyProvider {
  private readonly installed = new Map<string, Set<number>>()
  // Every key operation runs in order, so a removal can never be overtaken by an older install.
  private queue: Promise<unknown> = Promise.resolve()
  private disposed = false

  constructor() {
    super({ sharedKey: false, ratchetWindowSize: 0, keyringSize: KEYRING_SIZE })
  }

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op, op)
    this.queue = next.catch(() => undefined)

    return next
  }

  /** Installs `keyBytes` for exactly one participant identity and key index; zeroes the bytes. */
  setKey(keyBytes: Uint8Array, participantIdentity: string, keyIndex: number): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.disposed || !participantIdentity || !Number.isInteger(keyIndex) || keyIndex < 0 || keyIndex >= KEYRING_SIZE) {
        keyBytes.fill(0)

        return false
      }

      const key = await importAndZero(keyBytes)

      // Closed while importing: the key is dropped here and never reaches the provider or worker.
      if (this.disposed) {
        return false
      }

      this.onSetEncryptionKey(key, participantIdentity, keyIndex)
      const indexes = this.installed.get(participantIdentity) ?? new Set<number>()
      indexes.add(keyIndex)
      this.installed.set(participantIdentity, indexes)

      return true
    })
  }

  hasKey(participantIdentity: string): boolean {
    return (this.installed.get(participantIdentity)?.size ?? 0) > 0
  }

  installedIdentities(): string[] {
    return [...this.installed.keys()]
  }

  /**
   * Removes a participant: every key slot it had is overwritten with fresh random key material,
   * in this provider and (through LiveKit's SetKey event) in the E2EE worker, so the old key can
   * no longer decrypt anything there. LiveKit has no delete operation for a key slot.
   */
  shred(participantIdentity: string): Promise<void> {
    return this.enqueue(async () => {
      const indexes = this.installed.get(participantIdentity)
      this.installed.delete(participantIdentity)

      for (const index of indexes ?? []) {
        const key = await importAndZero(crypto.getRandomValues(new Uint8Array(16)))
        this.onSetEncryptionKey(key, participantIdentity, index)
      }
    })
  }

  /** Synchronously refuses every further install, including imports already in flight. */
  close(): void {
    this.disposed = true
  }

  /** Closes, shreds every key (after in-flight imports have been refused), drops every listener. */
  async dispose(): Promise<void> {
    this.disposed = true
    await this.queue
    await Promise.all(this.installedIdentities().map(identity => this.shred(identity)))
    await this.queue
    this.removeAllListeners()
  }
}
