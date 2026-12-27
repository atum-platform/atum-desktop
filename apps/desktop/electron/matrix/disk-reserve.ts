import { randomBytes } from 'node:crypto'
import { unlinkSync } from 'node:fs'
import { type FileHandle, open, rename, stat, statfs, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'

const randomBytesAsync = promisify(randomBytes)

/**
 * A little room kept on this Mac's disk for the one write that must not fail: saving a token
 * rotation ( pass 4). On 2026-10-04 the Mac mini's
 * disk filled up and the rotation the sign-in server had just made could not be saved. A
 * rotation that can't be saved is held and never ends the session (account.ts HeldRotation),
 * but the chats wait for it; this keeps the save itself working: when the vault write fails,
 * the reserve is deleted and the write is tried once more in its room.
 *
 * The reserve is a file of random bytes (never sparse, never compressible) next to the vault.
 * It is made only while the disk has room to spare (`minFreeBytes` beyond the reserve itself),
 * so it never takes the last of a nearly full disk, and it is made again at most once per
 * `retryMs` after it was used or could not be made. Nothing here throws.
 *
 * One limit (APFS): a local Time Machine snapshot taken after the reserve was made still holds
 * its blocks, so deleting it frees nothing until macOS thins that snapshot, which it does first
 * under disk pressure. The rotation is then held until the disk has room.
 */
export interface MatrixDiskReserve {
  /** Makes the reserve when it is missing and the disk has room to spare. */
  ensure(): Promise<void> | void
  /** Deletes the reserve so a failed write can try again in its room; true when there was one. */
  release(): boolean
}

/** Room for many saves of the vault (tens of KB, written whole next to the old one). */
export const MATRIX_DISK_RESERVE_BYTES = 2 * 1024 * 1024
/** Never made unless the disk keeps at least this much free beside it. */
const MIN_FREE_BYTES = 64 * 1024 * 1024
/** After the reserve was used, or could not be made, the wait before making it again. */
const RETRY_MS = 10 * 60_000
const CHUNK_BYTES = 256 * 1024

export function matrixDiskReserve(
  file: string,
  {
    bytes = MATRIX_DISK_RESERVE_BYTES,
    minFreeBytes = MIN_FREE_BYTES,
    retryMs = RETRY_MS,
    now = Date.now,
    freeBytes = async (directory: string) => {
      const stats = await statfs(directory)

      return stats.bavail * stats.bsize
    }
  }: {
    bytes?: number
    minFreeBytes?: number
    retryMs?: number
    now?: () => number
    freeBytes?: (directory: string) => number | Promise<number>
  } = {}
): MatrixDiskReserve {
  // Unknown until looked at: the reserve outlives restarts.
  let present: boolean | undefined
  let nextTry = Number.NEGATIVE_INFINITY
  let generation = 0
  let inFlight: Promise<void> | undefined

  const make = async (expectedGeneration: number): Promise<void> => {
    const temporary = `${file}.tmp`
    let handle: FileHandle | undefined

    try {
      handle = await open(temporary, 'w', 0o600)

      for (let written = 0; written < bytes; ) {
        if (generation !== expectedGeneration) {
          return
        }

        const chunk = await randomBytesAsync(Math.min(CHUNK_BYTES, bytes - written))

        if (generation !== expectedGeneration) {
          return
        }

        for (let offset = 0; offset < chunk.length; ) {
          const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset)

          if (bytesWritten <= 0) {
            throw new Error('short_write')
          }

          offset += bytesWritten
          written += bytesWritten
        }
      }

      await handle.close()
      handle = undefined

      if (generation !== expectedGeneration) {
        await unlink(temporary).catch(() => {})

        return
      }

      await rename(temporary, file)

      if (generation !== expectedGeneration) {
        await unlink(file).catch(() => {})

        return
      }

      present = true
    } catch {
      // Best-effort cleanup below; nothing here throws.
    } finally {
      if (handle !== undefined) {
        await handle.close().catch(() => {})
      }

      if (!present || generation !== expectedGeneration) {
        await unlink(temporary).catch(() => {})
      }
    }
  }

  return {
    ensure() {
      if (inFlight) {
        return inFlight
      }

      if (present || now() < nextTry) {
        return Promise.resolve()
      }

      nextTry = now() + retryMs
      const expectedGeneration = generation

      const run = (async () => {
        try {
          if ((await stat(file)).size === bytes) {
            if (generation === expectedGeneration) {
              present = true
            }

            return
          }
        } catch {
          // Not made yet, or deleted: made below when there is room.
        }

        try {
          if ((await freeBytes(dirname(file))) < minFreeBytes + bytes) {
            return
          }
        } catch {
          return
        }

        if (generation !== expectedGeneration) {
          return
        }

        await make(expectedGeneration)
      })().finally(() => {
        if (inFlight === run) {
          inFlight = undefined
        }
      })

      inFlight = run

      return run
    },

    release() {
      generation += 1
      present = false

      try {
        unlinkSync(file)
      } catch {
        return false
      }

      nextTry = now() + retryMs

      return true
    }
  }
}
