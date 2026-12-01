import type { MatrixScheduledPost, MatrixScheduledPostsBridge, MatrixScheduledPostsResult } from '../../../shared/matrix-team-space-scheduled'

type SchedulePayload = Omit<Parameters<MatrixScheduledPostsBridge['schedule']>[0], 'requestId'>

/** Answers that settle an attempt: the Shell decided. Anything else (no answer, unavailable) may have landed. */
const DEFINITIVE = new Set(['invalid', 'denied', 'conflict', 'limit', 'authentication', 'missing'])

/**
 * One composer's "Schedule message" attempts. An attempt is locked to its payload and request ID:
 *
 * - while one is in flight, another click is refused (no second request with a new ID);
 * - after an ambiguous outcome (an error with no answer, `unavailable`), trying again with the same payload reuses the
 *   same request ID, so the Shell replays the original instead of creating a duplicate;
 * - a success or a definitive refusal ends the attempt, and the next schedule is a new request.
 */
export function scheduleAttempts(
  schedule: MatrixScheduledPostsBridge['schedule'],
  newId: () => string = () => globalThis.crypto.randomUUID()
) {
  let held: { key: string; requestId: string } | undefined
  let inFlight = false

  return {
    get busy() {return inFlight},
    async run(payload: SchedulePayload): Promise<MatrixScheduledPostsResult<MatrixScheduledPost | null>> {
      if (inFlight) {
        return { ok: false, error: 'scheduled_post_in_flight' }
      }

      const key = JSON.stringify([payload.companyId, payload.roomId, payload.threadRootId ?? null, payload.body, payload.scheduledAt])
      const requestId = held?.key === key ? held.requestId : newId()
      held = { key, requestId }
      inFlight = true

      try {
        const result = await schedule({ ...payload, requestId })

        if (result.ok || DEFINITIVE.has(result.error)) {
          held = undefined
        }

        return result
      } finally {
        inFlight = false
      }
    }
  }
}
