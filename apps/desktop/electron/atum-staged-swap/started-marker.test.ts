import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { markStarted, readStartedAt, readStartedPid } from './store'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {rmSync(dir, { recursive: true, force: true })}
})

const handoff = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atum-started-'))

  dirs.push(dir)

  return dir
}

describe('started marker', () => {
  // Every waiter, including one an already-running older version spawned, checks liveness with
  // `kill -0 "$(cat started)"`. Anything besides the pid in the file makes a live start look dead.
  it('holds only the pid, so a shell waiter sees a live start as alive', () => {
    const dir = handoff()

    markStarted(dir, process.pid)

    expect(readFileSync(path.join(dir, 'started'), 'utf8')).toBe(String(process.pid))
    expect(() => execFileSync('/bin/sh', ['-c', 'kill -0 "$(cat "$1")"', 'sh', path.join(dir, 'started')])).not.toThrow()
    expect(readStartedPid(dir)).toBe(process.pid)
  })

  it('records when it started as the marker time', () => {
    const dir = handoff()
    const at = Date.now() - 301_000

    markStarted(dir, process.pid, at)

    expect(Math.abs(readStartedAt(dir)! - at)).toBeLessThan(1_000)
  })

  it('has no start time when there is no marker', () => {
    expect(readStartedAt(handoff())).toBeNull()
  })
})
