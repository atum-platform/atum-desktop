import { randomBytes } from 'node:crypto'
import { closeSync, constants, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface DurableWriteOptions {
  mode?: number
  dirMode?: number
  requireDirectorySync?: boolean
}

export function syncDirectory(path: string, required = false) {
  try {
    const fd = openSync(path, 'r')

    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  } catch (error) {
    // The purchase journals require a durable rename wherever directory fsync is supported.
    if (required && process.platform !== 'win32') { throw error }
  }
}

/** Write-then-rename with fsync, so a crash leaves the old file or the new one, never half. */
export function writeFileDurably(path: string, data: string, options?: DurableWriteOptions): void {
  const mode = options?.mode ?? 0o600
  const dirMode = options?.dirMode ?? 0o700
  mkdirSync(dirname(path), { recursive: true, mode: dirMode })
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)
  const fd = openSync(temporary, flags, mode)

  try {
    try {
      if (process.platform !== 'win32') {
        fchmodSync(fd, mode)
      }

      writeFileSync(fd, data)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }

    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }

  syncDirectory(dirname(path), options?.requireDirectorySync)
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
