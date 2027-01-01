import { randomBytes } from 'node:crypto'
import { closeSync, constants, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { type FileHandle, mkdir, open, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export interface DurableWriteOptions {
  mode?: number
  dirMode?: number
  requireDirectorySync?: boolean
}

export interface DurableWriteAsyncOptions extends DurableWriteOptions {
  /** For indexes shared with synchronous writers, validate and rename in one event-loop turn. */
  beforeCommit?: () => void
  /** Create the parent directory if missing before staging the sibling file (default: true). */
  ensureParentDir?: boolean
  /** Test seam for forcing short writes or partial write failures. */
  writeChunk?: (file: FileHandle, bytes: Buffer, offset: number) => Promise<number>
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

export async function syncDirectoryAsync(directory: string, required = false): Promise<void> {
  let handle: FileHandle | null = null

  try {
    handle = await open(directory, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0))
    await handle.sync()
  } catch (error) {
    if (required && process.platform !== 'win32') {
      throw error
    }
  } finally {
    await handle?.close().catch(() => {})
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

/** Async crash-safe write-then-rename with exclusive no-follow creation, fsync, and parent dir sync. */
export async function writeFileDurablyAsync(
  filePath: string,
  data: string | Uint8Array | AsyncIterable<Uint8Array>,
  options?: DurableWriteAsyncOptions
): Promise<void> {
  const mode = options?.mode ?? 0o600
  const dirMode = options?.dirMode ?? 0o700
  const directory = dirname(filePath)

  if (options?.ensureParentDir !== false) {
    await mkdir(directory, { recursive: true, mode: dirMode })
  }

  // The destination itself may already use the filesystem's full name limit.
  const temporary = join(directory, `.atum-save-${randomBytes(16).toString('hex')}.tmp`)
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)
  let handle: FileHandle | null = null
  let ownsTemporary = false

  try {
    handle = await open(temporary, flags, mode)
    ownsTemporary = true

    if (process.platform !== 'win32') {
      await handle.chmod(mode)
    }

    if (options?.writeChunk) {
      if (typeof data !== 'string' && !ArrayBuffer.isView(data)) {
        throw new TypeError('writeChunk requires string or Uint8Array data')
      }

      const bytes = typeof data === 'string'
        ? Buffer.from(data, 'utf8')
        : Buffer.from(data.buffer, data.byteOffset, data.byteLength)
      let offset = 0

      while (offset < bytes.byteLength) {
        const written = await options.writeChunk(handle, bytes, offset)

        if (!Number.isInteger(written) || written <= 0 || written > bytes.byteLength - offset) {
          throw new Error('USER_SELECTED_FILE_WRITE_INCOMPLETE')
        }

        offset += written
      }
    } else {
      await writeFile(handle, data)
    }

    await handle.sync()
    await handle.close()
    handle = null
    if (options?.beforeCommit) {
      options.beforeCommit()
      renameSync(temporary, filePath)
    } else {
      await rename(temporary, filePath)
    }
    ownsTemporary = false
  } catch (error) {
    await handle?.close().catch(() => {})

    if (ownsTemporary) {
      await rm(temporary, { force: true }).catch(() => {})
    }

    throw error
  }

  await syncDirectoryAsync(directory, options?.requireDirectorySync)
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
