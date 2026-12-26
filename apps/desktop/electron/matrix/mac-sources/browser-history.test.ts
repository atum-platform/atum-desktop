import { readdirSync } from 'node:fs'
import { mkdtemp, rm, stat, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  discoverChromeHistoryDatabasesAsync,
  MacBrowserHistoryError,
  openCopiedChromeHistoryAsync,
  readBrowserHistoryAsync
} from './browser-history'
import { createFixtureDatabase } from './test-fixtures'

const temporary: string[] = []

async function browserFixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'atum-browser-history-'))
  temporary.push(directory)
  const safariPath = createFixtureDatabase('safari-history', path.join(directory, 'Safari', 'History.db'))
  const chromeRoot = path.join(directory, 'Chrome')
  createFixtureDatabase('chrome-history', path.join(chromeRoot, 'Default', 'History'))

  return { directory, safariPath, chromeRoot }
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('fixture-only browser history reads', () => {
  it('keeps SQLite copies private and removes them on close or a refused sidecar', async () => {
    const fixture = await browserFixture()
    const source = path.join(fixture.chromeRoot, 'Default', 'History')
    const open = () => openCopiedChromeHistoryAsync(source, () => fixture.directory)
    const copies = () => readdirSync(fixture.directory).filter(name => name.startsWith('atum-chrome-history-'))
    const opened = await open()

    try {
      expect(copies()).toHaveLength(1)
      const folder = path.join(fixture.directory, copies()[0]!)
      expect((await stat(folder)).mode & 0o777).toBe(0o700)
      expect((await stat(path.join(folder, 'History'))).mode & 0o777).toBe(0o600)
    } finally {
      await opened.close()
    }

    expect(copies()).toEqual([])
    for (const suffix of ['-wal', '-shm', '-journal']) {
      await symlink(fixture.safariPath, source + suffix)
      await expect(open()).rejects.toMatchObject({ code: 'unavailable' })
      expect(copies()).toEqual([])
      await rm(source + suffix)
    }
  })

  it('discovers Chrome profiles, copies locked-style databases, and strips URL secrets', async () => {
    const fixture = await browserFixture()
    const result = await readBrowserHistoryAsync(
      { browser: 'all', days: 30, limit: 100, mode: 'recent' },
      {
        safariPath: fixture.safariPath,
        chromeRoot: fixture.chromeRoot,
        now: () => Date.parse('2026-10-28T12:00:00.000Z'),
        tmpDir: () => fixture.directory
      }
    )

    expect(await discoverChromeHistoryDatabasesAsync(fixture.chromeRoot)).toHaveLength(1)
    expect(result.history.map(entry => `${entry.browser}:${entry.domain}${entry.path}`)).toEqual([
      'chrome:work.example.test/tools',
      'safari:docs.example.test/research',
      'chrome:docs.example.test/editor',
      'chrome:travel.example.test/guide',
      'chrome:code.example.test/projects/atum'
    ])
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('?')
    expect(serialized).not.toContain('#')
    expect(serialized).not.toContain('token')
    expect(serialized).not.toContain('eyJhbGci')
    expect(serialized).not.toContain('0123456789abcdef0123456789abcdef')
    expect(serialized).not.toContain('X-Amz')
    expect(serialized).not.toContain('Reset password')
    expect(serialized).toContain('VS Code tips')
    expect(serialized).toContain('Passport guide')
    expect(readdirSync(fixture.directory).some(name => name.startsWith('atum-chrome-history-'))).toBe(false)
  })

  it('orders top pages by visit count and applies the requested total cap', async () => {
    const fixture = await browserFixture()
    const result = await readBrowserHistoryAsync(
      { browser: 'all', days: 30, limit: 2, mode: 'top' },
      {
        safariPath: fixture.safariPath,
        chromeRoot: fixture.chromeRoot,
        now: () => Date.parse('2026-10-28T12:00:00.000Z'),
        tmpDir: () => fixture.directory
      }
    )

    expect(result.history.map(entry => entry.visits)).toEqual([15, 8])
  })

  it('reports Full Disk Access when Safari cannot be opened and returns Chrome for all', async () => {
    const fixture = await browserFixture()
    const options = {
      safariPath: path.join(fixture.directory, 'missing-safari.db'),
      chromeRoot: fixture.chromeRoot,
      now: () => Date.parse('2026-10-28T12:00:00.000Z'),
      tmpDir: () => fixture.directory
    }

    await expect(
      readBrowserHistoryAsync({ browser: 'safari', days: 30, limit: 10, mode: 'recent' }, options)
    ).rejects.toThrowError(new MacBrowserHistoryError('permission_needed'))

    const partial = await readBrowserHistoryAsync({ browser: 'all', days: 30, limit: 10, mode: 'recent' }, options)
    expect(partial.permissionNeeded).toEqual(['full_disk'])
    expect(partial.history.every(entry => entry.browser === 'chrome')).toBe(true)
  })
})
