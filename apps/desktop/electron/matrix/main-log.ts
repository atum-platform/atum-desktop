import fs from 'node:fs'
import { appendFile, mkdir, rename, stat } from 'node:fs/promises'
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
  const pending: string[] = []
  let dirReady = false
  let currentSize: number | undefined
  let draining: Promise<void> | undefined

  const drain = async (): Promise<void> => {
    while (pending.length > 0) {
      const chunk = pending.splice(0, pending.length).join('')

      try {
        if (!dirReady) {
          await mkdir(directory, { recursive: true, mode: 0o700 })
          dirReady = true
        }

        if (currentSize === undefined) {
          try {
            currentSize = (await stat(file)).size
          } catch {
            currentSize = 0
          }
        }

        if (currentSize > MAIN_LOG_LIMIT) {
          try {
            await rename(file, rotated)
          } catch {
            /* Rotation is best-effort; continue appending. */
          }

          currentSize = 0
        }

        await appendFile(file, chunk, { mode: 0o600 })
        currentSize += Buffer.byteLength(chunk, 'utf8')
      } catch {
        /* Diagnostics only. */
        currentSize = undefined
      }
    }
  }

  const schedule = () => {
    draining ??= drain().finally(() => {
      draining = undefined

      if (pending.length > 0) {
        schedule()
      }
    })
  }

  const write = (level: 'warn' | 'error', args: unknown[]) => {
    if (typeof args[0] !== 'string' || !args[0].startsWith('[')) {
      return
    }

    pending.push(`${now().toISOString()} ${level} ${args.map(describe).join(' ')}\n`)
    schedule()
  }

  for (const level of ['warn', 'error'] as const) {
    const original = target[level].bind(target)

    target[level] = (...args: unknown[]) => {
      original(...args)
      write(level, args)
    }
  }

  return {
    async flush(): Promise<void> {
      while (draining || pending.length > 0) {
        if (!draining && pending.length > 0) {
          schedule()
        }

        await draining
      }
    },
    flushSync(): void {
      if (pending.length === 0) {
        return
      }

      const chunk = pending.splice(0, pending.length).join('')

      try {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
        dirReady = true

        if (fs.existsSync(file) && fs.statSync(file).size > MAIN_LOG_LIMIT) {
          fs.renameSync(file, rotated)
          currentSize = 0
        }

        fs.appendFileSync(file, chunk, { mode: 0o600 })
        currentSize = (currentSize ?? 0) + Buffer.byteLength(chunk, 'utf8')
      } catch {
        /* Diagnostics only. */
      }
    }
  }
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
