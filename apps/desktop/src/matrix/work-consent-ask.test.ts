import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $workAccountConsent,
  resetAccountConnections,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord
} from '@/app/connections/store'

import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import type { WorkAccountConsentRecord } from '../../shared/matrix-work'
import type { WorkConsentAskRoomContext, WorkConsentRequiredAsk } from '../../shared/matrix-work-consent-ask'

import {
  latestWorkConsentRequiredMessage,
  useWorkConsentAsk,
  WORK_CONSENT_CONFIRMED_DISMISS_MS,
  type WorkConsentAskMessage
} from './work-consent-ask'

const OWNER = '@owner:atum.chat'
const ASSISTANT = '@assistant:atum.chat'

function makeRoom(id: string, overrides: Partial<WorkConsentAskRoomContext> = {}): WorkConsentAskRoomContext {
  return {
    id,
    assistant: true,
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    encrypted: true,
    membership: 'join',
    participants: [
      { userId: OWNER, membership: 'join' },
      { userId: ASSISTANT, membership: 'join' }
    ],
    ...overrides
  }
}

const ROOM = makeRoom('!dm-1:atum.chat')
const OTHER_ROOM = makeRoom('!dm-2:atum.chat')

const ON_RECORD: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: true,
  revision: 2,
  grantedAt: 1_700_000_000_000,
  pausedPlans: []
}

const CHATS_ONLY_PAUSED: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: false,
  revision: 2,
  grantedAt: 1_700_000_000_000,
  pausedPlans: ['claude']
}

const CHATS_ONLY_RESUMED: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: false,
  revision: 3,
  grantedAt: 1_700_000_000_000,
  pausedPlans: []
}

