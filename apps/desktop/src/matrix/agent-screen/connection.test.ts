import { describe, expect, it } from 'vitest'

import {
  AGENT_SCREEN_INITIAL,
  agentScreenInputEnabled,
  agentScreenPhase,
  agentScreenReduce
} from './connection'

const agent = { running: true, holder: 'agent' as const, controlRevision: 0, viewerHasControl: false }
const control = { running: true, holder: 'human' as const, controlRevision: 1, viewerHasControl: true }

function minted(mode: 'watch' | 'control', status = mode === 'watch' ? agent : control) {
  const attaching = agentScreenReduce(AGENT_SCREEN_INITIAL, { type: 'attach', manual: false })

  return agentScreenReduce(attaching, { type: 'minted', sessionId: 'session', mode, status, at: 10 })
}

describe('screen connection', () => {
  it('gates input on both the controller lease and the live control stream', () => {
    const opening = minted('control')
    expect(agentScreenInputEnabled(opening)).toBe(false)

    const live = agentScreenReduce(opening, { type: 'connected' })
    expect(agentScreenInputEnabled(live)).toBe(true)
    expect(agentScreenInputEnabled(agentScreenReduce(live, { type: 'hand_back' }))).toBe(false)
    expect(agentScreenInputEnabled(agentScreenReduce(minted('watch', control), { type: 'connected' }))).toBe(false)
  })

  it('keeps the session and confirmed lease on a dropped link while disabling input', () => {
    const live = agentScreenReduce(minted('control'), { type: 'connected' })
    const lost = agentScreenReduce(live, { type: 'disconnected', code: 1006, clean: false, at: 100 })
    expect(lost).toMatchObject({ sessionId: 'session', conn: 'error', status: control })
    expect(agentScreenInputEnabled(lost)).toBe(false)
  })

  it('returns to watch after eviction and stops a rapid reconnect loop', () => {
    let state = minted('control')
    for (let i = 0; i < 4; i++) {
      state = agentScreenReduce(state, { type: 'disconnected', code: 4000, clean: false, at: 100 + i })
      expect(agentScreenPhase(state)).toBe('other')
      expect(agentScreenInputEnabled(state)).toBe(false)
    }

    expect(state).toMatchObject({ sessionId: 'session', conn: 'error', problem: 'control_moved' })
  })

  it('accepts a fresh revision after the controller retires the old session', () => {
    const live = agentScreenReduce(minted('control'), { type: 'connected' })
    const reset = agentScreenReduce(live, { type: 'session_expired', status: agent })
    expect(reset).toMatchObject({ conn: 'idle', sessionId: undefined, status: agent })
    expect(agentScreenInputEnabled(reset)).toBe(false)
  })

  it('ignores status from an older control revision', () => {
    const live = agentScreenReduce(minted('control'), { type: 'connected' })
    expect(agentScreenReduce(live, { type: 'status', status: agent })).toBe(live)
  })

  it('keeps the live stream open in watch mode on 0ms in-place handback', () => {
    const live = agentScreenReduce(minted('control'), { type: 'connected' })
    const releasing = agentScreenReduce(live, { type: 'hand_back' })
    expect(agentScreenPhase(releasing)).toBe('handing_back')
    expect(agentScreenInputEnabled(releasing)).toBe(false)

    const nextAgent = { running: true, holder: 'agent' as const, controlRevision: 2, viewerHasControl: false }
    const handed = agentScreenReduce(releasing, { type: 'handed_back', status: nextAgent, keepLive: true })
    expect(handed).toMatchObject({ conn: 'live', mode: 'watch', handingBack: false, status: nextAgent, problem: null })
    expect(agentScreenPhase(handed)).toBe('watch')
    expect(agentScreenInputEnabled(handed)).toBe(false)
  })

  it('falls back to idle when handback completes without a live stream or when disconnected mid-handback', () => {
    const live = agentScreenReduce(minted('control'), { type: 'connected' })
    const releasing = agentScreenReduce(live, { type: 'hand_back' })
    const dropped = agentScreenReduce(releasing, { type: 'disconnected', code: 1006, clean: false, at: 200 })
    expect(dropped).toMatchObject({ conn: 'idle', mode: 'watch', handingBack: true, problem: null })

    const nextAgent = { running: true, holder: 'agent' as const, controlRevision: 2, viewerHasControl: false }
    const handed = agentScreenReduce(dropped, { type: 'handed_back', status: nextAgent, keepLive: true })
    expect(handed).toMatchObject({ conn: 'idle', mode: 'watch', handingBack: false, status: nextAgent })
  })

  it('clears the session and retries cleanly on 4401 auth-expired disconnect up to the retry limit', () => {
    let state = agentScreenReduce(minted('watch'), { type: 'connected' })
    state = agentScreenReduce(state, { type: 'disconnected', code: 4401, clean: false, at: 100 })
    expect(state).toMatchObject({ conn: 'idle', sessionId: undefined, mode: 'watch', authRetries: 1, problem: null })

    state = agentScreenReduce(state, { type: 'disconnected', code: 4401, clean: false, at: 200 })
    expect(state).toMatchObject({ conn: 'idle', sessionId: undefined, mode: 'watch', authRetries: 2, problem: null })

    state = agentScreenReduce(state, { type: 'disconnected', code: 4401, clean: false, at: 300 })
    expect(state).toMatchObject({ conn: 'error', sessionId: undefined, authRetries: 3, problem: 'stream_lost' })
  })

  it('bounds rapid 4401 reconnects even when every RFB handshake briefly succeeds', () => {
    let state = AGENT_SCREEN_INITIAL
    for (let i = 0; i < 3; i++) {
      state = agentScreenReduce(state, { type: 'attach', manual: false })
      state = agentScreenReduce(state, { type: 'minted', mode: 'watch', sessionId: String(i), status: agent, at: i * 1000 })
      state = agentScreenReduce(state, { type: 'connected' })
      state = agentScreenReduce(state, { type: 'disconnected', code: 4401, clean: false, at: i * 1000 + 100 })
    }
    expect(state).toMatchObject({ conn: 'error', authRetries: 3, problem: 'stream_lost' })
    expect(agentScreenReduce(state, { type: 'attach', manual: true }).authRetries).toBe(0)
  })

  it('clears viewerHasControl while preserving holder=human on 4401 so force-release remains reachable', () => {
    let state = agentScreenReduce(minted('control'), { type: 'connected' })
    for (let i = 0; i < 3; i++) {
      state = agentScreenReduce(state, { type: 'disconnected', code: 4401, clean: false, at: 100 + i * 10 })
    }
    expect(state).toMatchObject({
      conn: 'error',
      sessionId: undefined,
      status: { running: true, holder: 'human', viewerHasControl: false },
      problem: 'stream_lost'
    })
    expect(agentScreenPhase(state)).toBe('other')
  })
})
