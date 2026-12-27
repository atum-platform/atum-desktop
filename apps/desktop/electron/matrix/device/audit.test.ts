import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { FileAuditWriter } from './audit'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'atum-audit-'))
  dirs.push(dir)

  return dir
}

describe('FileAuditWriter', () => {
  it('buffers and flushes JSONL lines asynchronously in strict order with UTC day rotation', async () => {
    const dir = tempDir()
    const times = [Date.UTC(2026, 9, 1, 10, 0, 0), Date.UTC(2026, 9, 1, 10, 0, 1), Date.UTC(2026, 9, 2, 0, 0, 0)]
    let index = 0
    const writer = new FileAuditWriter(dir, () => times[index++]!)

    writer.record({ decision: 'admitted', summary: 'first' })
    writer.record({ decision: 'approved', summary: 'second' })
    writer.record({ decision: 'stopped', summary: 'next-day' })

    await writer.flush()

    const day1 = readFileSync(path.join(dir, '2026-10-01.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const day2 = readFileSync(path.join(dir, '2026-10-02.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))

    expect(day1).toEqual([
      { at: times[0], decision: 'admitted', summary: 'first' },
      { at: times[1], decision: 'approved', summary: 'second' }
    ])
    expect(day2).toEqual([{ at: times[2], decision: 'stopped', summary: 'next-day' }])
  })

  it('retains a failed day ahead of later entries and resumes after the filesystem recovers', async () => {
    const dir = tempDir()
    const first = path.join(dir, '2026-10-01.jsonl')
    const second = path.join(dir, '2026-10-02.jsonl')
    mkdirSync(first)
    let at = Date.UTC(2026, 9, 1)
    const writer = new FileAuditWriter(dir, () => at)
    writer.record({ decision: 'admitted' })
    at += 86_400_000
    writer.record({ decision: 'approved' })
    await writer.flush()
    rmSync(first, { recursive: true })
    writer.record({ decision: 'stopped' })
    await writer.flush()
    expect(JSON.parse(readFileSync(first, 'utf8')).decision).toBe('admitted')
    expect(readFileSync(second, 'utf8').trim().split('\n').map(line => JSON.parse(line).decision))
      .toEqual(['approved', 'stopped'])
  })

  it('does not let a synchronous teardown jump ahead of an active flush', async () => {
    const dir = tempDir()
    const writer = new FileAuditWriter(dir, () => Date.UTC(2026, 9, 1))
    writer.record({ decision: 'admitted' })
    const first = writer.flush()
    writer.record({ decision: 'approved' })
    writer.flushSync()
    await first
    const lines = readFileSync(path.join(dir, '2026-10-01.jsonl'), 'utf8').trim().split('\n')
    expect(lines.map(line => JSON.parse(line).decision)).toEqual(['admitted', 'approved'])
  })

  it('drains buffered lines synchronously via flushSync() on shutdown', () => {
    const dir = tempDir()
    const at = Date.UTC(2026, 9, 5, 12, 0, 0)
    const writer = new FileAuditWriter(dir, () => at)

    writer.record({ decision: 'refused', summary: 'teardown' })
    writer.flushSync()

    const lines = readFileSync(path.join(dir, '2026-10-05.jsonl'), 'utf8').trim().split('\n')
    expect(lines.map(line => JSON.parse(line))).toEqual([{ at, decision: 'refused', summary: 'teardown' }])
  })

  it('preserves synchronous custom append seam and swallows write failures', () => {
    const dir = tempDir()
    const seen: Array<{ file: string; line: string }> = []
    const at = Date.UTC(2026, 9, 6, 8, 0, 0)
    const writer = new FileAuditWriter(dir, () => at, (file, line) => {
      seen.push({ file, line })
    })

    writer.record({ decision: 'admitted', summary: 'sync-seam' })
    expect(seen).toHaveLength(1)
    expect(JSON.parse(seen[0]!.line)).toEqual({ at, decision: 'admitted', summary: 'sync-seam' })

    const failing = new FileAuditWriter(dir, () => at, () => {
      throw new Error('disk full')
    })
    expect(() => failing.record({ decision: 'refused', summary: 'ignored' })).not.toThrow()
  })
})
