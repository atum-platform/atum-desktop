import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage } from '../../../shared/matrix'

import { mockAgentScreenTransport } from './mock-transport'
import { AgentScreenError, type AgentScreenStatus } from './transport'
import { AGENT_SCREEN_STATUS_POLL_MS, agentScreenAskEvent, useAgentScreenStatus } from './use-status'

const notRunning: AgentScreenStatus = { running: false, holder: 'agent', controlRevision: 0, viewerHasControl: false }

afterEach(() => vi.useRealTimers())

describe('cloud screen signal', () => {
  it('polls the authenticated status while busy and opens on running without any tool names', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport({ running: false })
    const status = vi.spyOn(transport, 'status')
    const { result, rerender } = renderHook(
      ({ run }: { run?: string }) => useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', run),
      { initialProps: { run: undefined } as { run?: string } }
    )

    expect(result.current).toEqual({ available: false, running: false, humanHolder: false })
    await act(async () => {})
    expect(result.current).toEqual({ available: true, running: false, humanHolder: false })
    await act(async () => vi.advanceTimersByTimeAsync(4_000))
    expect(status).toHaveBeenCalledTimes(1)

    rerender({ run: '$cloud-question' })
    await act(async () => {})
    expect(result.current.running).toBe(false)
    transport.setRunning(true)
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_STATUS_POLL_MS))
    expect(result.current).toEqual({ available: true, running: true, humanHolder: false })
    expect(status).toHaveBeenLastCalledWith({ roomId: '!private:example.test', agentPrincipal: 'agent' })
    await act(async () => vi.advanceTimersByTimeAsync(2 * AGENT_SCREEN_STATUS_POLL_MS))
    expect(status).toHaveBeenCalledTimes(3)
  })

  it('rechecks a human lease across transient errors until release, then stops polling the warm idle room', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport()

    const status = vi.spyOn(transport, 'status')
      .mockResolvedValueOnce({ ...notRunning, running: true, holder: 'human', controlRevision: 1 })
      .mockRejectedValueOnce(new AgentScreenError('unavailable'))
      .mockResolvedValueOnce({ ...notRunning, running: true, controlRevision: 2 })

    const { result, rerender } = renderHook(({ active }) =>
      useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', undefined, active),
    { initialProps: { active: false } })

    await act(async () => {})
    rerender({ active: true })
    rerender({ active: false })
    await act(async () => {})
    expect(status).toHaveBeenCalledTimes(2)
    expect(result.current.humanHolder).toBe(true)
    await act(async () => vi.advanceTimersByTimeAsync(4 * AGENT_SCREEN_STATUS_POLL_MS))
    expect(result.current).toEqual({ available: true, running: true, humanHolder: false })
    expect(status).toHaveBeenCalledTimes(3)
  })

  it('clears a warm human lease on refusal and stops probing', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport()

    const status = vi.spyOn(transport, 'status')
      .mockResolvedValueOnce({ ...notRunning, running: true, holder: 'human', controlRevision: 1 })
      .mockRejectedValueOnce(new AgentScreenError('forbidden'))

    const { result } = renderHook(() => useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', undefined))
    await act(async () => vi.advanceTimersByTimeAsync(3 * AGENT_SCREEN_STATUS_POLL_MS))
    expect(result.current).toEqual({ available: false, running: false, humanHolder: false })
    expect(status).toHaveBeenCalledTimes(2)
  })

  it('keeps the feature hidden when the opt-in route is unavailable', async () => {
    const transport = mockAgentScreenTransport()
    vi.spyOn(transport, 'status').mockRejectedValue(new AgentScreenError('unavailable'))
    const { result } = renderHook(() => useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', undefined))
    await waitFor(() => expect(transport.status).toHaveBeenCalledOnce())
    expect(result.current).toEqual({ available: false, running: false, humanHolder: false })
  })

  it('stops after a forbidden response for the current room, including on the next turn', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport()
    const status = vi.spyOn(transport, 'status').mockRejectedValueOnce(new AgentScreenError('forbidden'))
    const { result, rerender } = renderHook(({ scope, run }) =>
      useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', run),
    { initialProps: { scope: 'first-room', run: 'first-turn' } })

    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    rerender({ scope: 'first-room', run: 'next-turn' })
    expect(status).toHaveBeenCalledTimes(1)
    expect(result.current.available).toBe(false)
    rerender({ scope: 'second-room', run: 'next-turn' })
    await act(async () => {})
    expect(status).toHaveBeenCalledTimes(2)
    expect(result.current.available).toBe(true)
  })

  it('backs off on unavailable and resets the delay after a successful probe', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport({ running: false })
    const status = vi.spyOn(transport, 'status')
      .mockRejectedValueOnce(new AgentScreenError('unavailable'))
      .mockRejectedValueOnce(new AgentScreenError('unavailable'))
    const { result } = renderHook(() =>
      useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', 'busy'))

    await act(async () => vi.advanceTimersByTimeAsync(2 * AGENT_SCREEN_STATUS_POLL_MS - 1))
    expect(status).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(status).toHaveBeenCalledTimes(2)
    await act(async () => vi.advanceTimersByTimeAsync(4 * AGENT_SCREEN_STATUS_POLL_MS - 1))
    expect(status).toHaveBeenCalledTimes(2)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(result.current.available).toBe(true)
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_STATUS_POLL_MS))
    expect(status).toHaveBeenCalledTimes(4)
  })

  it('discards a late response after changing owner or room', async () => {
    const transport = mockAgentScreenTransport({ running: false })
    let resolveFirst!: (status: AgentScreenStatus) => void
    vi.spyOn(transport, 'status').mockImplementationOnce(() => new Promise(resolve => {resolveFirst = resolve}))
    const { result, rerender } = renderHook(({ scope }) =>
      useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', 'busy'),
    { initialProps: { scope: 'owner-one' } })

    rerender({ scope: 'owner-two' })
    await act(async () => resolveFirst({ ...notRunning, running: true }))
    expect(result.current).toEqual({ available: true, running: false, humanHolder: false })
  })

  it('requires fresh proof when returning through a room without a screen', async () => {
    const transport = mockAgentScreenTransport()
    const { result, rerender } = renderHook(({ scope }: { scope?: string }) =>
      useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', undefined),
    { initialProps: { scope: 'first' } as { scope?: string } })
    await waitFor(() => expect(result.current.available).toBe(true))
    rerender({})
    vi.spyOn(transport, 'status').mockRejectedValueOnce(new AgentScreenError('unavailable'))
    rerender({ scope: 'first' })
    await act(async () => {})
    expect(result.current).toEqual({ available: false, running: false, humanHolder: false })
  })

  it('latches availability for a proven room scope across transient errors and run changes, clearing only on forbidden or room change', async () => {
    const transport = mockAgentScreenTransport({ running: true })
    const status = vi.spyOn(transport, 'status')
    const { result, rerender } = renderHook(
      ({ scope, run }: { scope: string; run?: string }) =>
        useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', run),
      { initialProps: { scope: 'room-a', run: '$turn-1' } as { scope: string; run?: string } }
    )

    await waitFor(() => expect(result.current).toEqual({ available: true, running: true, humanHolder: false }))

    // Hand Back posts a continuation message, changing `run`; a transient status error must NOT clear availability.
    status.mockRejectedValueOnce(new AgentScreenError('unavailable'))
    rerender({ scope: 'room-a', run: '$turn-2-after-handback' })
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2))
    expect(result.current).toEqual({ available: true, running: true, humanHolder: false })

    // Explicit forbidden clears availability for this scope.
    status.mockRejectedValueOnce(new AgentScreenError('forbidden'))
    rerender({ scope: 'room-a', run: '$turn-3' })
    await waitFor(() => expect(result.current).toEqual({ available: false, running: false, humanHolder: false }))

    // Switching to another room clears the previous scope cleanly and probes fresh.
    rerender({ scope: 'room-b', run: undefined })
    await waitFor(() => expect(result.current).toEqual({ available: true, running: true, humanHolder: false }))
  })

  it('exposes humanHolder from display.status holder, and clears it when the room changes', async () => {
    const transport = mockAgentScreenTransport({ running: true })

    const status = vi.spyOn(transport, 'status')
      .mockResolvedValueOnce({ running: true, holder: 'human', controlRevision: 1, viewerHasControl: false })

    const { result, rerender } = renderHook(({ scope }: { scope: string }) =>
      useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', undefined),
    { initialProps: { scope: 'room-a' } })

    await waitFor(() => expect(result.current).toEqual({ available: true, running: true, humanHolder: true }))
    rerender({ scope: 'room-b' })
    await waitFor(() => expect(result.current).toEqual({ available: true, running: true, humanHolder: false }))
    expect(status).toHaveBeenCalledTimes(2)
  })
})

