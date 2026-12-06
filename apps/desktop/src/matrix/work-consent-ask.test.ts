import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $workAccountConsent, resetAccountConnections } from '@/app/connections/store'

import type { WorkAccountConsentRecord } from '../../shared/matrix-work'
import type { WorkConsentRequiredAsk } from '../../shared/matrix-work-consent-ask'

import {
  latestWorkConsentRequiredMessage,
  useWorkConsentAsk,
  WORK_CONSENT_CONFIRMED_DISMISS_MS,
  type WorkConsentAskMessage
} from './work-consent-ask'

const ASSISTANT = '@assistant:atum.chat'
const ROOM = { id: '!dm-1:atum.chat', assistant: true }
const OTHER_ROOM = { id: '!dm-2:atum.chat', assistant: true }

const ON_RECORD: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: true,
  revision: 2,
  grantedAt: 1_700_000_000_000,
  pausedPlans: []
}

function notice(
  id: string,
  ask: WorkConsentRequiredAsk,
  overrides: Partial<WorkConsentAskMessage> = {}
): WorkConsentAskMessage {
  return {
    id,
    sender: ASSISTANT,
    own: false,
    workConsentRequired: ask,
    ...overrides
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  resetAccountConnections()
})

afterEach(() => {
  resetAccountConnections()
  vi.useRealTimers()
})

describe('latestWorkConsentRequiredMessage security fences', () => {
  const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'all', trigger: 'chat' }

  it('rejects spoofed senders, own messages, redacted notices, and non-private rooms', () => {
    expect(
      latestWorkConsentRequiredMessage(ROOM, ASSISTANT, [
        notice('$1', ask, { sender: '@human:atum.chat' }),
        notice('$2', ask, { own: true }),
        notice('$3', ask, { redacted: true })
      ])
    ).toBeNull()

    expect(latestWorkConsentRequiredMessage({ id: '!grp:atum.chat' }, ASSISTANT, [notice('$1', ask)])).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        { id: '!ch:atum.chat', assistant: true, companyChannel: { companyId: 'c1' } },
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        { id: '!cos:atum.chat', assistant: true, companyPrivateCos: { v: 1 } },
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        { id: '!bot:atum.chat', assistant: true, appBot: { appId: 'a1' } },
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(latestWorkConsentRequiredMessage(ROOM, undefined, [notice('$1', ask)])).toBeNull()
  })

  it('picks the latest valid assistant notice in an owner-private DM', () => {
    const routineAsk: WorkConsentRequiredAsk = { plan: 'claude', scope: 'scheduled', trigger: 'routine' }
    expect(
      latestWorkConsentRequiredMessage(ROOM, ASSISTANT, [
        notice('$1', ask),
        notice('$2', routineAsk),
        notice('$3', ask, { sender: '@other:atum.chat' })
      ])
    ).toEqual({ eventId: '$2', ask: routineAsk })
  })
})

