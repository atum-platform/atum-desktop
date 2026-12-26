import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { probeFullDiskAccess, resetFullDiskAccessCache } from './permissions'

describe('passive Full Disk Access detection', () => {
  afterEach(resetFullDiskAccessCache)

  it('opens existing databases read-only and returns granted only when every probe works', () => {
    const database = new DatabaseSync(':memory:')
    database.exec('CREATE TABLE proof (id INTEGER)')
    const open = vi.fn(() => database)

    expect(
      probeFullDiskAccess(
        { messages: '/fixture/chat.db', safari: '/fixture/history.db' },
        { exists: file => file.endsWith('chat.db'), open }
      )
    ).toBe('granted')
    expect(open).toHaveBeenCalledWith('/fixture/chat.db')
  })

  it('returns not-granted for TCC-style open failures and unknown when no database exists', () => {
    const denied = () => {
      const error = new Error('unable to open database file') as Error & { code: string }
      error.code = 'SQLITE_CANTOPEN'
      throw error
    }

    expect(
      probeFullDiskAccess(
        { messages: '/fixture/chat.db', safari: '/fixture/history.db' },
        { exists: () => true, open: denied }
      )
    ).toBe('not-granted')
    expect(
      probeFullDiskAccess(
        { messages: '/fixture/chat.db', safari: '/fixture/history.db' },
        { exists: () => false, open: denied }
      )
    ).toBe('unknown')
  })

  it('caches probe results within TTL and respects expiry, forceRefresh, and cache reset', () => {
    resetFullDiskAccessCache()
    let clock = 5_000

    const open = vi.fn(() => {
      const database = new DatabaseSync(':memory:')
      database.exec('CREATE TABLE proof (id INTEGER)')

      return database
    })

    const paths = { messages: '/fixture/ttl-chat.db', safari: '/fixture/ttl-history.db' }
    const deps = { exists: (file: string) => file.endsWith('ttl-chat.db'), open, cacheTtlMs: 4_000, now: () => clock }

    expect(probeFullDiskAccess(paths, deps)).toBe('granted')
    clock += 3_999
    expect(probeFullDiskAccess(paths, deps)).toBe('granted')
    expect(open).toHaveBeenCalledTimes(1)

    clock += 1
    expect(probeFullDiskAccess(paths, deps)).toBe('granted')
    expect(open).toHaveBeenCalledTimes(2)

    expect(probeFullDiskAccess(paths, { ...deps, forceRefresh: true })).toBe('granted')
    expect(open).toHaveBeenCalledTimes(3)

    resetFullDiskAccessCache()
    expect(probeFullDiskAccess(paths, deps)).toBe('granted')
    expect(open).toHaveBeenCalledTimes(4)
  })
})