// REQ-DESKTOP-SCREEN-WAITING-FALSE-POSITIVE-01: only an explicit `waiting` working line is an ask.
describe('agentScreenAskEvent', () => {
  const AGENT = '@luna:test'
  let at = 0

  const msg = (overrides: Partial<MatrixMessage> & Pick<MatrixMessage, 'id'>): MatrixMessage => ({
    sender: AGENT,
    body: '',
    timestamp: ++at,
    own: false,
    encrypted: true,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...overrides
  })

  const owner = (id: string) => msg({ id, sender: '@owner:test', own: true, body: 'Hi' })
  const reply = (id: string) => msg({ id, body: 'Done. Here is the summary.' })
  const health = (id: string) => msg({ id, notice: true, body: 'Something is keeping me from working normally. Atum is on it.' })

  const line = (id: string, phase: 'working' | 'waiting' | 'settled') => msg({
    id,
    notice: true,
    body: phase === 'waiting' ? 'Waiting for you to sign in…' : 'Working…',
    progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase, kind: phase === 'waiting' ? 'device' : 'todo', revision: 1 }
  })

  it('never treats a completed reply or a health notice as an ask', () => {
    expect(agentScreenAskEvent([owner('$q'), reply('$a')], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([owner('$q'), reply('$a'), health('$h1'), health('$h2')], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([health('$h')], AGENT)).toBeUndefined()
  })

  it('returns the explicit waiting line of the current exchange', () => {
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting')], AGENT)).toBe('$wait')
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting'), health('$h')], AGENT)).toBe('$wait')
    expect(agentScreenAskEvent([line('$wait', 'waiting'), reply('$a'), health('$h')], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([line('$wait', 'waiting'), { ...reply('$outcome'), notice: true }], AGENT)).toBeUndefined()
    // Another sender's waiting line is not this agent's ask; a synthetic (non-event) id is never sent.
    expect(agentScreenAskEvent([owner('$q'), { ...line('$wait', 'waiting'), sender: '@other:test' }], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([owner('$q'), line('local-1', 'waiting')], AGENT)).toBeUndefined()
  })

  it('drops the ask once the owner speaks, the turn moves on, or the agent answers', () => {
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting'), owner('$next')], AGENT)).toBeUndefined()
    // A pending or failed own message is not yet a newer exchange.
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting'), { ...owner('~p'), pending: true }], AGENT)).toBe('$wait')
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting'), line('$work', 'working')], AGENT)).toBeUndefined()
    // The publisher edits its one working line in place to `settled` when the turn ends.
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'settled')], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([owner('$q'), line('$wait', 'waiting'), reply('$a')], AGENT)).toBeUndefined()
    expect(agentScreenAskEvent([owner('$q'), { ...line('$wait', 'waiting'), redacted: true }], AGENT)).toBeUndefined()
  })
})
