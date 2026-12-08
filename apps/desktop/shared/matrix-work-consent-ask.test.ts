import { describe, expect, it } from 'vitest'

import { MATRIX_ASSISTANT_ROOM_TYPE } from './matrix-assistant-room'
import {
  MATRIX_SUBSCRIPTION_FALLBACK_WHY,
  matrixFoldSubscriptionFallbacks,
  matrixLatestAnswerFallback,
  matrixSubscriptionFallbackNeedsConsent,
  matrixSubscriptionFallbackWhy
} from './matrix-subscription-fallback'
import {
  parseMatrixWorkRequest,
  parseWorkAccountConsentRecord,
  parseWorkAccountConsentSetInput,
  type WorkAccountConsentRecord
} from './matrix-work'
import {
  isOwnerPrivateAssistantRoom,
  parseWorkConsentRequiredNotice,
  presentationPlanToWorkRelayPlan,
  type WorkConsentAskRoomContext,
  workConsentReceiptSatisfies,
  workConsentRequiredSetInput,
  workRelayPlanToPresentationPlan
} from './matrix-work-consent-ask'

const OWNER = '@owner:atum.chat'
const ASSISTANT = '@assistant:atum.chat'

function assistantRoom(overrides: Partial<WorkConsentAskRoomContext> = {}): WorkConsentAskRoomContext {
  return {
    id: '!dm:test',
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

describe('parseWorkAccountConsentRecord', () => {
  it('accepts valid off and on records matching backend invariants', () => {
    expect(
      parseWorkAccountConsentRecord({
        state: 'off',
        alsoWhenScheduled: false,
        revision: 0,
        pausedPlans: []
      })
    ).toEqual({
      state: 'off',
      alsoWhenScheduled: false,
      revision: 0,
      pausedPlans: []
    })

    expect(
      parseWorkAccountConsentRecord({
        state: 'off',
        alsoWhenScheduled: false,
        revision: 3,
        grantedAt: 1_700_000_000_000,
        revokedAt: 1_700_000_100_000,
        pausedPlans: []
      })
    ).toEqual({
      state: 'off',
      alsoWhenScheduled: false,
      revision: 3,
      grantedAt: 1_700_000_000_000,
      revokedAt: 1_700_000_100_000,
      pausedPlans: []
    })

    expect(
      parseWorkAccountConsentRecord({
        state: 'on',
        alsoWhenScheduled: true,
        revision: 1,
        grantedAt: 1_700_000_000_000,
        pausedPlans: ['claude', 'opencode-go']
      })
    ).toEqual({
      state: 'on',
      alsoWhenScheduled: true,
      revision: 1,
      grantedAt: 1_700_000_000_000,
      pausedPlans: ['claude', 'opencode-go']
    })
  })

  it('rejects invariant violations and malformed payloads fail-closed', () => {
    for (const invalid of [
      null,
      undefined,
      [],
      'on',
      // state === 'off' invariants
      { state: 'off', alsoWhenScheduled: true, revision: 0, pausedPlans: [] },
      { state: 'off', alsoWhenScheduled: false, revision: 1, pausedPlans: ['codex'] },
      // state === 'on' invariants
      { state: 'on', alsoWhenScheduled: true, revision: 1, pausedPlans: [] },
      { state: 'on', alsoWhenScheduled: true, revision: 0, grantedAt: 100, pausedPlans: [] },
      { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, revokedAt: 200, pausedPlans: [] },
      // malformed fields / extra keys / duplicate plans
      { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, pausedPlans: ['codex', 'codex'] },
      { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, pausedPlans: ['chatgpt'] },
      { state: 'off', alsoWhenScheduled: false, revision: -1, pausedPlans: [] },
      { state: 'off', alsoWhenScheduled: false, revision: 1.5, pausedPlans: [] },
      { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [], owner: 'attacker' }
    ]) {
      expect(parseWorkAccountConsentRecord(invalid)).toBeNull()
    }
  })
})

describe('parseWorkAccountConsentSetInput & parseMatrixWorkRequest', () => {
  it('validates account consent IPC requests strictly', () => {
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true })).toEqual({ alsoWhenScheduled: true })
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: false, resumePlan: 'opencode-go' })).toEqual({
      alsoWhenScheduled: false,
      resumePlan: 'opencode-go'
    })
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true, resumePlan: undefined })).toEqual({
      alsoWhenScheduled: true
    })
    // The first run's conditional grant (platform 0616): only `true`, never with resumePlan.
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true, onlyIfUntouched: true })).toEqual({
      alsoWhenScheduled: true,
      onlyIfUntouched: true
    })
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true, onlyIfUntouched: false })).toBeNull()
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true, onlyIfUntouched: true, resumePlan: 'claude' })).toBeNull()
    expect(parseWorkAccountConsentSetInput({ alsoWhenScheduled: true, extra: 1 })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'setAccountConsent', input: { alsoWhenScheduled: true, onlyIfUntouched: true } })).toEqual({
      kind: 'setAccountConsent',
      input: { alsoWhenScheduled: true, onlyIfUntouched: true }
    })

    expect(parseMatrixWorkRequest({ kind: 'readAccountConsent' })).toEqual({ kind: 'readAccountConsent' })
    expect(parseMatrixWorkRequest({ kind: 'revokeAccountConsent' })).toEqual({ kind: 'revokeAccountConsent' })
    expect(
      parseMatrixWorkRequest({ kind: 'setAccountConsent', input: { alsoWhenScheduled: true, resumePlan: 'codex' } })
    ).toEqual({
      kind: 'setAccountConsent',
      input: { alsoWhenScheduled: true, resumePlan: 'codex' }
    })

    for (const invalid of [
      { kind: 'readAccountConsent', extra: 1 },
      { kind: 'revokeAccountConsent', plan: 'codex' },
      { kind: 'setAccountConsent' },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: 'yes' } },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: true, resumePlan: 'chatgpt' } },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: true, owner: 'x' } },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: true }, extra: true }
    ]) {
      expect(parseMatrixWorkRequest(invalid)).toBeNull()
    }
  })
})

