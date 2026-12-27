import type * as FileSystem from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, it, vi } from 'vitest'

import { FileCheckoutJournal } from './checkout'
import { FileStoreJournal } from './store'

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof FileSystem>()

  return {
    ...fs,
    fsyncSync(fd: number) {
      if (fs.fstatSync(fd).isDirectory()) { throw new Error('directory sync failed') }
      fs.fsyncSync(fd)
    }
  }
})

it.skipIf(process.platform === 'win32')('fails both purchase journals if the rename cannot be synced', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'atum-journals-'))
  const key = 'a'.repeat(64)
  const intent = { idempotencyKey: '00000000-0000-4000-8000-af16785cab34', packId: 'pack', orderId: null }

  try {
    expect(() => new FileCheckoutJournal(root).write(key, intent)).toThrow('directory sync failed')
    expect(() => new FileStoreJournal(root).write(key, [])).toThrow('directory sync failed')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
