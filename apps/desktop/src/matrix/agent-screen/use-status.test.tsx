import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mockAgentScreenTransport } from './mock-transport'
import { AgentScreenError, type AgentScreenStatus } from './transport'
import { AGENT_SCREEN_STATUS_POLL_MS, useAgentScreenStatus } from './use-status'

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

    expect(result.current).toEqual({ available: false, running: false })
    await act(async () => {})
    expect(result.current).toEqual({ available: true, running: false })
    await act(async () => vi.advanceTimersByTimeAsync(4_000))
    expect(status).toHaveBeenCalledTimes(1)

    rerender({ run: '$cloud-question' })
    await act(async () => {})
    expect(result.current.running).toBe(false)
    transport.setRunning(true)
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_STATUS_POLL_MS))
    expect(result.current).toEqual({ available: true, running: true })
    expect(status).toHaveBeenLastCalledWith({ roomId: '!private:example.test', agentPrincipal: 'agent' })
    await act(async () => vi.advanceTimersByTimeAsync(2 * AGENT_SCREEN_STATUS_POLL_MS))
    expect(status).toHaveBeenCalledTimes(3)
  })

  it('keeps the feature hidden when the opt-in route is unavailable', async () => {
    const transport = mockAgentScreenTransport()
    vi.spyOn(transport, 'status').mockRejectedValue(new AgentScreenError('unavailable'))
    const { result } = renderHook(() => useAgentScreenStatus(transport, 'owner-room', '!private:example.test', 'agent', undefined))
    await waitFor(() => expect(transport.status).toHaveBeenCalledOnce())
    expect(result.current).toEqual({ available: false, running: false })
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
    expect(result.current).toEqual({ available: true, running: false })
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
    expect(result.current).toEqual({ available: false, running: false })
  })

  it('latches availability for a proven room scope across transient errors and run changes, clearing only on forbidden or room change', async () => {
    const transport = mockAgentScreenTransport({ running: true })
    const status = vi.spyOn(transport, 'status')
    const { result, rerender } = renderHook(
      ({ scope, run }: { scope: string; run?: string }) =>
        useAgentScreenStatus(transport, scope, '!private:example.test', 'agent', run),
      { initialProps: { scope: 'room-a', run: '$turn-1' } as { scope: string; run?: string } }
    )

    await waitFor(() => expect(result.current).toEqual({ available: true, running: true }))

    // Hand Back posts a continuation message, changing `run`; a transient status error must NOT clear availability.
    status.mockRejectedValueOnce(new AgentScreenError('unavailable'))
    rerender({ scope: 'room-a', run: '$turn-2-after-handback' })
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2))
    expect(result.current).toEqual({ available: true, running: true })

    // Explicit forbidden clears availability for this scope.
    status.mockRejectedValueOnce(new AgentScreenError('forbidden'))
    rerender({ scope: 'room-a', run: '$turn-3' })
    await waitFor(() => expect(result.current).toEqual({ available: false, running: false }))

    // Switching to another room clears the previous scope cleanly and probes fresh.
    rerender({ scope: 'room-b', run: undefined })
    await waitFor(() => expect(result.current).toEqual({ available: true, running: true }))
  })
})