describe('parseWorkConsentRequiredNotice, plan mapping, and receipt satisfaction', () => {
  const validNotice = (
    args: Record<string, unknown> = { plan: 'chatgpt', scope: 'all', trigger: 'chat' },
    extra: Record<string, unknown> = {}
  ) => ({
    msgtype: 'm.notice',
    body: '',
    'm.relates_to': { 'm.in_reply_to': { event_id: '$turn-1' } },
    'io.atum.presentation': {
      version: 1,
      code: 'work_consent_required',
      args
    },
    ...extra
  })

  it('maps presentation plans to Work relay plans and preserves alsoWhenScheduled on single-plan resume', () => {
    expect(presentationPlanToWorkRelayPlan('chatgpt')).toBe('codex')
    expect(presentationPlanToWorkRelayPlan('claude')).toBe('claude')
    expect(presentationPlanToWorkRelayPlan('antigravity')).toBe('antigravity')
    expect(presentationPlanToWorkRelayPlan('opencode_go')).toBe('opencode-go')
    expect(presentationPlanToWorkRelayPlan('codex')).toBeUndefined()
    expect(presentationPlanToWorkRelayPlan(undefined)).toBeUndefined()

    expect(workRelayPlanToPresentationPlan('codex')).toBe('chatgpt')
    expect(workRelayPlanToPresentationPlan('opencode-go')).toBe('opencode_go')

    const chatsOnlyOn: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: false,
      revision: 2,
      grantedAt: 100,
      pausedPlans: ['claude']
    }

    expect(workConsentRequiredSetInput({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })).toEqual({
      alsoWhenScheduled: true
    })
    expect(workConsentRequiredSetInput({ plan: 'claude', scope: 'scheduled', trigger: 'routine' }, chatsOnlyOn)).toEqual({
      alsoWhenScheduled: true
    })
    // P1-5 / P1-7: resuming a single paused plan requires a confirmed `state === 'on'` account record
    // and preserves `alsoWhenScheduled` verbatim; missing or revoked records return null fail-closed.
    expect(workConsentRequiredSetInput({ plan: 'claude', scope: 'plan_paused', trigger: 'chat' }, chatsOnlyOn)).toEqual({
      alsoWhenScheduled: false,
      resumePlan: 'claude'
    })
    expect(
      workConsentRequiredSetInput(
        { plan: 'opencode_go', scope: 'plan_paused', trigger: 'chat' },
        { ...chatsOnlyOn, alsoWhenScheduled: true, pausedPlans: ['opencode-go'] }
      )
    ).toEqual({
      alsoWhenScheduled: true,
      resumePlan: 'opencode-go'
    })
    expect(workConsentRequiredSetInput({ plan: 'opencode_go', scope: 'plan_paused', trigger: 'chat' }, null)).toBeNull()
    expect(workConsentRequiredSetInput({ plan: 'opencode_go', scope: 'plan_paused', trigger: 'chat' })).toBeNull()
    expect(
      workConsentRequiredSetInput(
        { plan: 'claude', scope: 'plan_paused', trigger: 'chat' },
        { state: 'off', alsoWhenScheduled: false, revision: 3, grantedAt: 100, revokedAt: 200, pausedPlans: [] }
      )
    ).toBeNull()
  })

  it('validates receipt satisfaction against requested scope and plan', () => {
    const chatsOnly: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: false,
      revision: 2,
      grantedAt: 100,
      pausedPlans: ['claude']
    }
    const fullOn: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: true,
      revision: 3,
      grantedAt: 100,
      pausedPlans: []
    }
    const off: WorkAccountConsentRecord = {
      state: 'off',
      alsoWhenScheduled: false,
      revision: 4,
      grantedAt: 100,
      revokedAt: 200,
      pausedPlans: []
    }

    expect(workConsentReceiptSatisfies(off, { plan: 'chatgpt', scope: 'all', trigger: 'chat' })).toBe(false)
    expect(workConsentReceiptSatisfies(chatsOnly, { plan: 'claude', scope: 'plan_paused', trigger: 'chat' })).toBe(false)
    expect(workConsentReceiptSatisfies(chatsOnly, { plan: 'chatgpt', scope: 'scheduled', trigger: 'routine' })).toBe(false)
    expect(workConsentReceiptSatisfies(chatsOnly, { plan: 'chatgpt', scope: 'plan_paused', trigger: 'chat' })).toBe(true)
    expect(workConsentReceiptSatisfies(fullOn, { plan: 'chatgpt', scope: 'scheduled', trigger: 'routine' })).toBe(true)
    expect(workConsentReceiptSatisfies(fullOn, { plan: 'opencode-go' })).toBe(true)
  })

  it('parses valid chat and routine notices and strictly rejects unknown top-level keys, empty relations, and bad event IDs', () => {
    expect(parseWorkConsentRequiredNotice(validNotice())).toEqual({
      plan: 'chatgpt',
      scope: 'all',
      trigger: 'chat'
    })

    // Printable Matrix event IDs from length 2 up to 1024 are accepted.
    expect(
      parseWorkConsentRequiredNotice(
        validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: '$a' } } })
      )
    ).toEqual({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })
    expect(
      parseWorkConsentRequiredNotice(
        validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: `$${'x'.repeat(1023)}` } } })
      )
    ).toEqual({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })

    // Routine notice without m.relates_to is valid.
    expect(
      parseWorkConsentRequiredNotice({
        msgtype: 'm.notice',
        body: '',
        'io.atum.presentation': {
          version: 1,
          code: 'work_consent_required',
          args: { plan: 'opencode_go', scope: 'plan_paused', trigger: 'routine' }
        }
      })
    ).toEqual({
      plan: 'opencode_go',
      scope: 'plan_paused',
      trigger: 'routine'
    })

    for (const invalid of [
      null,
      undefined,
      validNotice(undefined, { body: 'Allow ChatGPT?' }),
      validNotice(undefined, { msgtype: 'm.text' }),
      validNotice(undefined, { extraTopLevel: true }),
      validNotice(undefined, { 'm.relates_to': {} }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: '$ok' }, rel_type: 'm.thread' } }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: '$ok', extra: 1 } } }),
      validNotice(undefined, { 'm.relates_to': 'bad' }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: '$' } } }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: `$${'x'.repeat(1024)}` } } }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: '$bad event' } } }),
      validNotice(undefined, { 'm.relates_to': { 'm.in_reply_to': { event_id: 'not-an-event-id' } } }),
      validNotice({ plan: 'codex', scope: 'all', trigger: 'chat' }),
      validNotice({ plan: 'chatgpt', scope: 'unknown', trigger: 'chat' }),
      validNotice({ plan: 'chatgpt', scope: 'all', trigger: 'cron' }),
      validNotice({ plan: 'chatgpt', scope: 'all', trigger: 'chat', extra: 1 }),
      {
        msgtype: 'm.notice',
        body: '',
        'io.atum.presentation': {
          version: 2,
          code: 'work_consent_required',
          args: { plan: 'chatgpt', scope: 'all', trigger: 'chat' }
        }
      },
      {
        msgtype: 'm.notice',
        body: '',
        'io.atum.presentation': {
          version: 1,
          code: 'video_consent_required',
          args: { plan: 'chatgpt', scope: 'all', trigger: 'chat' }
        }
      }
    ]) {
      expect(parseWorkConsentRequiredNotice(invalid)).toBeUndefined()
    }
  })

  it('enforces canonical isAssistantRoom checks and rejects 3-participant rooms', () => {
    expect(isOwnerPrivateAssistantRoom(assistantRoom(), OWNER, ASSISTANT)).toBe(true)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ encrypted: false, plainAgent: true }), OWNER, ASSISTANT)).toBe(true)

    // Missing owner or assistant fails closed.
    expect(isOwnerPrivateAssistantRoom(assistantRoom())).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom(), OWNER, undefined)).toBe(false)

    // Regression (P1-5): a 3-participant room with `assistant: true` MUST be rejected.
    expect(
      isOwnerPrivateAssistantRoom(
        assistantRoom({
          participants: [
            { userId: OWNER, membership: 'join' },
            { userId: ASSISTANT, membership: 'join' },
            { userId: '@third:atum.chat', membership: 'join' }
          ]
        }),
        OWNER,
        ASSISTANT
      )
    ).toBe(false)

    // Non-assistant, unencrypted non-plain, company, CoS, app-group, app-bot rooms all fail closed.
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ roomType: undefined }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ encrypted: false, plainAgent: false }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ membership: 'invite' }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ companyChannel: { companyId: 'c1', channelId: 'ch1' } }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ companyConversation: { companyId: 'c1', conversationId: 'cv1' } }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ companyPrivateCosClaim: true }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ companyPrivateCosBound: true }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ appGroup: { owner: OWNER, app: 'a1' } }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(assistantRoom({ appBot: { appId: 'a1', botUserId: '@bot:atum.chat' } }), OWNER, ASSISTANT)).toBe(false)
    expect(isOwnerPrivateAssistantRoom(null, OWNER, ASSISTANT)).toBe(false)
  })
})

