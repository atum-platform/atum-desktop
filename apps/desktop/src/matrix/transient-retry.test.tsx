import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { matrixAgentDeskCopy } from '../../shared/matrix-agent-desk-copy'
import type { MatrixGuestContact, MatrixGuestIntroBridge } from '../../shared/matrix-guest-intro'
import type { MatrixPeerBotBridge, MatrixPeerBotRoom } from '../../shared/matrix-peer-bots'

import { MatrixAgentDeskFiles, type MatrixAgentDeskState, useMatrixAgentSchedule } from './agent-desk'
import {
  $matrixGuestIntro,
  resetMatrixGuestIntroStoreForTest,
  useMatrixGuestIntro
} from './guest-intro-store'
import {
  $matrixPeerBots,
  resetMatrixPeerBotsStoreForTest,
  useMatrixPeerBots
} from './peer-bots-store'
import { resetMatrixHandlesForTest } from './person-handles'
import { isTransientReadError, TRANSIENT_READ_RETRY_DELAYS_MS } from './transient-retry'

const en = matrixAgentDeskCopy.en
const OWNER = { userId: '@alice:atum.test', deviceId: 'DEV_A' }
const OTHER_OWNER = { userId: '@bob:atum.test', deviceId: 'DEV_B' }
const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'

const luna: MatrixAgentView = {
  principal: 'agent-luna',
  userId: '@luna:test',
  name: 'Luna',
  isDefault: false,
  ready: true,
  hermes: 'ready',
  atumModel: true,
  answering: 'cloud',
  runtime: 'hermes'
}

const room: MatrixRoom = {
  id: '!luna:test',
  name: 'Luna',
  membership: 'join',
  encrypted: true,
  assistant: true,
  agentPrincipal: 'agent-luna'
}

const emptyDesk = { devices: [], sent: [] } as unknown as MatrixAgentDeskState

const sampleContact: MatrixGuestContact = {
  id: '00000000-0000-4000-8000-cccccccc3333',
  owner: '00000000-0000-4000-8000-bbbbbbbb2222',
  agent: ASSISTANT_ID,
  mxid: '@bob:atum.test',
  room: '!guest1:atum.test',
  enabled: true,
  monthlyMicroUsd: 5_000_000,
  revision: 1,
  introEvent: '$evt1',
  introSentAt: '2026-12-05T05:00:00Z'
}

const samplePeerRoom: MatrixPeerBotRoom = {
  room: '!peer1:atum.test',
  role: 'initiator',
  state: 'active',
  myState: 'active',
  peerState: 'active',
  myDailyTurns: 20,
  maxDepth: 3,
  myScope: null,
  peerOwnerMxid: '@bob:atum.test',
  peerAgentMxid: '@agent-0123456789abcdef0123:atum.test',
  revision: 1,
  createdAt: '2026-12-05T05:00:00Z',
  activatedAt: '2026-12-05T05:01:00Z',
  revokedAt: null
}

const readySnapshot = (identity = OWNER): Pick<MatrixSnapshot, 'identity' | 'state' | 'domainEnabled'> => ({
  identity,
  state: 'ready',
  domainEnabled: true
})

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('isTransientReadError classification', () => {
  it('marks non-retryable codes false and transient errors true', () => {
    for (const code of [
      'disabled',
      'rate_limited',
      'unauthorized',
      'forbidden',
      'invalid',
      'authentication',
      'denied',
      'matrix_s1_authentication',
      'matrix_host_desk_invalid'
    ]) {
      expect(isTransientReadError(code)).toBe(false)
      expect(isTransientReadError(new Error(code))).toBe(false)
      expect(isTransientReadError(new Error(`Error invoking remote method 'matrix:command': Error: ${code}`))).toBe(false)
    }

    expect(isTransientReadError('unavailable')).toBe(true)
    expect(isTransientReadError(new Error('matrix_host_desk_refused'))).toBe(true)
    expect(isTransientReadError(new Error('matrix_not_ready'))).toBe(true)
    expect(isTransientReadError(new Error('network_timeout'))).toBe(true)
  })
})

