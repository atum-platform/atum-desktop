import { createHash } from 'node:crypto'
import { readFileSync, renameSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

import { writeFileAtomicallyQueued } from '../session/files'

import { type Answer, type Caller, type Result, validQuestion, type WorkQuestion } from './contract'

interface Receipt {
  request: WorkQuestion
  thread: string
  room: string
  agent: string
  transaction: string
  deadline: number
  event?: string
}
// Null retains only the request ID so an expired retry can never send again.
type StoredReceipt = Receipt | null

export interface ConnectorPorts {
  current(): boolean
  resolve(agent: string): Promise<{ room: string; agent: string } | undefined>
  send(receipt: Receipt): Promise<string>
  read(receipt: Receipt): Promise<Answer | undefined>
  /** Revalidate the native caller before sending or releasing a response. */
  admit(caller: Caller): Promise<boolean>
}
export const DEFAULT_MAX_CONNECTOR_TOMBSTONES = 1_000

export class ConnectorService {
  private readonly receipts: Map<string, StoredReceipt>
  private readonly active = new Map<string, Promise<void>>()
  private readonly stop = new AbortController()
  private readonly maxTombstones: number
  private persistTail: Promise<void> = Promise.resolve()
  constructor(
    private readonly file: string,
    private readonly ports: ConnectorPorts,
    maxTombstones = DEFAULT_MAX_CONNECTOR_TOMBSTONES
  ) {
    this.maxTombstones = Math.max(0, Math.floor(maxTombstones))

    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))

      if (!Array.isArray(parsed)) {
        throw new SyntaxError('connector_receipts_not_array')
      }

      this.receipts = new Map(parsed as [string, StoredReceipt][])
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.receipts = new Map()
      } else if (error instanceof SyntaxError || error instanceof TypeError) {
        try {
          renameSync(file, `${file}.corrupt-${Date.now()}`)
        } catch {
          // Best-effort quarantine; start fresh rather than permanently breaking startup.
        }

        this.receipts = new Map()
      } else {
        throw error
      }
    }

    this.collectExpired()
  }
  cancel(): void {
    this.stop.abort()
  }
  private persist(): Promise<void> {
    const write = writeFileAtomicallyQueued(this.file, JSON.stringify([...this.receipts]))
    this.persistTail = write.catch(() => undefined)

    return write
  }
  private collectExpired(): Promise<void> | undefined {
    const expired = [...this.receipts].filter(
      ([id, receipt]) => receipt && Date.now() >= receipt.deadline && !this.active.has(id)
    )

    let tombstoneCount = 0

    for (const [, receipt] of this.receipts) {
      if (receipt === null) {
        tombstoneCount += 1
      }
    }

    const totalTombstonesAfter = tombstoneCount + expired.length
    const excess = Math.max(0, totalTombstonesAfter - this.maxTombstones)

    if (!expired.length && excess === 0) {
      return undefined
    }

    const snapshot = [...this.receipts]

    for (const [id] of expired) {
      this.receipts.delete(id)
      this.receipts.set(id, null)
    }

    if (excess > 0) {
      let toDrop = excess

      for (const [id, receipt] of [...this.receipts]) {
        if (toDrop <= 0) {
          break
        }

        if (receipt === null) {
          this.receipts.delete(id)
          toDrop -= 1
        }
      }
    }

    const write = this.persist()

    return write.catch(error => {
      this.receipts.clear()

      for (const [id, receipt] of snapshot) {
        this.receipts.set(id, receipt)
      }

      throw error
    })
  }

  async ask(caller: Caller, input: unknown, waitMs = 45_000): Promise<Result> {
    if (!validQuestion(input)) {
      throw new Error('invalid_work_question')
    }

    const q = input

    const result = (state: Result['state'], r?: Receipt): Result => ({
      state,
      request_id: q.request_id,
      ...(r?.event ? { question_event_id: r.event } : {})
    })

    const current = () => !this.stop.signal.aborted && this.ports.current()

    if (!current()) {
      return result('cancelled')
    }

    if (!(await this.ports.admit(caller))) {
      return result('unavailable')
    }

    if (!current()) {
      return result('cancelled')
    }

    const pending = this.active.get(q.request_id)

    if (pending) {
      await pending

      return this.ask(caller, q, waitMs)
    }

    const expiredWrite = this.collectExpired()
    let r = this.receipts.get(q.request_id)

    if (r === null) {
      if (expiredWrite) {
        await expiredWrite
      } else {
        await this.persistTail
      }

      return result('timed_out')
    }

    if (
      r &&
      (r.thread !== caller.threadId ||
        r.request.agent !== q.agent ||
        (q.question !== undefined && r.request.question !== q.question))
    ) {
      throw new Error('work_request_conflict')
    }

    if (!r?.event) {
      if (!r && !q.question) {
        return result('unavailable')
      }

      let finish!: () => void
      this.active.set(
        q.request_id,
        new Promise<void>(resolve => {
          finish = resolve
        })
      )

      try {
        if (expiredWrite) {
          await expiredWrite
        }

        if (!r) {
          const target = await this.ports.resolve(q.agent)

          if (!current()) {
            return result('cancelled')
          }

          if (!target) {
            return result('unavailable')
          }

          r = {
            request: q,
            thread: caller.threadId,
            ...target,
            transaction: `work-${createHash('sha256').update(q.request_id).digest('hex')}`,
            deadline: Date.now() + 300_000
          }
          this.receipts.set(q.request_id, r)

          try {
            await this.persist()
          } catch (error) {
            this.receipts.delete(q.request_id)
            throw error
          }
        }

        // Recheck before sending or retrying a persisted request.
        const sendAdmission = await this.ports.admit(caller)

        if (!current() || !sendAdmission) {
          return result(current() ? 'unavailable' : 'cancelled', r)
        }

        // A lost acknowledgement is retried only with the same Matrix transaction ID.
        const event = await this.ports.send(r)

        if (!current()) {
          return result('cancelled', r)
        }

        r.event = event
        await this.persist()
      } catch {
        return result(current() ? 'unavailable' : 'cancelled', r)
      } finally {
        this.active.delete(q.request_id)
        finish()
      }
    }

    if (Date.now() >= r.deadline) {
      return result('timed_out', r)
    }

    const until = Math.min(r.deadline, Date.now() + Math.max(0, Math.min(waitMs, 45_000)))

    do {
      let answer: Answer | undefined

      try {
        answer = await this.ports.read(r)
      } catch {
        /* Decryption and reconnect may recover on the next read. */
      }

      if (!current()) {
        return result('cancelled', r)
      }

      if (Date.now() >= r.deadline) {
        return result('timed_out', r)
      }

      if (answer) {
        const allowed = await this.ports.admit(caller)

        if (!current()) {
          return result('cancelled', r)
        }

        if (Date.now() >= r.deadline) {
          return result('timed_out', r)
        }

        if (!allowed) {
          return result('unavailable', r)
        }

        return { ...result('answered', r), answer: answer.body, provenance: answer.dataClass }
      }

      if (Date.now() >= until) {
        break
      }

      try {
        await delay(Math.min(1000, until - Date.now()), undefined, { signal: this.stop.signal })
      } catch {
        return result('cancelled', r)
      }
    } while (current())

    return result(Date.now() >= r.deadline ? 'timed_out' : 'waiting', r)
  }
}
