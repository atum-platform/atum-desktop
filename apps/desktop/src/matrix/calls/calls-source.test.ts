// @vitest-environment node
/**
 * F11-6 and addendum §5 (c): source invariants over the shipped Desktop code (tests and test
 * support excluded: they spy on the same members to prove the seam).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const desktop = join(__dirname, '../../..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)

    if (name === 'node_modules' || name.startsWith('.')) {
      return []
    }

    if (statSync(path).isDirectory()) {
      return sources(path)
    }

    return /\.(ts|tsx|mjs|js)$/.test(name) && !/\.test(-support)?\.|\.test\./.test(name) ? [path] : []
  })
}

const shipped = ['src', 'shared', 'electron'].flatMap(dir => sources(join(desktop, dir)))

const containing = (pattern: RegExp) =>
  shipped.filter(path => pattern.test(readFileSync(path, 'utf8'))).map(path => relative(desktop, path))

describe('call source invariants', () => {
  it('F11-6: only call-peer-tracking.ts names olmMachine or outgoingRequestsManager', () => {
    expect(shipped.length).toBeGreaterThan(100)
    expect(containing(/olmMachine|outgoingRequestsManager/)).toEqual(['src/matrix/calls/call-peer-tracking.ts'])
  })

  it('§5 (c): joinRTCSession, leaveRoomSession and session.stop appear only in startCallSession; joinRoomSession nowhere', () => {
    expect(containing(/joinRoomSession/)).toEqual([])
    expect(containing(/joinRTCSession|leaveRoomSession|session\.stop\(/)).toEqual(['src/matrix/calls/call-session.ts'])
    const file = readFileSync(join(desktop, 'src/matrix/calls/call-session.ts'), 'utf8')
    const start = file.indexOf('export async function startCallSession')
    const end = file.indexOf('\n}\n', start)

    for (const call of ['joinRTCSession(', 'leaveRoomSession(', 'session.stop(']) {
      const at = [
        ...file.matchAll(
          new RegExp(
            call.replace(/[.(]/g, m => `\\${m}`),
            'g'
          )
        )
      ].map(m => m.index)

      expect(at.length).toBeGreaterThan(0)
      expect(at.every(index => index > start && index < end)).toBe(true)
    }
  })

  it('never writes m.room.power_levels for calls, and conversations.ts gains no events override', () => {
    const calls = shipped.filter(path => path.includes('/matrix/calls/') || path.endsWith('shared/matrix-call.ts'))
    expect(
      calls.some(
        path =>
          /RoomPowerLevels|m\.room\.power_levels/.test(readFileSync(path, 'utf8')) &&
          /sendStateEvent/.test(readFileSync(path, 'utf8'))
      )
    ).toBe(false)
    const conversations = readFileSync(join(desktop, 'src/matrix/conversations.ts'), 'utf8')
    expect(conversations).not.toMatch(/power_level_content_override:\s*\{[^}]*events/)
  })

  it('never asks the crypto layer for an HTTP device download', () => {
    expect(containing(/getUserDeviceInfo\([^)]*true\)/).filter(path => path.includes('/calls/'))).toEqual([])
  })
})
