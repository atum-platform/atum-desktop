import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { writeFileDurablyAsync } from './files'

describe('writeFileDurablyAsync streaming', () => {
  let directory = ''

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'atum-durable-stream-'))
  })

  afterEach(async () => {
    await rm(directory, { force: true, recursive: true })
  })

  it('writes an AsyncIterable<Uint8Array> durably with requested mode and leaves no temp file', async () => {
    const target = path.join(directory, 'helper.bin')

    async function* chunks() {
      yield Buffer.from('part-one-')
      yield Buffer.from('part-two')
    }

    await writeFileDurablyAsync(target, chunks(), { mode: 0o755, ensureParentDir: false })

    await expect(readFile(target, 'utf8')).resolves.toBe('part-one-part-two')
    await expect(readdir(directory)).resolves.toEqual(['helper.bin'])

    if (process.platform !== 'win32') {
      expect((await stat(target)).mode & 0o7777).toBe(0o755)
    }
  })

  it('removes its temp file and preserves an existing destination when the iterable throws', async () => {
    const target = path.join(directory, 'helper.bin')

    await writeFile(target, 'previous', { mode: 0o600 })

    async function* failingChunks() {
      yield Buffer.from('partial')
      throw new Error('stream_aborted')
    }

    await expect(writeFileDurablyAsync(target, failingChunks(), { mode: 0o755, ensureParentDir: false })).rejects.toThrow(
      'stream_aborted'
    )
    await expect(readFile(target, 'utf8')).resolves.toBe('previous')
    await expect(readdir(directory)).resolves.toEqual(['helper.bin'])
  })

  it('rejects combining writeChunk with an AsyncIterable and cleans up its temp file', async () => {
    const target = path.join(directory, 'helper.bin')

    async function* chunks() {
      yield Buffer.from('unused')
    }

    await expect(
      writeFileDurablyAsync(target, chunks(), {
        ensureParentDir: false,
        writeChunk: async () => 1
      })
    ).rejects.toThrow(TypeError)
    await expect(readdir(directory)).resolves.toEqual([])
  })
})
