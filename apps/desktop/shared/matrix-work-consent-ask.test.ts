import { describe, expect, it } from 'vitest'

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
  parseWorkAccountConsentSetInput
} from './matrix-work'
import {
  isOwnerPrivateAssistantRoom,
  parseWorkConsentRequiredNotice,
  presentationPlanToWorkRelayPlan,
  workConsentRequiredSetInput,
  workRelayPlanToPresentationPlan
} from './matrix-work-consent-ask'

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

describe('parseWorkConsentRequiredNotice & plan mapping', () => {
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

  it('maps presentation plans to Work relay plans and builds set inputs', () => {
    expect(presentationPlanToWorkRelayPlan('chatgpt')).toBe('codex')
    expect(presentationPlanToWorkRelayPlan('claude')).toBe('claude')
    expect(presentationPlanToWorkRelayPlan('antigravity')).toBe('antigravity')
    expect(presentationPlanToWorkRelayPlan('opencode_go')).toBe('opencode-go')
    expect(presentationPlanToWorkRelayPlan('codex')).toBeUndefined()
    expect(presentationPlanToWorkRelayPlan(undefined)).toBeUndefined()

    expect(workRelayPlanToPresentationPlan('codex')).toBe('chatgpt')
    expect(workRelayPlanToPresentationPlan('opencode-go')).toBe('opencode_go')

    expect(workConsentRequiredSetInput({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })).toEqual({
      alsoWhenScheduled: true
    })
    expect(workConsentRequiredSetInput({ plan: 'claude', scope: 'scheduled', trigger: 'routine' })).toEqual({
      alsoWhenScheduled: true
    })
    expect(workConsentRequiredSetInput({ plan: 'opencode_go', scope: 'plan_paused', trigger: 'chat' })).toEqual({
      alsoWhenScheduled: true,
      resumePlan: 'opencode-go'
    })
  })

  it('parses valid chat and routine notices and rejects malformed payloads', () => {
    expect(parseWorkConsentRequiredNotice(validNotice())).toEqual({
      plan: 'chatgpt',
      scope: 'all',
      trigger: 'chat'
    })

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
      validNotice(undefined, { 'm.relates_to': 'bad' }),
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

  it('admits only owner-private personal assistant rooms', () => {
    expect(isOwnerPrivateAssistantRoom({ id: '!dm:test', assistant: true })).toBe(true)
    expect(isOwnerPrivateAssistantRoom({ id: '!human:test' })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!dm:test', assistant: false })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!ch:test', assistant: true, companyChannel: { companyId: 'c1' } })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!cc:test', assistant: true, companyConversation: { companyId: 'c1' } })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!cos:test', assistant: true, companyPrivateCos: { v: 1 } })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!ag:test', assistant: true, appGroup: { owner: 'u1', app: 'a1' } })).toBe(false)
    expect(isOwnerPrivateAssistantRoom({ id: '!bot:test', assistant: true, appBot: { appId: 'a1' } })).toBe(false)
    expect(isOwnerPrivateAssistantRoom(null)).toBe(false)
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
