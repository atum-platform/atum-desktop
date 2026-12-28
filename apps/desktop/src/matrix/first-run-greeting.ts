import { $firstRunAccountVersion, captureFirstRunAccount } from '@/app/connections/atoms'

import { isFirstRunGreetingSeed } from '../../shared/matrix-first-run-greeting'

import {
  $firstRunGreetingFailed,
  $firstRunGreetingSent,
  FIRST_RUN_GREETING_SENT_PREFIX,
  firstRunGreetingSent
} from './first-run-greeting-filter'

export { FIRST_RUN_GREETING_INTENT, firstRunGreetingSeed, isFirstRunGreetingSeed } from '../../shared/matrix-first-run-greeting'
export {
  $firstRunGreetingFailed,
  $firstRunGreetingSent,
  firstRunGreetingSent,
  isFirstRunDialogueMessage,
  withoutFirstRunGreetingSeed
} from './first-run-greeting-filter'

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function markSent(roomId: string): void {
  try {
    storage()?.setItem(FIRST_RUN_GREETING_SENT_PREFIX + roomId, '1')
  } catch {
    // Without the marker a later launch may try again; the assistant side suppresses the repeat.
  }
}

const inFlight = new Map<string, { pending: number; delivered: boolean }>()

$firstRunAccountVersion.listen(() => {
  inFlight.clear()
  $firstRunGreetingSent.set(new Set())
  $firstRunGreetingFailed.set(new Set())
})

/** The card can retry a slow send. Only a successful attempt leaves a marker across launches. */
export async function sendFirstRunGreeting(
  roomId: string, seed: string, send: (body: string) => Promise<unknown>, retry = false
): Promise<'sent' | 'skipped' | 'failed'> {
  const sent = firstRunGreetingSent(roomId)
  const active = inFlight.get(roomId)

  if (!isFirstRunGreetingSeed(seed) || (!retry && (sent || active || $firstRunGreetingFailed.get().has(roomId)))) {
    return 'skipped'
  }

  const attempts = active ?? { pending: 0, delivered: sent }
  const currentAccount = captureFirstRunAccount()
  inFlight.set(roomId, attempts)
  attempts.pending++
  if (!active) {
    $firstRunGreetingSent.set(new Set([...$firstRunGreetingSent.get(), roomId]))
  }

  try {
    await send(seed)
    attempts.delivered = true
    if (currentAccount()) {markSent(roomId)}

    return 'sent'
  } catch {
    return 'failed'
  } finally {
    attempts.pending--

    if (attempts.pending === 0 && currentAccount() && inFlight.get(roomId) === attempts) {
      inFlight.delete(roomId)

      if (!attempts.delivered) {
        $firstRunGreetingFailed.set(new Set([...$firstRunGreetingFailed.get(), roomId]))
        const sentRooms = new Set($firstRunGreetingSent.get())
        sentRooms.delete(roomId)
        $firstRunGreetingSent.set(sentRooms)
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
