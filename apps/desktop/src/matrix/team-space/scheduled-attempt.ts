import type { MatrixScheduledPost, MatrixScheduledPostsBridge, MatrixScheduledPostsResult } from '../../../shared/matrix-team-space-scheduled'
import { readJson, writeJson } from '../../lib/storage'

type SchedulePayload = Omit<Parameters<MatrixScheduledPostsBridge['schedule']>[0], 'requestId'>

/**
 * Refusals that settle an attempt: the Shell judged this very request (replay is checked first, so a request that
 * landed earlier would have been replayed, not refused). Nothing else does: an authentication or access refusal, a rate
 * limit, no answer or `unavailable` says nothing about whether an earlier send of the same request landed, so the
 * request ID is kept and the next try resends it (review round 5).
 */
const DEFINITIVE = new Set(['invalid', 'conflict'])

/** How many unresolved attempts an account keeps, and for how long. */
const HELD_MAX = 50
const HELD_MS = 7 * 24 * 60 * 60_000

interface HeldAttempt {
  /** The message: company, room, thread and words. The time is not part of it. */
  key: string
  requestId: string
  /** The exact request that was sent: the Shell replays a request ID only for the identical input. */
  payload: SchedulePayload
  heldAt: number
}

const storageKey = (accountKey: string) => `atum.team-space.scheduled-attempts.v1:${accountKey}`

function messageKey(payload: SchedulePayload): string {
  return JSON.stringify([payload.companyId, payload.roomId, payload.threadRootId ?? null, payload.body])
}

function validHeld(value: unknown): value is HeldAttempt {
  if (!value || typeof value !== 'object') {return false}

  const item = value as Partial<HeldAttempt>
  const payload = item.payload as Partial<SchedulePayload> | undefined

  return typeof item.key === 'string' && typeof item.requestId === 'string' && Number.isSafeInteger(item.heldAt) &&
    Boolean(payload) && typeof payload?.companyId === 'string' && typeof payload.roomId === 'string' &&
    typeof payload.body === 'string' && Number.isSafeInteger(payload.scheduledAt) &&
    (payload.threadRootId === undefined || typeof payload.threadRootId === 'string') && item.key === messageKey(payload as SchedulePayload)
}

// Requests in flight, across every composer and Drafts pane of this window: one per message at a time.
const inFlight = new Set<string>()

/**
 * "Schedule message" attempts for one account, shared by every composer and the Drafts pane, and kept on this device
 * (review round 4). An attempt is held until the Shell decides it:
 *
 * - the request is saved before it is sent, so closing the composer, switching rooms or scheduling another draft
 *   meanwhile never loses its request ID;
 * - while it is in flight, scheduling the same message again is refused (no second request with a new ID);
 * - after an ambiguous outcome (no answer, `unavailable`), scheduling the same message again resends the original
 *   request, at its original time, with its original ID, so the Shell replays it instead of creating a duplicate. If
 *   it never landed and that time has passed, the Shell refuses it, and the next try is a new request;
 * - a success or a definitive refusal ends the attempt, and the next schedule is a new request. With `afterSuccess`
 *   (Drafts deletes the draft) a success ends it only once that step is confirmed: if it fails, or answers `false`
 *   (the deletion is only queued on this device), scheduling the same words again replays the original request
 *   instead of creating a second post.
 *
 * Without an account key the attempts live only as long as this instance (tests of the helper alone).
 */
export function scheduleAttempts(
  schedule: MatrixScheduledPostsBridge['schedule'],
  newId: () => string = () => globalThis.crypto.randomUUID(),
  accountKey?: string,
  now: () => number = Date.now
) {
  let memory: HeldAttempt[] = []

  const read = (): HeldAttempt[] => {
    const list = accountKey === undefined ? memory : readJson<unknown[]>(storageKey(accountKey))

    return Array.isArray(list) ? list.filter(validHeld).filter(item => now() - item.heldAt < HELD_MS) : []
  }

  const write = (list: HeldAttempt[]) => {
    const kept = list.slice(-HELD_MAX)

    if (accountKey === undefined) {
      memory = kept
    } else {
      writeJson(storageKey(accountKey), kept.length ? kept : null)
    }
  }

  const slot = (key: string) => `${accountKey ?? ''}\0${key}`

  return {
    async run(
      payload: SchedulePayload,
      afterSuccess?: () => Promise<boolean>
    ): Promise<MatrixScheduledPostsResult<MatrixScheduledPost | null>> {
      const key = messageKey(payload)

      if (inFlight.has(slot(key))) {
        return { ok: false, error: 'scheduled_post_in_flight' }
      }

      const held = read().find(item => item.key === key)
      const attempt: HeldAttempt = held ?? { key, requestId: newId(), payload, heldAt: now() }

      if (!held) {
        write([...read().filter(item => item.key !== key), attempt])
      }

      inFlight.add(slot(key))

      try {
        const result = await schedule({ ...attempt.payload, requestId: attempt.requestId })

        // The step after a success keeps the attempt when it throws or is not confirmed yet.
        const ended = result.ok ? !afterSuccess || await afterSuccess() : DEFINITIVE.has(result.error)

        if (ended) {
          write(read().filter(item => item.key !== key))
        }

        return result
      } finally {
        inFlight.delete(slot(key))
      }
    }
  }
}