describe('useWorkConsentAsk', () => {
  it('handles 1-click allow -> submitting -> confirmed -> auto-dismiss and syncs account consent store', async () => {
    let resolveWrite!: (record: WorkAccountConsentRecord) => void

    const setAccountConsent = vi.fn(
      () =>
        new Promise<WorkAccountConsentRecord>(resolve => {
          resolveWrite = resolve
        })
    )

    const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'all', trigger: 'routine' }
    const messages = [notice('$evt-1', ask)]

    const { result } = renderHook(() =>
      useWorkConsentAsk({ room: ROOM, assistantUserId: ASSISTANT, messages, bridge: { setAccountConsent } })
    )

    expect(result.current).toMatchObject({
      asking: true,
      phase: 'asking',
      ask,
      relayPlan: 'codex',
      eventId: '$evt-1',
      error: null
    })

    let pendingAllow!: Promise<boolean>
    act(() => {
      pendingAllow = result.current.allow()
    })
    expect(result.current.phase).toBe('submitting')
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })

    // Dismiss is ignored while submitting so an error cannot be hidden mid-write.
    act(() => result.current.dismiss())
    expect(result.current.phase).toBe('submitting')

    await act(async () => {
      resolveWrite(ON_RECORD)
      expect(await pendingAllow).toBe(true)
    })

    expect(result.current.phase).toBe('confirmed')
    expect(result.current.asking).toBe(true)
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: ON_RECORD, error: null })

    act(() => {
      vi.advanceTimersByTime(WORK_CONSENT_CONFIRMED_DISMISS_MS)
    })

    expect(result.current.asking).toBe(false)
    expect(result.current.phase).toBe('idle')
  })

  it('passes mapped resumePlan when scope is plan_paused', async () => {
    const setAccountConsent = vi.fn(async () => ON_RECORD)
    const ask: WorkConsentRequiredAsk = { plan: 'opencode_go', scope: 'plan_paused', trigger: 'chat' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-paused', ask)],
        bridge: { setAccountConsent }
      })
    )

    expect(result.current.relayPlan).toBe('opencode-go')

    await act(async () => {
      expect(await result.current.allow()).toBe(true)
    })

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({
      alsoWhenScheduled: true,
      resumePlan: 'opencode-go'
    })
  })

  it('surfaces errors cleanly without dismissing and allows retry', async () => {
    const setAccountConsent = vi
      .fn<() => Promise<WorkAccountConsentRecord>>()
      .mockRejectedValueOnce(new Error('device_services_503'))
      .mockResolvedValueOnce(ON_RECORD)

    const ask: WorkConsentRequiredAsk = { plan: 'claude', scope: 'scheduled', trigger: 'routine' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-err', ask)],
        bridge: { setAccountConsent }
      })
    )

    await act(async () => {
      expect(await result.current.allow()).toBe(false)
    })

    expect(result.current).toMatchObject({
      asking: true,
      phase: 'error',
      error: 'device_services_503'
    })

    await act(async () => {
      expect(await result.current.allow()).toBe(true)
    })

    expect(result.current.phase).toBe('confirmed')
    expect(result.current.error).toBeNull()
  })

  it('rejects a response that leaves the paused plan paused', async () => {
    const setAccountConsent = vi.fn(async () => ({ ...ON_RECORD, pausedPlans: ['codex' as const] }))
    const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'plan_paused', trigger: 'chat' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-still-paused', ask)],
        bridge: { setAccountConsent }
      })
    )

    await act(async () => {
      expect(await result.current.allow()).toBe(false)
    })

    expect(result.current.phase).toBe('error')
    expect(result.current.error).toBe('work_consent_not_confirmed')
  })

  it('dismisses the current event and reopens on a newer event ID', () => {
    const ask: WorkConsentRequiredAsk = { plan: 'antigravity', scope: 'all', trigger: 'chat' }
    const first = [notice('$evt-1', ask)]

    const { result, rerender } = renderHook(
      ({ messages, room }: { messages: WorkConsentAskMessage[]; room: typeof ROOM }) =>
        useWorkConsentAsk({ room, assistantUserId: ASSISTANT, messages, bridge: { setAccountConsent: vi.fn() } }),
      { initialProps: { messages: first, room: ROOM } }
    )

    expect(result.current.asking).toBe(true)

    act(() => result.current.dismiss())
    expect(result.current.asking).toBe(false)

    // Re-rendering with the same event stays dismissed.
    rerender({ messages: [...first], room: ROOM })
    expect(result.current.asking).toBe(false)

    // A newer event opens the card again.
    rerender({ messages: [...first, notice('$evt-2', ask)], room: ROOM })
    expect(result.current.asking).toBe(true)
    expect(result.current.eventId).toBe('$evt-2')

    // Switching rooms drops the active ask immediately.
    rerender({ messages: [], room: OTHER_ROOM })
    expect(result.current.asking).toBe(false)
    expect(result.current.phase).toBe('idle')
  })
})
