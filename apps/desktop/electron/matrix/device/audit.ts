/**
 * The device audit log (S1 build plan §3, WS-4 `device/audit.ts`).
 *
 * Append-only JSONL under `userData/device/audit/`, mode 0600. Every admission decision, approval and
 * protected attempt is recorded with argument *hashes* and short summaries — never raw command text or
 * secrets. Agent commands cannot read or write it: `userData` is read/write-denied in the Seatbelt
 * profile (`protected-paths.ts`). The log is the owner's record of what T did on this Mac and the
 * evidence for the §10 injection tests.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync } from 'node:fs'
import { appendFile, chmod, mkdir } from 'node:fs/promises'
import path from 'node:path'

export type AuditDecision =
  | 'admitted'
  | 'duplicate'
  | 'refused'
  | 'needs_approval'
  | 'approved'
  | 'approval_denied'
  | 'approval_timeout'
  | 'standing_grant_added'
  | 'standing_grant_revoked'
  | 'stopped'
  | 'gui_refused'

export interface AuditEntry {
  readonly at: number
  readonly decision: AuditDecision
  /** The command/approval hash this entry concerns (never the raw command). */
  readonly commandHash?: string
  readonly grantId?: string
  readonly tool?: string
  /** A short, non-sensitive summary (e.g. "terminal", "ssh_agent", a refusal reason). */
  readonly summary?: string
  readonly capabilities?: readonly string[]
}

export interface AuditWriter {
  record(entry: Omit<AuditEntry, 'at'>): void
  flush?(): Promise<void>
  flushSync?(): void
}

/** The default file-backed writer. Rotates by UTC day so one file never grows without bound. */
export class FileAuditWriter implements AuditWriter {
  private ensured = false
  private pending: Array<{ file: string; line: string }> = []
  private scheduled: ReturnType<typeof setImmediate> | undefined
  private chain: Promise<void> = Promise.resolve()

  constructor(
    private readonly directory: string,
    private readonly now: () => number = () => Date.now(),
    private readonly append?: (file: string, line: string) => void
  ) {}

  record(entry: Omit<AuditEntry, 'at'>): void {
    const at = this.now()
    const line = `${JSON.stringify({ at, ...entry })}\n`
    const file = path.join(this.directory, `${new Date(at).toISOString().slice(0, 10)}.jsonl`)

    if (this.append) {
      try {
        this.ensureDirSync()
        this.append(file, line)
      } catch {
        // The audit log must never break a device operation. A failed write is dropped; the ledger still
        // holds the durable truth of what ran.
      }

      return
    }

    this.pending.push({ file, line })
    this.scheduleFlush()
  }

  /** Drain all queued async audit writes cleanly (for graceful shutdown and tests). */
  async flush(): Promise<void> {
    if (this.scheduled) {
      clearImmediate(this.scheduled)
      this.scheduled = undefined
    }

    this.enqueueDrain()
    await this.chain
  }

  /** Synchronously flush any buffered audit lines on shutdown/crash teardown. */
  flushSync(): void {
    if (this.scheduled) {
      clearImmediate(this.scheduled)
      this.scheduled = undefined
    }

    const batch = this.takeBatches()

    if (batch.length === 0) {
      return
    }

    try {
      this.ensureDirSync()

      for (const { file, chunk } of batch) {
        appendFileSync(file, chunk, { mode: 0o600 })
      }
    } catch {
      // Best-effort on teardown.
    }
  }

  private scheduleFlush(): void {
    if (this.scheduled) {
      return
    }

    this.scheduled = setImmediate(() => {
      this.scheduled = undefined
      this.enqueueDrain()
    })
  }

  private enqueueDrain(): void {
    const batches = this.takeBatches()

    if (batches.length === 0) {
      return
    }

    this.chain = this.chain.then(async () => {
      try {
        await this.ensureDirAsync()

        for (const { file, chunk } of batches) {
          await appendFile(file, chunk, { mode: 0o600 })
        }
      } catch {
        // The audit log must never break a device operation.
      }
    })
  }

  private takeBatches(): Array<{ file: string; chunk: string }> {
    if (this.pending.length === 0) {
      return []
    }

    const items = this.pending.splice(0)
    const batches: Array<{ file: string; chunk: string }> = []

    for (const item of items) {
      const last = batches[batches.length - 1]

      if (last && last.file === item.file) {
        last.chunk += item.line
      } else {
        batches.push({ file: item.file, chunk: item.line })
      }
    }

    return batches
  }

  private async ensureDirAsync(): Promise<void> {
    if (this.ensured) {
      return
    }

    await mkdir(this.directory, { recursive: true, mode: 0o700 })

    try {
      await chmod(this.directory, 0o700)
    } catch {
      // Best-effort; a pre-existing dir with the right owner is fine.
    }

    this.ensured = true
  }

  private ensureDirSync(): void {
    if (this.ensured) {
      return
    }

    if (!existsSync(this.directory)) {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    }

    try {
      chmodSync(this.directory, 0o700)
    } catch {
      // Best-effort; a pre-existing dir with the right owner is fine.
    }

    this.ensured = true
  }
}

/** A no-op writer for contexts where the audit directory is unavailable (tests, early boot). */
export const nullAuditWriter: AuditWriter = { record: () => {} }
