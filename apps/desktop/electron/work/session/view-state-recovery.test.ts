import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { WORK_VIEW_STATE_MAX_CANDIDATE_BYTES, WORK_VIEW_STATE_MAX_CANDIDATES } from '../sidecar/view-state-contract'

import { workSessionPaths } from './paths'
import { readViewStateImportMarker, readViewStateMirror, WorkViewStateRecovery } from './view-state-recovery'

const dirs: string[] = []

function createAccount(prefix = 'work-vs-recovery-') {
  const root = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(root)
  const account = { key: 'acct-key', generation: 1, root }
  const paths = workSessionPaths(account)

  return { account, paths }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('WorkViewStateRecovery JSON mirror & idempotent view-state-import.json marker', () => {
  it('refuses a redirected mirror or Work directory without reading or writing another home', () => {
    const target = createAccount()
    const linked = createAccount()
    const recovery = new WorkViewStateRecovery()
    const origin = 'http://127.0.0.1:50000'
    const update = { rightPanelState: '{"v":2}' }
    recovery.recordState(target.account, target.paths, origin, update)
    symlinkSync(target.paths.work, linked.paths.work, 'dir')
    expect(recovery.capture(linked.account)).toEqual([])
    expect(recovery.recordState(linked.account, linked.paths, origin, { rightPanelState: null })).toBe(false)
    expect(recovery.confirmImported(linked.account, linked.paths, origin, [])).toBe(false)
    expect(() => recovery.clear(linked.account, linked.paths)).toThrow('work_state_directory_invalid')
    expect(readViewStateMirror(target.paths.viewStateMirror)).toHaveLength(1)
    const leaf = createAccount()
    mkdirSync(leaf.paths.work)
    symlinkSync(target.paths.viewStateMirror, leaf.paths.viewStateMirror)
    expect(recovery.capture(leaf.account)).toEqual([])
    expect(recovery.recordState(leaf.account, leaf.paths, origin, update)).toBe(false)
  })

  it('keeps the newest origins readable when escaping JSON pushes the mirror over its byte limit', () => {
    const { account, paths } = createAccount()
    const recovery = new WorkViewStateRecovery()
    const rightPanelState = JSON.stringify({ tabs: '"'.repeat(480_000) })
    for (let i = 0; i < 5; i++) {
      expect(recovery.recordState(account, paths, `http://127.0.0.1:${41000 + i}`, { rightPanelState }, new Date(i))).toBe(true)
    }
    expect(statSync(paths.viewStateMirror).size).toBeLessThanOrEqual(8 * 1024 * 1024)
    const reloaded = new WorkViewStateRecovery().capture(account)
    expect(reloaded.map(row => row.origin)).toEqual([41004, 41003, 41002, 41001].map(port => `http://127.0.0.1:${port}`))
    expect(recovery.recordState(account, paths, reloaded[0].origin, { presentationSlideState: rightPanelState })).toBe(false)
    expect(readViewStateMirror(paths.viewStateMirror)[0].rightPanelState).toBe(rightPanelState)
  })

  it('persists allowlisted view state across loopback port changes, writes marker only on confirm, and re-offers on later port fallback', () => {
    const { account, paths } = createAccount()
    const recovery = new WorkViewStateRecovery()

    expect(
      recovery.recordState(
        account,
        paths,
        'http://127.0.0.1:50237',
        { rightPanelState: '{"v":2,"n":"oldest"}' },
        new Date(1000)
      )
    ).toBe(true)
    expect(
      recovery.recordState(
        account,
        paths,
        'http://127.0.0.1:54165',
        { rightPanelState: '{"v":2,"n":"mid"}', presentationSlideState: '{"v":1,"s":7}' },
        new Date(2000)
      )
    ).toBe(true)
    expect(
      recovery.recordState(
        account,
        paths,
        'http://127.0.0.1:56420',
        { rightPanelState: '{"v":2,"n":"newest"}' },
        new Date(3000)
      )
    ).toBe(true)

    const expectedCandidates = [
      { origin: 'http://127.0.0.1:56420', lastModifiedMs: 3000, rightPanelState: '{"v":2,"n":"newest"}' },
      { origin: 'http://127.0.0.1:54165', lastModifiedMs: 2000, rightPanelState: '{"v":2,"n":"mid"}', presentationSlideState: '{"v":1,"s":7}' },
      { origin: 'http://127.0.0.1:50237', lastModifiedMs: 1000, rightPanelState: '{"v":2,"n":"oldest"}' }
    ]

    // Fresh instance simulates a full Desktop restart reading work/view-state.json.
    const restarted = new WorkViewStateRecovery()
    restarted.capture(account)

    const currentOrigin = 'http://127.0.0.1:60001'

    // Before page confirms: no marker on disk, repeated reads return the same newest-first candidates.
    expect(existsSync(paths.viewStateImport)).toBe(false)
    expect(restarted.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates: expectedCandidates })
    expect(restarted.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates: expectedCandidates })

    // Partial confirmation marks only confirmed origins.
    expect(
      restarted.confirmImported(
        account,
        paths,
        currentOrigin,
        ['http://127.0.0.1:56420'],
        new Date('2026-12-08T12:00:00.000Z')
      )
    ).toBe(true)
    expect(readViewStateImportMarker(paths.viewStateImport)).toEqual({
      version: 1,
      targetOrigin: currentOrigin,
      importedOrigins: ['http://127.0.0.1:56420'],
      updatedAt: '2026-12-08T12:00:00.000Z'
    })
    expect(restarted.readPending(account, paths, currentOrigin).candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Confirm remaining origins -> pending becomes empty for currentOrigin.
    expect(
      restarted.confirmImported(account, paths, currentOrigin, ['http://127.0.0.1:54165', 'http://127.0.0.1:50237'])
    ).toBe(true)
    expect(restarted.readPending(account, paths, currentOrigin)).toEqual({ version: 1, candidates: [] })

    // If a later launch falls back to a NEW port (60002), marker targetOrigin differs so candidates are offered again.
    const fallbackOrigin = 'http://127.0.0.1:60002'
    expect(restarted.readPending(account, paths, fallbackOrigin).candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:56420',
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Excludes live origin when the live origin itself is among mirrored origins.
    expect(restarted.readPending(account, paths, 'http://127.0.0.1:56420').candidates.map(c => c.origin)).toEqual([
      'http://127.0.0.1:54165',
      'http://127.0.0.1:50237'
    ])

    // Rejects invalid origins on confirm and record.
    expect(restarted.confirmImported(account, paths, currentOrigin, ['https://evil.example'])).toBe(false)
    expect(restarted.recordState(account, paths, 'https://evil.example', { rightPanelState: '{"v":2}' })).toBe(false)

    // Clear removes in-memory snapshot and deletes both mirror and marker files.
    restarted.clear(account, paths)
    expect(existsSync(paths.viewStateImport)).toBe(false)
    expect(existsSync(paths.viewStateMirror)).toBe(false)
    expect(restarted.readPending(account, paths, fallbackOrigin)).toEqual({ version: 1, candidates: [] })
  })

  it('serves newly mirrored state immediately when restarting onto a new port in the same process', () => {
    const { account, paths } = createAccount('work-vs-refresh-')
    const recovery = new WorkViewStateRecovery()

    recovery.recordState(
      account,
      paths,
      'http://127.0.0.1:50001',
      { rightPanelState: '{"version":2,"tabs":["old"]}' },
      new Date(1000)
    )

    recovery.capture(account)
    expect(recovery.readPending(account, paths, 'http://127.0.0.1:51001').candidates).toEqual([
      { origin: 'http://127.0.0.1:50001', lastModifiedMs: 1000, rightPanelState: '{"version":2,"tabs":["old"]}' }
    ])

    // User opens new tabs and navigates to slide 7 under 51001 (mirrored via preload).
    recovery.recordState(
      account,
      paths,
      'http://127.0.0.1:51001',
      {
        rightPanelState: '{"version":2,"tabs":["deck.pptx","notes.md"]}',
        presentationSlideState: '{"version":1,"slide":7}'
      },
      new Date(2000)
    )

    // Same-process fallback/restart onto new port 51002 serves the fresh state newest-first!
    const refreshed = recovery.readPending(account, paths, 'http://127.0.0.1:51002')
    expect(refreshed.candidates[0]).toEqual({
      origin: 'http://127.0.0.1:51001',
      lastModifiedMs: 2000,
      rightPanelState: '{"version":2,"tabs":["deck.pptx","notes.md"]}',
      presentationSlideState: '{"version":1,"slide":7}'
    })
  })

  it('safely falls back to empty candidates on missing, corrupted, wrong-version, or malformed mirror files', () => {
    const { account, paths } = createAccount('work-vs-corrupt-')
    const recovery = new WorkViewStateRecovery()

    // Missing file
    expect(readViewStateMirror(paths.viewStateMirror)).toEqual([])
    expect(recovery.readPending(account, paths, 'http://127.0.0.1:60010')).toEqual({ version: 1, candidates: [] })

    // Corrupted JSON
    mkdirSync(dirname(paths.viewStateMirror), { recursive: true })
    writeFileSync(paths.viewStateMirror, '{not valid json')
    expect(readViewStateMirror(paths.viewStateMirror)).toEqual([])
    expect(recovery.capture(account)).toEqual([])

    // Wrong version
    writeFileSync(paths.viewStateMirror, JSON.stringify({ version: 99, origins: [] }))
    expect(readViewStateMirror(paths.viewStateMirror)).toEqual([])

    // Mixed valid and malformed/foreign/oversized entries: keeps only valid bounded loopback entries.
    const oversized = JSON.stringify({ pad: 'x'.repeat(WORK_VIEW_STATE_MAX_CANDIDATE_BYTES + 16) })
    writeFileSync(
      paths.viewStateMirror,
      JSON.stringify({
        version: 1,
        origins: [
          { origin: 'https://evil.example', lastModifiedMs: 9000, rightPanelState: '{"ok":true}' },
          { origin: 'http://127.0.0.1:50100', lastModifiedMs: 5000, rightPanelState: '[1,2,3]' },
          { origin: 'http://127.0.0.1:50101', lastModifiedMs: 6000, rightPanelState: oversized },
          { origin: 'http://127.0.0.1:50102', lastModifiedMs: 4000, rightPanelState: '{"valid":true}', secret: 'ignored' }
        ]
      })
    )

    expect(readViewStateMirror(paths.viewStateMirror)).toEqual([
      { origin: 'http://127.0.0.1:50102', lastModifiedMs: 4000, rightPanelState: '{"valid":true}' }
    ])
  })

  it('bounds mirrored origins to WORK_VIEW_STATE_MAX_CANDIDATES newest-first', () => {
    const { account, paths } = createAccount('work-vs-bound-')
    const recovery = new WorkViewStateRecovery()

    for (let i = 0; i < WORK_VIEW_STATE_MAX_CANDIDATES + 10; i++) {
      recovery.recordState(
        account,
        paths,
        `http://127.0.0.1:${40000 + i}`,
        { rightPanelState: JSON.stringify({ idx: i }) },
        new Date(10_000 + i)
      )
    }

    const saved = readViewStateMirror(paths.viewStateMirror)
    expect(saved).toHaveLength(WORK_VIEW_STATE_MAX_CANDIDATES)
    expect(saved[0].origin).toBe(`http://127.0.0.1:${40000 + WORK_VIEW_STATE_MAX_CANDIDATES + 9}`)
    expect(saved.at(-1)?.origin).toBe('http://127.0.0.1:40010')
  })
})
