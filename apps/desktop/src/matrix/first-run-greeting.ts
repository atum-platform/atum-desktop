import { atom } from 'nanostores'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { matrixPrimaryAgent } from '../../shared/matrix-assistant-room'
import { isFirstRunGreetingSeed } from '../../shared/matrix-first-run-greeting'

export { FIRST_RUN_GREETING_INTENT, firstRunGreetingSeed, isFirstRunGreetingSeed } from '../../shared/matrix-first-run-greeting'

/**
 * The first greeting is the assistant's own words (owner rule: no canned agent text). After the launch pick settles, the window
 * sends one internal opening intent from the owner to the primary assistant's main room; the assistant answers with its welcome
 * from the guidance in the Work provider (atum-app `feat/first-run-backend`, docs/session-logs/2026-11-27-first-run-backend.md).
 *
 * - The seed: `io.atum.first-run.greeting/1 en|vi`, optionally a space and the owner's display name (one line, ≤ 80 characters).
 * - It is never shown: the window drops it from the transcript and the chat list's preview.
 * - The assistant's answer to it renders like any message, with the Connections block right under it.
 * - Sent once per room from this Mac (a local marker); the assistant side suppresses a second one from another device.
 */
function hiddenSeed(message: Pick<MatrixMessage, 'own' | 'body'>): boolean {
  return message.own && isFirstRunGreetingSeed(message.body)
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
      message.notice ||
      message.progress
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
  const previewSeed = snapshot.rooms.some(room => room.preview?.own && isFirstRunGreetingSeed(room.preview.text))

  if (seedIndex < 0 && !previewSeed) {
    return snapshot
  }

  const replyId = greetingReplyId(snapshot, seedIndex)

  const rooms: MatrixRoom[] = previewSeed
    ? snapshot.rooms.map(room => {
        if (!(room.preview?.own && isFirstRunGreetingSeed(room.preview.text))) {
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

const SENT_PREFIX = 'atum.first-run-greeting.v1:'

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

/** Rooms whose opening request was sent from this window (mirrors the localStorage marker reactively). */
export const $firstRunGreetingSent = atom<ReadonlySet<string>>(new Set())

export function firstRunGreetingSent(roomId: string): boolean {
  if ($firstRunGreetingSent.get().has(roomId)) {
    return true
  }

  try {
    return storage()?.getItem(SENT_PREFIX + roomId) === '1'
  } catch {
    return false
  }
}

function markSent(roomId: string): void {
  if (!$firstRunGreetingSent.get().has(roomId)) {
    $firstRunGreetingSent.set(new Set([...$firstRunGreetingSent.get(), roomId]))
  }

  try {
    storage()?.setItem(SENT_PREFIX + roomId, '1')
  } catch {
    // Without the marker a later launch may try again; the assistant side suppresses the repeat.
  }
}

function clearSent(roomId: string): void {
  if ($firstRunGreetingSent.get().has(roomId)) {
    const next = new Set($firstRunGreetingSent.get())
    next.delete(roomId)
    $firstRunGreetingSent.set(next)
  }

  try {
    storage()?.removeItem(SENT_PREFIX + roomId)
  } catch {
    // The failure still reaches the retry UI if storage is unavailable.
  }
}

/** A failed opening request belongs to the welcome card's timed and explicit retries for this window. */
export const $firstRunGreetingFailed = atom<ReadonlySet<string>>(new Set())

const inFlight = new Map<string, { pending: number; delivered: boolean }>()

/** The card can retry a slow send. Keep the marker while any attempt is pending or has succeeded. */
export async function sendFirstRunGreeting(
  roomId: string, seed: string, send: (body: string) => Promise<unknown>, retry = false
): Promise<'sent' | 'skipped' | 'failed'> {
  const sent = firstRunGreetingSent(roomId)
  const active = inFlight.get(roomId)

  if (!isFirstRunGreetingSeed(seed) || (!retry && (sent || active || $firstRunGreetingFailed.get().has(roomId)))) {
    return 'skipped'
  }

  const attempts = active ?? { pending: 0, delivered: sent }
  inFlight.set(roomId, attempts)
  attempts.pending++
  markSent(roomId)

  try {
    await send(seed)
    attempts.delivered = true

    return 'sent'
  } catch {
    return 'failed'
  } finally {
    attempts.pending--

    if (attempts.pending === 0) {
      inFlight.delete(roomId)

      if (!attempts.delivered) {
        $firstRunGreetingFailed.set(new Set([...$firstRunGreetingFailed.get(), roomId]))
        clearSent(roomId)
      }
    }
  }
}

/** Tests only. */
export function resetFirstRunGreetingForTests(): void {
  inFlight.clear()
  $firstRunGreetingSent.set(new Set())
  $firstRunGreetingFailed.set(new Set())
}
