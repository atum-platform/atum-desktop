import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  isValidLoopbackPort,
  MAX_WORK_PORT_HISTORY,
  portFromLoopbackOrigin,
  readWorkPort,
  recordWorkPort,
  removeWorkPort
} from './port-store'

const dirs: string[] = []

function makePath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'work-port-store-'))
  dirs.push(dir)

  return join(dir, 'work', 'port.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('Work port store (work/port.json)', () => {
  it('writes and reads preferred port and deduplicated bounded history durably', () => {
    const path = makePath()
    expect(readWorkPort(path)).toBeUndefined()

    const first = recordWorkPort(path, 54300, new Date('2026-12-08T10:00:00.000Z'))
    expect(first).toEqual({
      version: 1,
      preferred: 54300,
      history: [{ port: 54300, lastUsedAt: '2026-12-08T10:00:00.000Z' }]
    })
    expect(readWorkPort(path)).toEqual(first)

    const second = recordWorkPort(path, 54301, new Date('2026-12-08T11:00:00.000Z'))
    expect(second.preferred).toBe(54301)
    expect(second.history).toEqual([
      { port: 54301, lastUsedAt: '2026-12-08T11:00:00.000Z' },
      { port: 54300, lastUsedAt: '2026-12-08T10:00:00.000Z' }
    ])

    // Reusing an older port moves it to the top without duplicating.
    const third = recordWorkPort(path, 54300, new Date('2026-12-08T12:00:00.000Z'))
    expect(third.preferred).toBe(54300)
    expect(third.history).toEqual([
      { port: 54300, lastUsedAt: '2026-12-08T12:00:00.000Z' },
      { port: 54301, lastUsedAt: '2026-12-08T11:00:00.000Z' }
    ])

    // History is strictly bounded.
    for (let i = 0; i < MAX_WORK_PORT_HISTORY + 5; i++) {
      recordWorkPort(path, 55000 + i, new Date(1_765_000_000_000 + i * 1000))
    }
    const bounded = readWorkPort(path)!
    expect(bounded.history).toHaveLength(MAX_WORK_PORT_HISTORY)
    expect(bounded.preferred).toBe(55000 + MAX_WORK_PORT_HISTORY + 4)
    expect(bounded.history[0]?.port).toBe(bounded.preferred)

    // Remove durably deletes port.json.
    removeWorkPort(path)
    expect(existsSync(path)).toBe(false)
    expect(readWorkPort(path)).toBeUndefined()
  })

  it('ignores corrupt or out-of-range port files safely', () => {
    const path = makePath()
    recordWorkPort(path, 51234)
    writeFileSync(path, '{not valid json')
    expect(readWorkPort(path)).toBeUndefined()

    writeFileSync(path, JSON.stringify({ version: 1, preferred: 99999, history: [] }))
    expect(readWorkPort(path)).toBeUndefined()

    writeFileSync(path, JSON.stringify({ version: 2, preferred: 51234, history: [] }))
    expect(readWorkPort(path)).toBeUndefined()

    // No temp file left behind on valid writes.
    recordWorkPort(path, 51234)
    expect(existsSync(`${path}.next`)).toBe(false)
    expect(JSON.parse(readFileSync(path, 'utf8')).preferred).toBe(51234)
  })

  it('validates ports and extracts ports strictly from 127.0.0.1 loopback origins', () => {
    expect(isValidLoopbackPort(1)).toBe(true)
    expect(isValidLoopbackPort(65535)).toBe(true)
    expect(isValidLoopbackPort(0)).toBe(false)
    expect(isValidLoopbackPort(65536)).toBe(false)
    expect(isValidLoopbackPort(12.5)).toBe(false)

    expect(portFromLoopbackOrigin('http://127.0.0.1:54300')).toBe(54300)
    expect(portFromLoopbackOrigin('http://127.0.0.1:65536')).toBeUndefined()
    expect(portFromLoopbackOrigin('http://localhost:54300')).toBeUndefined()
    expect(portFromLoopbackOrigin('https://127.0.0.1:54300')).toBeUndefined()
    expect(portFromLoopbackOrigin('http://127.0.0.1:54300/')).toBeUndefined()
  })
})