describe('subscription fallback consent_off preservation and folding', () => {
  it('preserves consent_off distinctly instead of collapsing to other', () => {
    expect(MATRIX_SUBSCRIPTION_FALLBACK_WHY.consent_off).toBe('consent_off')
    expect(matrixSubscriptionFallbackWhy('consent_off')).toBe('consent_off')
    expect(matrixSubscriptionFallbackWhy('offline')).toBe('offline')
    expect(matrixSubscriptionFallbackWhy('rate_limited')).toBe('limit')
    expect(matrixSubscriptionFallbackWhy('timeout')).toBe('slow')
    expect(matrixSubscriptionFallbackWhy('refused')).toBe('other')
    expect(
      matrixSubscriptionFallbackNeedsConsent({ plan: 'chatgpt', reason: 'consent_off', servedBy: 'gpt-6-luna' })
    ).toBe(true)
    expect(
      matrixSubscriptionFallbackNeedsConsent({ plan: 'chatgpt', reason: 'offline', servedBy: 'gpt-6-luna' })
    ).toBe(false)
  })

  it('hides agent work_consent_required notices from transcript rows and preserves latest answer fallback', () => {
    const agent = '@assistant:test'
    const fallback = { plan: 'chatgpt' as const, reason: 'consent_off' as const, servedBy: 'gpt-6-luna' }
    const ask = { plan: 'chatgpt' as const, scope: 'all' as const, trigger: 'chat' as const }

    const messages = [
      { id: '$a1', sender: agent, own: false },
      { id: '$fb1', sender: agent, own: false, replyTo: '$a1', subscriptionFallback: fallback },
      { id: '$ask1', sender: agent, own: false, replyTo: '$a1', workConsentRequired: ask },
      { id: '$spoof', sender: '@other:test', own: false, workConsentRequired: ask }
    ]

    const folded = matrixFoldSubscriptionFallbacks(messages, new Set([agent]))
    expect(folded.map(m => m.id)).toEqual(['$a1', '$spoof'])
    expect(folded[0]).toMatchObject({ id: '$a1', answeredByFallback: fallback })
    expect(folded[1]).not.toHaveProperty('workConsentRequired')

    expect(matrixLatestAnswerFallback(messages, agent)).toEqual(fallback)
    expect(matrixLatestAnswerFallback(folded, agent)).toEqual(fallback)
  })
})