const REVOKED_LATER: WorkAccountConsentRecord = {
  state: 'off',
  alsoWhenScheduled: false,
  revision: 4,
  grantedAt: 1_700_000_000_000,
  revokedAt: 1_700_000_200_000,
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

  it('rejects spoofed senders, own messages, redacted notices, 3-member rooms, and non-private rooms', () => {
    expect(
      latestWorkConsentRequiredMessage(ROOM, OWNER, ASSISTANT, [
        notice('$1', ask, { sender: '@human:atum.chat' }),
        notice('$2', ask, { own: true }),
        notice('$3', ask, { redacted: true })
      ])
    ).toBeNull()

    // Regression (P1-5): 3-participant room with assistant: true MUST be rejected.
    expect(
      latestWorkConsentRequiredMessage(
        makeRoom('!three:atum.chat', {
          participants: [
            { userId: OWNER, membership: 'join' },
            { userId: ASSISTANT, membership: 'join' },
            { userId: '@stranger:atum.chat', membership: 'join' }
          ]
        }),
        OWNER,
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()

    expect(latestWorkConsentRequiredMessage({ id: '!grp:atum.chat' }, OWNER, ASSISTANT, [notice('$1', ask)])).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        makeRoom('!ch:atum.chat', { companyChannel: { companyId: 'c1', channelId: 'ch1' } }),
        OWNER,
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        makeRoom('!cos:atum.chat', { companyPrivateCosClaim: true }),
        OWNER,
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(
      latestWorkConsentRequiredMessage(
        makeRoom('!bot:atum.chat', { appBot: { appId: 'a1', botUserId: '@bot:atum.chat' } }),
        OWNER,
        ASSISTANT,
        [notice('$1', ask)]
      )
    ).toBeNull()
    expect(latestWorkConsentRequiredMessage(ROOM, undefined, ASSISTANT, [notice('$1', ask)])).toBeNull()
    expect(latestWorkConsentRequiredMessage(ROOM, OWNER, undefined, [notice('$1', ask)])).toBeNull()
  })

  it('picks the latest valid assistant notice in an owner-private DM', () => {
    const routineAsk: WorkConsentRequiredAsk = { plan: 'claude', scope: 'scheduled', trigger: 'routine' }

    expect(
      latestWorkConsentRequiredMessage(ROOM, OWNER, ASSISTANT, [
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
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages,
        bridge: { setAccountConsent }
      })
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

  it('discards a grant receipt when the account resets in the same turn as the tap', async () => {
    const setAccountConsent = vi.fn(async () => ON_RECORD)
    const { result } = renderHook(() => useWorkConsentAsk({
      room: ROOM,
      ownerUserId: OWNER,
      assistantUserId: ASSISTANT,
      messages: [notice('$late', { plan: 'chatgpt', scope: 'all', trigger: 'chat' })],
      bridge: { setAccountConsent }
    }))

    await act(async () => {
      const pending = result.current.allow()
      resetAccountConnections()
      expect(await pending).toBe(false)
    })

    expect(setAccountConsent).toHaveBeenCalledTimes(1)
    expect($workAccountConsent.get().record).toBeNull()
  })

  it('preserves alsoWhenScheduled: false when resuming a single paused plan on a chats-only account (P1-7)', async () => {
    syncWorkAccountConsentRecord(CHATS_ONLY_PAUSED)
    const setAccountConsent = vi.fn(async () => CHATS_ONLY_RESUMED)
    const ask: WorkConsentRequiredAsk = { plan: 'claude', scope: 'plan_paused', trigger: 'chat' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-paused', ask)],
        bridge: { setAccountConsent }
      })
    )

    await act(async () => {
      expect(await result.current.allow()).toBe(true)
    })

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({
      alsoWhenScheduled: false,
      resumePlan: 'claude'
    })
    expect(result.current.phase).toBe('confirmed')
  })

  it('plan_paused with empty cache inspects fresh server state: preserves chats-only and refuses revoked account (P1-5)', async () => {
    const ask: WorkConsentRequiredAsk = { plan: 'claude', scope: 'plan_paused', trigger: 'chat' }

    // Empty store + chats-only paused on server -> reads server first and preserves `alsoWhenScheduled: false`.
    const readChatsOnly = vi.fn(async () => CHATS_ONLY_PAUSED)
    const setChatsOnly = vi.fn(async () => CHATS_ONLY_RESUMED)
    const { result: chatsOnlyResult, unmount } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-paused-empty', ask)],
        bridge: { readAccountConsent: readChatsOnly, setAccountConsent: setChatsOnly }
      })
    )

    await act(async () => {
      expect(await chatsOnlyResult.current.allow()).toBe(true)
    })

    expect(readChatsOnly).toHaveBeenCalledOnce()
    expect(setChatsOnly).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'claude' })
    expect(chatsOnlyResult.current.phase).toBe('confirmed')
    unmount()

    // Empty store + revoked account on server -> refuses single-plan resume without calling `setAccountConsent`.
    resetAccountConnections()
    const readRevoked = vi.fn(async () => REVOKED_LATER)
    const setRevoked = vi.fn(async () => ON_RECORD)
    const { result: revokedResult } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-paused-revoked', ask)],
        bridge: { readAccountConsent: readRevoked, setAccountConsent: setRevoked }
      })
    )

    await act(async () => {
      expect(await revokedResult.current.allow()).toBe(false)
    })

    expect(readRevoked).toHaveBeenCalledOnce()
    expect(setRevoked).not.toHaveBeenCalled()
    expect(revokedResult.current.phase).toBe('error')
    expect(revokedResult.current.error).toBe('work_consent_revoked')
  })

  it('fails into error when a scheduled scope receipt returns alsoWhenScheduled: false (P1-7)', async () => {
    const setAccountConsent = vi.fn(async () => CHATS_ONLY_RESUMED)
    const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'scheduled', trigger: 'routine' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-sched', ask)],
        bridge: { setAccountConsent }
      })
    )

    await act(async () => {
      expect(await result.current.allow()).toBe(false)
    })

    expect(result.current.phase).toBe('error')
    expect(result.current.error).toBe('work_consent_not_confirmed')
  })

  it('immediately clears confirmed state if consent is revoked after confirmation (P1-4)', async () => {
    const setAccountConsent = vi.fn(async () => ON_RECORD)
    const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'all', trigger: 'chat' }

    const { result } = renderHook(() =>
      useWorkConsentAsk({
        room: ROOM,
        ownerUserId: OWNER,
        assistantUserId: ASSISTANT,
        messages: [notice('$evt-rev', ask)],
        bridge: { setAccountConsent }
      })
    )

    await act(async () => {
      expect(await result.current.allow()).toBe(true)
    })

    expect(result.current.phase).toBe('confirmed')

    await act(async () => {
      await revokeWorkAccountConsent({ revokeAccountConsent: async () => REVOKED_LATER })
    })

    expect(result.current.phase).toBe('asking')
    expect(result.current.asking).toBe(true)
  })

  it('immediately invalidates and hides the card when its source notice event is redacted or disappears (P1-5)', () => {
    const ask: WorkConsentRequiredAsk = { plan: 'claude', scope: 'all', trigger: 'chat' }
    const initial = [notice('$evt-live', ask)]

    const { result, rerender } = renderHook(
      ({ messages, room }: { messages: WorkConsentAskMessage[]; room: WorkConsentAskRoomContext }) =>
        useWorkConsentAsk({
          room,
          ownerUserId: OWNER,
          assistantUserId: ASSISTANT,
          messages,
          bridge: { setAccountConsent: vi.fn() }
        }),
      { initialProps: { messages: initial, room: ROOM } }
    )

    expect(result.current.asking).toBe(true)

    // Redacting the active notice event tears down the card immediately.
    rerender({ messages: [notice('$evt-live', ask, { redacted: true })], room: ROOM })
    expect(result.current.asking).toBe(false)
    expect(result.current.phase).toBe('idle')

    // A fresh unredacted notice opens the card again, then disappearing hides it.
    rerender({ messages: [notice('$evt-live-2', ask)], room: ROOM })
    expect(result.current.asking).toBe(true)

    rerender({ messages: [], room: ROOM })
    expect(result.current.asking).toBe(false)
    expect(result.current.phase).toBe('idle')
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
        ownerUserId: OWNER,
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

  it('dismisses the current event and reopens on a newer event ID', () => {
    const ask: WorkConsentRequiredAsk = { plan: 'antigravity', scope: 'all', trigger: 'chat' }
    const first = [notice('$evt-1', ask)]

    const { result, rerender } = renderHook(
      ({ messages, room }: { messages: WorkConsentAskMessage[]; room: WorkConsentAskRoomContext }) =>
        useWorkConsentAsk({
          room,
          ownerUserId: OWNER,
          assistantUserId: ASSISTANT,
          messages,
          bridge: { setAccountConsent: vi.fn() }
        }),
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
