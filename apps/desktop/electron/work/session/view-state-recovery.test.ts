import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { WorkViewStateCandidate } from '../sidecar/view-state-contract'

import { workSessionPaths } from './paths'
import { readViewStateImportMarker, WorkViewStateRecovery } from './view-state-recovery'

const dirs: string[] = []

function setup(candidates: WorkViewStateCandidate[]) {
  const root = mkdtempSync(join(tmpdir(), 'work-vs-recovery-'))
  dirs.push(root)
  const account = { key: 'acct-key', generation: 1, root }
  const paths = workSessionPaths(account)
  const recovery = new WorkViewStateRecovery({
    userData: join(root, 'userData'),
    readLevelDb: () => candidates
  })

  return { account, paths, recovery }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('WorkViewStateRecovery & idempotent view-state-import.json marker', () => {
  const candidates: WorkViewStateCandidate[] = [
    { origin: 'http://127.0.0.1:56420', lastModifiedMs: 3000, rightPanelState: '{"v":2,"n":"newest"}' },
    { origin: 'http://127.0.0.1:54165', lastModifiedMs: 2000, rightPanelState: '{"v":2,"n":"mid"}', presentationSlideState: '{"v":1,"s":7}' },
    { origin: 'http://127.0.0.1:50237', lastModifiedMs: 1000, rightPanelState: '{"v":2,"n":"oldest"}' }
  ]

  it('re-runs idempotently before marker confirmation, writes marker only on confirm, and re-offers on a later port fallback', () => {
    const { account, paths, recovery } = setup(candidates)
    recovery.capture(account)

    const currentOrigin = 'http://127.0.0.1:60001'

    // Before page confirms: no marker on disk, repeated reads return the same newest-first candidates.
    expect(existsSync(paths.viewStateImport)).toBe(false)
    expect(recovery.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates })
    expect(recovery.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates })

    // Partial confirmation marks only confirmed origins.
    expect(recovery.confirmImported(
      account, paths, currentOrigin, ['http://127.0.0.1:56420'], new Date('2026-12-08T12:00:00.000Z')
    )).toBe(true)
    expect(readViewStateImportMarker(paths.viewStateImport)).toEqual({
      version: 1,
      targetOrigin: currentOrigin,
      importedOrigins: ['http://127.0.0.1:56420'],
      updatedAt: '2026-12-08T12:00:00.000Z'
    })
    expect(recovery.readPending(account, paths, currentOrigin).candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Confirm remaining origins -> pending becomes empty for currentOrigin.
    expect(recovery.confirmImported(
      account, paths, currentOrigin, ['http://127.0.0.1:54165', 'http://127.0.0.1:50237']
    )).toBe(true)
    expect(recovery.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates: [] })

    // If a later launch falls back to a NEW port (60002), marker targetOrigin differs so candidates are offered again.
    const fallbackOrigin = 'http://127.0.0.1:60002'
    expect(recovery.readPending(account, paths, fallbackOrigin).candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:56420',
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Excludes live origin when the live origin itself is among captured origins.
    expect(recovery.readPending(account, paths, 'http://127.0.0.1:56420').candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Rejects invalid origins on confirm.
    expect(recovery.confirmImported(account, paths, currentOrigin, ['https://evil.example'])).toBe(false)

    // Clear removes in-memory snapshot and deletes durable marker.
    recovery.clear(account, paths)
    expect(existsSync(paths.viewStateImport)).toBe(false)
    expect(recovery.readPending(account, paths, fallbackOrigin)).toEqual({ version: 1, candidates: [] })
  })

  it('refreshes snapshot with newly written LevelDB state when restarting onto a new port in the same process', () => {
    const root = mkdtempSync(join(tmpdir(), 'work-vs-refresh-'))
    dirs.push(root)
    const account = { key: 'acct-refresh', generation: 1, root }
    const paths = workSessionPaths(account)

    let diskState: WorkViewStateCandidate[] = [
      { origin: 'http://127.0.0.1:50001', lastModifiedMs: 1000, rightPanelState: '{"version":2,"tabs":["old"]}' }
    ]

    const recovery = new WorkViewStateRecovery({
      userData: join(root, 'userData'),
      readLevelDb: () => diskState
    })

    // Initial boot on port 51001.
    recovery.capture(account)
    expect(recovery.readPending(account, paths, 'http://127.0.0.1:51001').candidates).toEqual(diskState)

    // User opens new tabs and navigates to slide 7 under 51001 (written to LevelDB on disk).
    diskState = [
      {
        origin: 'http://127.0.0.1:51001',
        lastModifiedMs: 2000,
        rightPanelState: '{"version":2,"tabs":["deck.pptx","notes.md"]}',
        presentationSlideState: '{"version":1,"slide":7}'
      },
      ...diskState
    ]

    // Same-process fallback/restart onto new port 51002 refreshes automatically and serves the fresh state!
    const refreshed = recovery.readPending(account, paths, 'http://127.0.0.1:51002')
    expect(refreshed.candidates[0]).toEqual({
      origin: 'http://127.0.0.1:51001',
      lastModifiedMs: 2000,
      rightPanelState: '{"version":2,"tabs":["deck.pptx","notes.md"]}',
      presentationSlideState: '{"version":1,"slide":7}'
    })
  })
})