describe('Agent Card & Desk transient auto-recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetMatrixHandlesForTest()
    resetMatrixGuestIntroStoreForTest()
    resetMatrixPeerBotsStoreForTest()
    window.atumMatrix = { command: vi.fn(async () => null) } as unknown as MatrixUiBridge
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    resetMatrixGuestIntroStoreForTest()
    resetMatrixPeerBotsStoreForTest()
    resetMatrixHandlesForTest()
  })

  it('useOwnFiles: auto-retries transiently with [2s, 5s, 12s] backoff, revalidates on focus/online, and stops on non-retryable errors', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockResolvedValueOnce({
        read: 'files',
        root: 'home',
        path: '',
        rows: [{ name: 'recovered.md', kind: 'file', size: 128, modifiedAt: 1 }],
        truncated: false
      })

    window.atumMatrix = {
      command: vi.fn(async () => null),
      agentDesk: { read, control: vi.fn() }
    } as unknown as MatrixUiBridge

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentDeskFiles active agent={luna} desk={emptyDesk} roomId={room.id} />
      </I18nProvider>
    )

    await flushMicrotasks()
    expect(read).toHaveBeenCalledTimes(1)
    expect(screen.getByText(en.filesUnavailable)).toBeTruthy()

    // 1st automatic retry at 2s still fails transiently.
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[0] - 1)
    expect(read).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(read).toHaveBeenCalledTimes(2)
    expect(screen.getByText(en.filesUnavailable)).toBeTruthy()

    // 2nd automatic retry at +5s succeeds and renders the recovered file.
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[1] - 1)
    expect(read).toHaveBeenCalledTimes(2)
    await advance(1)
    expect(read).toHaveBeenCalledTimes(3)
    expect(screen.getByText('recovered.md')).toBeTruthy()
    expect(screen.queryByText(en.filesUnavailable)).toBeNull()

    // Non-retryable error (unauthorized / matrix_s1_authentication) NEVER auto-retries on timers or focus/online.
    cleanup()
    const nonRetryRead = vi.fn().mockRejectedValue(new Error('matrix_s1_authentication'))
    window.atumMatrix = {
      command: vi.fn(async () => null),
      agentDesk: { read: nonRetryRead, control: vi.fn() }
    } as unknown as MatrixUiBridge

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentDeskFiles active agent={luna} desk={emptyDesk} roomId={room.id} />
      </I18nProvider>
    )

    await flushMicrotasks()
    expect(nonRetryRead).toHaveBeenCalledTimes(1)
    await advance(30_000)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('online'))
    })
    await flushMicrotasks()
    expect(nonRetryRead).toHaveBeenCalledTimes(1)

    // Manual Try again still fires immediately even after a non-retryable failure.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en.tryAgain }))
    })
    await flushMicrotasks()
    expect(nonRetryRead).toHaveBeenCalledTimes(2)
  })

  it('useOwnFiles: exhausts bounded 3 retries, then recovers on window online event and cleans up on unmount', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockResolvedValueOnce({
        read: 'files',
        root: 'home',
        path: '',
        rows: [{ name: 'after-online.md', kind: 'file', size: 64, modifiedAt: 1 }],
        truncated: false
      })

    window.atumMatrix = {
      command: vi.fn(async () => null),
      agentDesk: { read, control: vi.fn() }
    } as unknown as MatrixUiBridge

    const { unmount } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentDeskFiles active agent={luna} desk={emptyDesk} roomId={room.id} />
      </I18nProvider>
    )

    await flushMicrotasks()
    expect(read).toHaveBeenCalledTimes(1)

    // Exhaust [2s, 5s, 12s] = 3 automatic retries -> total 4 calls.
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[0])
    expect(read).toHaveBeenCalledTimes(2)
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[1])
    expect(read).toHaveBeenCalledTimes(3)
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[2])
    expect(read).toHaveBeenCalledTimes(4)

    // No further automatic timers fire once exhausted.
    await advance(60_000)
    expect(read).toHaveBeenCalledTimes(4)

    // Window 'online' revalidates and recovers.
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await flushMicrotasks()
    expect(read).toHaveBeenCalledTimes(5)
    expect(screen.getByText('after-online.md')).toBeTruthy()

    unmount()
  })

  it('useAgentSchedule: auto-retries transiently with bounded backoff, revalidates on online, and never auto-retries forbidden/rate_limited', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error('matrix_host_desk_refused'))
      .mockResolvedValueOnce({ read: 'schedule', observedAt: 1, jobs: [], truncated: false })

    window.atumMatrix = {
      command: vi.fn(async () => null),
      agentDesk: { read, control: vi.fn() }
    } as unknown as MatrixUiBridge

    const { result, unmount } = renderHook(() => useMatrixAgentSchedule(true, luna))
    await flushMicrotasks()
    expect(result.current.read).toBe('failed')
    expect(read).toHaveBeenCalledTimes(1)

    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[0])
    expect(read).toHaveBeenCalledTimes(2)
    expect(result.current.read).toBe('ready')
    unmount()

    // Non-retryable error: never auto-retries via backoff or focus/online.
    const blockedRead = vi.fn().mockRejectedValue(new Error('rate_limited'))
    window.atumMatrix = {
      command: vi.fn(async () => null),
      agentDesk: { read: blockedRead, control: vi.fn() }
    } as unknown as MatrixUiBridge

    const blocked = renderHook(() => useMatrixAgentSchedule(true, luna))
    await flushMicrotasks()
    expect(blocked.result.current.read).toBe('failed')
    expect(blockedRead).toHaveBeenCalledTimes(1)

    await advance(30_000)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('online'))
    })
    await flushMicrotasks()
    expect(blockedRead).toHaveBeenCalledTimes(1)
    blocked.unmount()
  })

  it('keeps a single retry budget across inline bridge renders and stops on rejected policy errors', async () => {
    const list = vi.fn<MatrixGuestIntroBridge['list']>().mockResolvedValue({ ok: false, code: 'unavailable' })
    const request = vi.fn<MatrixPeerBotBridge['request']>().mockResolvedValue({ ok: false, code: 'unavailable' })
    const mount = () => renderHook(() => ({
      guests: useMatrixGuestIntro(readySnapshot(), ASSISTANT_ID, { list, send: vi.fn(), set: vi.fn() }),
      peers: useMatrixPeerBots(readySnapshot(), ASSISTANT_ID, { request })
    }))

    const card = mount()
    await flushMicrotasks()
    for (const delay of TRANSIENT_READ_RETRY_DELAYS_MS) {await advance(delay)}
    await advance(60_000)
    expect(list).toHaveBeenCalledTimes(4)
    expect(request).toHaveBeenCalledTimes(4)
    card.unmount()

    list.mockRejectedValue(new Error("Error invoking remote method 'matrix:command': Error: forbidden"))
    request.mockRejectedValue(new Error('disabled'))
    const reopened = mount()
    await flushMicrotasks()
    expect(reopened.result.current.guests.list).toMatchObject({ status: 'error', code: 'denied' })
    expect(reopened.result.current.peers.list.status).toBe('disabled')
    reopened.unmount()
    const blocked = mount()
    await flushMicrotasks()
    await advance(60_000)
    expect(list).toHaveBeenCalledTimes(5)
    expect(request).toHaveBeenCalledTimes(5)
    blocked.unmount()
  })

  it('useMatrixGuestIntro: revalidates cached transient error on reopen, retries with [2s, 5s, 12s], recovers on focus/online, and cancels on generation switch', async () => {
    const list = vi
      .fn<MatrixGuestIntroBridge['list']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, contacts: [sampleContact] })

    const bridge: MatrixGuestIntroBridge = { list, send: vi.fn(), set: vi.fn() }

    // 1) Initial mount fails transiently, then user closes Agent Card before 2s backoff fires.
    const firstMount = renderHook(() => useMatrixGuestIntro(readySnapshot(), ASSISTANT_ID, bridge))
    await flushMicrotasks()
    expect(list).toHaveBeenCalledTimes(1)
    expect(firstMount.result.current.list).toEqual({ status: 'error', code: 'unavailable' })
    firstMount.unmount()

    // Unmount cancelled the pending 2s timer: advancing time triggers zero requests.
    await advance(10_000)
    expect(list).toHaveBeenCalledTimes(1)

    // 2) Reopening Agent Card with cached status === 'error' ('unavailable') immediately revalidates!
    const secondMount = renderHook(() => useMatrixGuestIntro(readySnapshot(), ASSISTANT_ID, bridge))
    await flushMicrotasks()
    expect(list).toHaveBeenCalledTimes(2)
    expect(secondMount.result.current.list).toEqual({ status: 'error', code: 'unavailable' })

    // 3) Backoff timer at 2s fires and recovers automatically!
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[0])
    expect(list).toHaveBeenCalledTimes(3)
    expect(secondMount.result.current.list).toEqual({ status: 'ready', contacts: [sampleContact] })
    secondMount.unmount()

    // 4) Non-retryable error ('rate_limited') NEVER auto-retries on timers, reopen, focus, or online.
    resetMatrixGuestIntroStoreForTest()
    const rateLimitedList = vi
      .fn<MatrixGuestIntroBridge['list']>()
      .mockResolvedValue({ ok: false, code: 'rate_limited', retryAfterSeconds: 60 })
    const rlBridge: MatrixGuestIntroBridge = { list: rateLimitedList, send: vi.fn(), set: vi.fn() }

    const rlFirst = renderHook(() => useMatrixGuestIntro(readySnapshot(), ASSISTANT_ID, rlBridge))
    await flushMicrotasks()
    expect(rateLimitedList).toHaveBeenCalledTimes(1)
    await advance(30_000)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('online'))
    })
    await flushMicrotasks()
    expect(rateLimitedList).toHaveBeenCalledTimes(1)
    rlFirst.unmount()

    // Reopen with cached rate_limited still does NOT auto-retry, while manual reload() works immediately.
    const rlSecond = renderHook(() => useMatrixGuestIntro(readySnapshot(), ASSISTANT_ID, rlBridge))
    await flushMicrotasks()
    expect(rateLimitedList).toHaveBeenCalledTimes(1)
    await act(async () => {
      await rlSecond.result.current.reload()
    })
    expect(rateLimitedList).toHaveBeenCalledTimes(2)
    rlSecond.unmount()

    // 5) Owner generation switch cancels pending backoff timer for prior account.
    resetMatrixGuestIntroStoreForTest()
    const switchList = vi.fn<MatrixGuestIntroBridge['list']>().mockResolvedValue({ ok: false, code: 'unavailable' })
    const switchBridge: MatrixGuestIntroBridge = { list: switchList, send: vi.fn(), set: vi.fn() }

    const switched = renderHook(
      ({ snap }) => useMatrixGuestIntro(snap, ASSISTANT_ID, switchBridge),
      { initialProps: { snap: readySnapshot(OWNER) } }
    )
    await flushMicrotasks()
    expect(switchList).toHaveBeenCalledTimes(1)

    // Switch to signed_out before 2s timer fires -> timer is cancelled and store wiped.
    switched.rerender({ snap: { identity: null, state: 'signed_out', domainEnabled: true } })
    await flushMicrotasks()
    await advance(25_000)
    expect(switchList).toHaveBeenCalledTimes(1)
    expect($matrixGuestIntro.get().owner).toBe('')
    switched.unmount()
  })

  it('useMatrixPeerBots: auto-retries transiently with [2s, 5s, 12s], recovers on focus/online, resets on manual reload, and respects non-retryable codes', async () => {
    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [samplePeerRoom] } })

    const bridge: MatrixPeerBotBridge = { request }

    const mounted = renderHook(() =>
      useMatrixPeerBots(readySnapshot(), ASSISTANT_ID, bridge, { revalidateOnMount: false })
    )
    await flushMicrotasks()
    expect(request).toHaveBeenCalledTimes(1)
    expect(mounted.result.current.list).toEqual({ status: 'error', code: 'unavailable' })

    // Bounded 3 automatic retries: 2s, 5s, 12s -> 4 total attempts.
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[0])
    expect(request).toHaveBeenCalledTimes(2)
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[1])
    expect(request).toHaveBeenCalledTimes(3)
    await advance(TRANSIENT_READ_RETRY_DELAYS_MS[2])
    expect(request).toHaveBeenCalledTimes(4)

    // Stops after 3 automatic retries.
    await advance(60_000)
    expect(request).toHaveBeenCalledTimes(4)

    // Window focus triggers revalidation and recovers!
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await flushMicrotasks()
    expect(request).toHaveBeenCalledTimes(5)
    expect(mounted.result.current.list.status).toBe('ready')
    expect(mounted.result.current.rooms).toEqual([samplePeerRoom])
    mounted.unmount()

    // Cached transient error revalidates on remount even with revalidateOnMount: false.
    resetMatrixPeerBotsStoreForTest()
    const reopenRequest = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [samplePeerRoom] } })
    const reopenBridge: MatrixPeerBotBridge = { request: reopenRequest }

    const first = renderHook(() =>
      useMatrixPeerBots(readySnapshot(), ASSISTANT_ID, reopenBridge, { revalidateOnMount: false })
    )
    await flushMicrotasks()
    expect(reopenRequest).toHaveBeenCalledTimes(1)
    first.unmount()

    const second = renderHook(() =>
      useMatrixPeerBots(readySnapshot(), ASSISTANT_ID, reopenBridge, { revalidateOnMount: false })
    )
    await flushMicrotasks()
    expect(reopenRequest).toHaveBeenCalledTimes(2)
    expect(second.result.current.list.status).toBe('ready')
    second.unmount()

    // Manual reload resets backoff and works immediately; owner switch cancels timers.
    resetMatrixPeerBotsStoreForTest()
    const manualRequest = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValue({ ok: false, code: 'unavailable' })
    const manualBridge: MatrixPeerBotBridge = { request: manualRequest }

    const manual = renderHook(
      ({ snap }) => useMatrixPeerBots(snap, ASSISTANT_ID, manualBridge),
      { initialProps: { snap: readySnapshot(OWNER) } }
    )
    await flushMicrotasks()
    expect(manualRequest).toHaveBeenCalledTimes(1)
    await advance(1_500)
    await act(async () => {
      await manual.result.current.reload()
    })
    expect(manualRequest).toHaveBeenCalledTimes(2)

    // Because manual reload reset backoff, next auto retry happens at 2s (not 500ms).
    await advance(1_999)
    expect(manualRequest).toHaveBeenCalledTimes(2)
    await advance(1)
    expect(manualRequest).toHaveBeenCalledTimes(3)

    // Switching owner clears pending timer and loads fresh for new owner.
    manual.rerender({ snap: readySnapshot(OTHER_OWNER) })
    await flushMicrotasks()
    expect($matrixPeerBots.get().owner).toBe(OTHER_OWNER.userId)
    manual.unmount()

    // Non-retryable 'disabled' / 'denied' / 'invalid' NEVER auto-retry.
    for (const code of ['disabled', 'denied', 'invalid', 'rate_limited'] as const) {
      resetMatrixPeerBotsStoreForTest()
      const blocked = vi.fn<MatrixPeerBotBridge['request']>().mockResolvedValue({ ok: false, code })
      const view = renderHook(() => useMatrixPeerBots(readySnapshot(), ASSISTANT_ID, { request: blocked }))
      await flushMicrotasks()
      expect(blocked).toHaveBeenCalledTimes(1)
      await advance(30_000)
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new Event('online'))
      })
      await flushMicrotasks()
      expect(blocked).toHaveBeenCalledTimes(1)
      view.unmount()
    }
  })
})
