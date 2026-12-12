/**
 * The UI window's end of the media-key channel (plan §3.8 "Desktop key path"): the SDK window
 * sends Olm-authenticated per-participant keys and the authorized live-membership identities on
 * a MessagePort the main process relays. Keys stay in memory, are never logged or persisted,
 * and a malformed message is dropped and counted, never echoed.
 */
import { KEY_LENGTHS, KEYRING_SIZE } from './key-provider'

export interface KeyUpdate {
  participantIdentity: string
  keyIndex: number
  keyBytes: Uint8Array
}

export type KeyChannelMessage =
  | ({ kind: 'key' } & KeyUpdate)
  /** The complete set of LiveKit identities that hold a live, authorized call membership. */
  | { identities: string[]; kind: 'members' }

export interface KeyChannelSink {
  installKey(update: KeyUpdate): Promise<boolean>
  setAuthorizedIdentities(identities: readonly string[]): void
}

/** The structural part of a DOM / Electron / Node `MessagePort` this module uses. */
export interface KeyPort {
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  close(): void
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  start?(): void
}

const MAX_IDENTITY_LENGTH = 512
const MAX_MEMBERS = 64

const isIdentity = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_IDENTITY_LENGTH

export function parseKeyChannelMessage(data: unknown): KeyChannelMessage | null {
  if (!data || typeof data !== 'object') {
    return null
  }

  const message = data as Record<string, unknown>

  if (message.kind === 'key') {
    const { keyBytes, keyIndex, participantIdentity } = message
    const indexOk = typeof keyIndex === 'number' && Number.isInteger(keyIndex) && keyIndex >= 0 && keyIndex < KEYRING_SIZE

    if (keyBytes instanceof Uint8Array && KEY_LENGTHS.has(keyBytes.length) && indexOk && isIdentity(participantIdentity)) {
      return { keyBytes, keyIndex: keyIndex as number, kind: 'key', participantIdentity }
    }

    if (keyBytes instanceof Uint8Array) {
      keyBytes.fill(0)
    }

    return null
  }

  if (message.kind === 'members' && Array.isArray(message.identities) && message.identities.length <= MAX_MEMBERS) {
    return message.identities.every(isIdentity) ? { identities: [...message.identities], kind: 'members' } : null
  }

  return null
}

export interface KeyChannelHandle {
  /** Removes the listener and closes the port. Idempotent. */
  close(): void
  /** Malformed or refused messages; content is never kept. */
  readonly dropped: number
}

export function consumeKeyPort(port: KeyPort, sink: KeyChannelSink): KeyChannelHandle {
  let dropped = 0
  let open = true

  const onMessage = (event: { data: unknown }) => {
    const message = open ? parseKeyChannelMessage(event.data) : null

    if (!message) {
      dropped += 1
    } else if (message.kind === 'members') {
      sink.setAuthorizedIdentities(message.identities)
    } else {
      void sink.installKey(message).then(
        installed => {
          dropped += installed ? 0 : 1
        },
        () => {
          dropped += 1
        }
      )
    }
  }

  port.addEventListener('message', onMessage)
  port.start?.()

  return {
    close() {
      if (open) {
        open = false
        port.removeEventListener('message', onMessage)
        port.close()
      }
    },
    get dropped() {
      return dropped
    }
  }
}
