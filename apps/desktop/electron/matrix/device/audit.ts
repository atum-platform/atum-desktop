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
  private draining?: Promise<void>
  private writing = false
  private retry?: ReturnType<typeof setTimeout>

  constructor(
    private readonly directory: string,
    private readonly now: () => number = () => Date.now(),
    private readonly append?: (file: string, line: string) => void
  ) {}

  record(entry: Omit<AuditEntry, 'at'>): void {
    const at = this.now()
    const line = `${JSON.stringify({ at, ...entry })}\n`
    const file = path.join(this.directory, `${new Date(at).toISOString().slice(0, 10)}.jsonl`)

    const last = this.pending.at(-1)

    if (last?.file === file) {
      last.line += line
    } else {
      this.pending.push({ file, line })
    }

    if (this.append) {
      this.flushSync()
    } else if (!this.scheduled && !this.draining && !this.retry) {
      this.scheduled = setImmediate(() => {
        this.scheduled = undefined
        void this.startDrain()
      })
    }
  }

  /** Stop waits for the active append, including any entries recorded while it was running. */
  async flush(): Promise<void> {
    this.cancelSchedule()
    if (!this.append) {await this.startDrain()}
    if (this.pending.length) {this.flushSync()}
  }

  private cancelSchedule(): void {
    clearImmediate(this.scheduled)
    clearTimeout(this.retry)
    this.scheduled = undefined
    this.retry = undefined
  }

  /** Never overtake a submitted OS write. Graceful teardown must await flush(). */
  flushSync(): void {
    if (this.writing) {return}
    this.cancelSchedule()

    while (this.pending.length) {
      const { file, line } = this.pending[0]!

      try {
        this.ensureDirSync()
        if (this.append) {
          this.append(file, line)
        } else {
          appendFileSync(file, line, { mode: 0o600 })
        }
        this.pending.shift()
      } catch {
        this.ensured = false
        if (!this.append) {this.retryLater()}
        return
      }
    }
  }

  private retryLater(): void {
    // A persistent filesystem error must not spin, block a device operation or keep the app alive.
    this.retry ??= setTimeout(() => {
      this.retry = undefined
      void this.startDrain()
    }, 1_000).unref()
  }

  private startDrain(): Promise<void> {
    this.draining ??= this.drain().finally(() => {
      this.draining = undefined
      if (this.pending.length) {this.retryLater()}
    })

    return this.draining
  }

  private async drain(): Promise<void> {
    while (this.pending.length) {
      try {
        await this.ensureDirAsync()
      } catch {
        return
      }

      // A synchronous teardown may have drained the queue during mkdir/chmod.
      const batch = this.pending.shift()
      if (!batch) {return}
      this.writing = true

      try {
        await appendFile(batch.file, batch.line, { mode: 0o600 })
      } catch {
        // Keep the failed day ahead of later days and anything recorded during the append.
        this.pending.unshift(batch)
        this.ensured = false
        return
      } finally {
        this.writing = false
      }
    }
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
