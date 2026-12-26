import { randomUUID } from 'node:crypto'
import { closeSync, constants, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const atomicWriteQueues = new Map<string, Promise<void>>()

/**
 * Queued non-blocking atomic file write (`temp + rename`, mode `0o600` in a `0o700` parent)
 * that strictly serializes concurrent writes to the same target path so later callers never
 * race or lose updates while keeping the Electron main thread unblocked.
 */
export function writeFileAtomicallyQueued(filePath: string, data: string): Promise<void> {
  const key = resolve(filePath)
  const previous = atomicWriteQueues.get(key) ?? Promise.resolve()

  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await mkdir(dirname(filePath), { recursive: true, mode: 0o700 })
      const temporary = `${filePath}.${randomUUID()}.tmp`

      try {
        await writeFile(temporary, data, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
        await rename(temporary, filePath)
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined)
        throw error
      }
    })

  const settled = next.then(
    () => {
      if (atomicWriteQueues.get(key) === settled) {
        atomicWriteQueues.delete(key)
      }
    },
    () => {
      if (atomicWriteQueues.get(key) === settled) {
        atomicWriteQueues.delete(key)
      }
    }
  )

  atomicWriteQueues.set(key, settled)

  return next
}

export function syncDirectory(path: string) {
  try {
    const fd = openSync(path, 'r')

    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  } catch {
    // Directory fsync is best effort off macOS/APFS.
  }
}

/** Write-then-rename with fsync, so a crash leaves the old file or the new one, never half. */
export function writeFileDurably(path: string, data: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.next`
  rmSync(temporary, { force: true })
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)
  const fd = openSync(temporary, flags, 0o600)

  try {
    if (process.platform !== 'win32') {
      fchmodSync(fd, 0o600)
    }

    writeFileSync(fd, data)
    fsyncSync(fd)
  } catch (error) {
    closeSync(fd)
    rmSync(temporary, { force: true })
    throw error
  }

  closeSync(fd)
  renameSync(temporary, path)
  syncDirectory(dirname(path))
}

export function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }

    throw error
  }
}

export function removeDurably(path: string): void {
  rmSync(path, { force: true })
  syncDirectory(dirname(path))
}
