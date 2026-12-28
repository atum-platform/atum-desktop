import { atom } from 'nanostores'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { matrixPrimaryAgent } from '../../shared/matrix-assistant-room'

const FIRST_RUN_GREETING_INTENT = 'io.atum.first-run.greeting/1'
const FIRST_RUN_GREETING_SEED_RE = /^io\.atum\.first-run\.greeting\/1 (en|vi)(?: [^\n]{1,80})?$/u

function isGreetingSeed(body: unknown): boolean {
  return typeof body === 'string' && FIRST_RUN_GREETING_SEED_RE.test(body)
}

export function firstRunGreetingSeed(locale: string, displayName?: string): string {
  const language = locale === 'vi' ? 'vi' : 'en'
  const name = (displayName ?? '').replace(/\s+/gu, ' ').trim().slice(0, 80).trim()

  return name ? `${FIRST_RUN_GREETING_INTENT} ${language} ${name}` : `${FIRST_RUN_GREETING_INTENT} ${language}`
}

function hiddenSeed(message: Pick<MatrixMessage, 'own' | 'body'>): boolean {
  return message.own && isGreetingSeed(message.body)
}

export function isFirstRunDialogueMessage(message: Pick<MatrixMessage, 'notice' | 'progress'>): boolean {
  return !message.notice && !message.progress
}

type GreetingSnapshot = Pick<MatrixSnapshot, 'agents' | 'assistant' | 'messages' | 'rooms'>

function greetingReplyId(snapshot: GreetingSnapshot, seedIndex: number): string | undefined {
  const sender = matrixPrimaryAgent(snapshot)?.userId ?? snapshot.assistant?.userId

  if (!sender || seedIndex < 0) {
    return undefined
  }

  const seeds = new Set<string>()
  let unthreaded: string | undefined

  for (let index = seedIndex; index < snapshot.messages.length; index++) {
    const message = snapshot.messages[index]!

    if (hiddenSeed(message) && !message.pending && !message.failed) {
      seeds.add(message.id)
    }

    if (
      seeds.size === 0 ||
      message.own ||
      message.sender !== sender ||
      message.pending ||
      message.failed ||
      message.redacted ||
      message.decryptionFailed ||
      !isFirstRunDialogueMessage(message)
    ) {
      continue
    }

    if (message.replyTo && seeds.has(message.replyTo)) {
      return message.id
    }

    // Older runtimes and local turns can send the welcome without a Matrix reply relation.
    if (!message.replyTo) {
      unthreaded ??= message.id
    }
  }

  return unthreaded
}

/**
 * The snapshot as the window draws it: the owner's seed is gone from the open chat and from every chat-list preview, and
 * `firstRunGreetingReplyId` names the default assistant's answer to it.
 * Returns the same object when there is nothing to hide.
 */
export function withoutFirstRunGreetingSeed<T extends GreetingSnapshot>(
  snapshot: T
): T & { firstRunGreetingReplyId?: string } {
  const seedIndex = snapshot.messages.findIndex(hiddenSeed)
  const previewSeed = snapshot.rooms.some(room => room.preview?.own && isGreetingSeed(room.preview.text))

  if (seedIndex < 0 && !previewSeed) {
    return snapshot
  }

  const replyId = greetingReplyId(snapshot, seedIndex)

  const rooms: MatrixRoom[] = previewSeed
    ? snapshot.rooms.map(room => {
        if (!(room.preview?.own && isGreetingSeed(room.preview.text))) {
          return room
        }

        const { preview: _seed, ...rest } = room

        return rest as MatrixRoom
      })
    : snapshot.rooms

  return {
    ...snapshot,
    messages: seedIndex < 0 ? snapshot.messages : snapshot.messages.filter(message => !hiddenSeed(message)),
    rooms,
    ...(replyId ? { firstRunGreetingReplyId: replyId } : {})
  }
}

export const FIRST_RUN_GREETING_SENT_PREFIX = 'atum.first-run-greeting.v1:'

/** Rooms whose opening request is in flight or has been sent from this window. */
export const $firstRunGreetingSent = atom<ReadonlySet<string>>(new Set())

/** A failed opening request belongs to the welcome card's timed and explicit retries for this window. */
export const $firstRunGreetingFailed = atom<ReadonlySet<string>>(new Set())

export function firstRunGreetingSent(roomId: string): boolean {
  if ($firstRunGreetingSent.get().has(roomId)) {
    return true
  }

  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(FIRST_RUN_GREETING_SENT_PREFIX + roomId) === '1'
  } catch {
    return false
  }
}
