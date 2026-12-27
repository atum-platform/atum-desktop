import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { matrixDiskReserve } from './disk-reserve'

const directories: string[] = []

afterEach(() => {
  directories.splice(0).forEach(directory => rmSync(directory, { recursive: true, force: true }))
})

function folder() {
  const directory = mkdtempSync(path.join(tmpdir(), 'atum-disk-reserve-'))
  directories.push(directory)

  return directory
}

describe('the room kept on the disk for a token save ', () => {
  it('is a real file of the asked size, made only while the disk has room to spare', async () => {
    const file = path.join(folder(), 'credentials.reserve')
    let free = 10_000
    const reserve = matrixDiskReserve(file, { bytes: 64 * 1024, minFreeBytes: 1024 * 1024, retryMs: 0, freeBytes: () => free })

    // Nearly full already: the reserve never takes the last of it.
    await reserve.ensure()
    expect(existsSync(file)).toBe(false)

    free = 512 * 1024 * 1024
    await reserve.ensure()
    const made = statSync(file)
    expect(made.size).toBe(64 * 1024)
    // Written, not sparse: deleting it gives the blocks back.
    expect(made.blocks * 512).toBeGreaterThanOrEqual(64 * 1024)
    expect(readFileSync(file).every(byte => byte === 0)).toBe(false)
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('gives its room back on release, then waits before keeping it again', async () => {
    const file = path.join(folder(), 'credentials.reserve')
    let now = 0
    const reserve = matrixDiskReserve(file, { bytes: 4096, minFreeBytes: 0, retryMs: 60_000, now: () => now, freeBytes: () => 1e12 })

    await reserve.ensure()
    expect(existsSync(file)).toBe(true)
    expect(reserve.release()).toBe(true)
    expect(existsSync(file)).toBe(false)
    // Nothing left to give.
    expect(reserve.release()).toBe(false)

    // The disk was just full: no new reserve for a while, even with a save landing meanwhile.
    now = 59_999
    await reserve.ensure()
    expect(existsSync(file)).toBe(false)

    now = 60_000
    await reserve.ensure()
    expect(statSync(file).size).toBe(4096)
  })

  it('outlives a restart: a reserve kept by an earlier run counts and can be released', async () => {
    const file = path.join(folder(), 'credentials.reserve')
    writeFileSync(file, Buffer.alloc(4096, 7))
    let writes = 0

    const reserve = matrixDiskReserve(file, {
      bytes: 4096,
      minFreeBytes: 0,
      retryMs: 0,
      freeBytes: () => {
        writes++

        return 1e12
      }
    })

    await reserve.ensure()
    // Already there at its size: not written again.
    expect(writes).toBe(0)
    expect(readFileSync(file).every(byte => byte === 7)).toBe(true)
    expect(reserve.release()).toBe(true)
    expect(existsSync(file)).toBe(false)
  })

  it('never throws: an unwritable folder or a failing disk check only means no reserve', async () => {
    const missing = path.join(folder(), 'gone', 'deeper', 'credentials.reserve')
    const reserve = matrixDiskReserve(missing, { bytes: 4096, minFreeBytes: 0, retryMs: 0, freeBytes: () => 1e12 })
    await expect(Promise.resolve(reserve.ensure())).resolves.toBeUndefined()
    expect(reserve.release()).toBe(false)

    const file = path.join(folder(), 'credentials.reserve')

    const failing = matrixDiskReserve(file, {
      bytes: 4096,
      minFreeBytes: 0,
      retryMs: 0,
      freeBytes: () => {
        throw new Error('statfs failed')
      }
    })

    await expect(Promise.resolve(failing.ensure())).resolves.toBeUndefined()
    expect(existsSync(file)).toBe(false)
  })

  it('coalesces concurrent ensure calls and aborts cleanly if release runs mid-flight', async () => {
    const file = path.join(folder(), 'credentials.reserve')
    let resolveFree!: (bytes: number) => void
    let freeChecks = 0
    let freeStarted!: () => void
    const freeCalled = new Promise<void>(resolve => {
      freeStarted = resolve
    })

    const reserve = matrixDiskReserve(file, {
      bytes: 64 * 1024,
      minFreeBytes: 0,
      retryMs: 0,
      freeBytes: () => {
        freeChecks += 1
        freeStarted()

        return new Promise<number>(resolve => {
          resolveFree = resolve
        })
      }
    })

    const first = reserve.ensure()
    const second = reserve.ensure()
    expect(second).toBe(first)
    await freeCalled
    expect(reserve.release()).toBe(false)
    resolveFree(1e12)
    await first
    expect(freeChecks).toBe(1)
    expect(existsSync(file)).toBe(false)
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })
})
