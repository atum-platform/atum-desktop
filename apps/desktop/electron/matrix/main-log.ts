import fs from 'node:fs'
import path from 'node:path'

/** Rotate once past this size; the previous file is kept as main.old.log. */
export const MAIN_LOG_LIMIT = 2 * 1024 * 1024

export interface MainLogMirror {
  /** Wait for all currently buffered lines to be written to disk. */
  flush(): Promise<void>
  /** Synchronously flush any buffered lines during shutdown/crash teardown. */
  flushSync(): void
}

/**
 * Mirrors the main process's own tagged warnings and errors (`[Matrix] …`) into
 * `<logs>/main.log`, so a setup that failed on someone's Mac can be diagnosed
 * afterwards. Only tagged lines are written: library output can carry room or
 * device detail, and callers pass error codes, never tokens or message text.
 * Logging failures are swallowed; they must never affect the app.
 */
export function mirrorTaggedConsole(
  directory: string,
  target: Pick<Console, 'warn' | 'error'> = console,
  now: () => Date = () => new Date()
): MainLogMirror {
  const file = path.join(directory, 'main.log')
  const rotated = path.join(directory, 'main.old.log')
  let pending = ''
  let pendingBytes = 0
  let scheduled: NodeJS.Immediate | undefined

  // Only fatal exit and shutdown use synchronous I/O. Never replay an in-flight batch.
  const flushSync = () => {
    if (scheduled) {
      clearImmediate(scheduled)
      scheduled = undefined
    }

    if (!pending) {return}

    try {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
      if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAIN_LOG_LIMIT) {
        try {
          fs.renameSync(file, rotated)
        } catch {
          // Still try to record the diagnostic if only rotation failed.
        }
      }
      fs.appendFileSync(file, pending, { mode: 0o600 })
    } catch {
      // Diagnostics only. A later batch retries directory creation and rotation.
    } finally {
      pending = ''
      pendingBytes = 0
    }
  }

  let writing: Promise<void> | undefined
  const flush = async (): Promise<void> => {
    while (writing || pending) {
      if (!writing) {
        const batch = pending
        pending = ''
        pendingBytes = 0
        writing = (async () => {
          await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 })
          const stat = await fs.promises.stat(file).catch(() => undefined)
          if (stat && stat.size > MAIN_LOG_LIMIT) {
            await fs.promises.rename(file, rotated).catch(() => undefined)
          }
          await fs.promises.appendFile(file, batch, { mode: 0o600 })
        })().catch(() => undefined).finally(() => {writing = undefined})
      }
      await writing
    }
  }

  for (const level of ['warn', 'error'] as const) {
    const original = target[level].bind(target)
    target[level] = (...args: unknown[]) => {
      original(...args)
      if (typeof args[0] !== 'string' || !args[0].startsWith('[')) {return}

      try {
        const line = `${now().toISOString()} ${level} ${args.map(describe).join(' ')}\n`
        const bytes = Buffer.byteLength(line)
        if (pendingBytes + bytes > 64 * 1024) {return}
        pending += line
        pendingBytes += bytes
        if (!writing) {
          scheduled ??= setImmediate(() => {
            scheduled = undefined
            void flush()
          })
        }
      } catch {
        // A diagnostic argument may itself be unprintable.
      }
    }
  }

  return { flushSync, flush }
}

function describe(value: unknown): string {
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`
  }

  if (typeof value === 'string') {
    return value
  }

  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
