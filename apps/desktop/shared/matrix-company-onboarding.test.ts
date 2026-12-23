import { describe, expect, it } from 'vitest'

import {
  COMPANY_ONBOARDING_CONVERGENCE_STATES,
  COMPANY_ONBOARDING_PROFILE,
  COMPANY_ONBOARDING_SCHEMA_VERSION,
  CompanyOnboardingRetryBodySchema,
  type CompanyOnboardingStatusView,
  decodeCompanyOnboardingErrorCode,
  decodeCompanyOnboardingStatusResponse,
  isCompanyOnboardingFallbackError,
  isCompanyOnboardingFallbackView,
  parseCompanyOnboardingGetInput,
  parseCompanyOnboardingRetryInput
} from './matrix-company-onboarding'

const COMPANY_ID = '77000000-0000-4000-8000-00000000a004'
const OTHER_COMPANY_ID = '77000000-0000-4000-8000-00000000a099'
const REQUEST_ID = '77000000-0000-4000-8000-00000000a011'

const validStatus = (overrides: Partial<CompanyOnboardingStatusView> = {}): CompanyOnboardingStatusView => ({
  schemaVersion: COMPANY_ONBOARDING_SCHEMA_VERSION,
  companyId: COMPANY_ID,
  eligible: true,
  held: false,
  isOwner: true,
  convergenceState: 'preparing',
  intentState: 'pending',
  adoptionState: 'unplanned',
  dmState: 'uncreated',
  roomId: null,
  agentUserId: '@cos_acme:s4.test',
  agentDisplayName: 'Evelyn',
  greetingState: 'pending',
  firstRunCompleted: false,
  canRetry: false,
  setupHints: {
    memberCount: 1,
    needsInvites: true,
    baseMacReady: false,
    funded: false
  },
  ...overrides
})

describe('shared/matrix-company-onboarding contract', () => {
  it('decodes every valid convergence state and rejects extra keys, wrong companyId, or non-owner views', () => {
    expect(COMPANY_ONBOARDING_PROFILE).toBe('atum.company-s4-onboarding/1')

    for (const convergenceState of COMPANY_ONBOARDING_CONVERGENCE_STATES) {
      const sample = validStatus({
        convergenceState,
        held: convergenceState === 'held_legacy',
        eligible: convergenceState !== 'held_legacy' && convergenceState !== 'not_applicable',
        roomId: convergenceState === 'ready' || convergenceState === 'room_ready_greeting_pending'
          ? '!owner-cos:s4.test'
          : null,
        setupHints: convergenceState === 'held_legacy' ? null : validStatus().setupHints
      })

      expect(decodeCompanyOnboardingStatusResponse(sample, COMPANY_ID)).toEqual(sample)
    }

    // Mismatched companyId fails closed.
    expect(decodeCompanyOnboardingStatusResponse(validStatus(), OTHER_COMPANY_ID)).toBeNull()

    // Extra keys fail closed (strictObject).
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), secret: 'leak' }, COMPANY_ID)).toBeNull()
    expect(
      decodeCompanyOnboardingStatusResponse(
        { ...validStatus(), setupHints: { ...validStatus().setupHints!, walletToken: 'nope' } },
        COMPANY_ID
      )
    ).toBeNull()

    // Non-owner or invalid room/user/state shapes fail closed.
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), isOwner: false }, COMPANY_ID)).toBeNull()
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), roomId: 'not-a-room' }, COMPANY_ID)).toBeNull()
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), agentUserId: 'bad-user' }, COMPANY_ID)).toBeNull()
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), convergenceState: 'unknown' }, COMPANY_ID)).toBeNull()
    expect(decodeCompanyOnboardingStatusResponse({ ...validStatus(), schemaVersion: 2 }, COMPANY_ID)).toBeNull()
  })

  it('validates the closed POST retry request body and IPC input parsers', () => {
    expect(
      CompanyOnboardingRetryBodySchema.safeParse({
        schemaVersion: 1,
        requestId: REQUEST_ID,
        action: 'retry'
      }).success
    ).toBe(true)

    expect(
      CompanyOnboardingRetryBodySchema.safeParse({
        schemaVersion: 1,
        requestId: REQUEST_ID,
        action: 'create'
      }).success
    ).toBe(false)

    expect(
      CompanyOnboardingRetryBodySchema.safeParse({
        schemaVersion: 1,
        requestId: REQUEST_ID,
        action: 'retry',
        actor: 'forged'
      }).success
    ).toBe(false)

    expect(parseCompanyOnboardingGetInput({ companyId: COMPANY_ID })).toEqual({ companyId: COMPANY_ID })
    expect(parseCompanyOnboardingGetInput({ companyId: COMPANY_ID, extra: 1 })).toBeNull()
    expect(parseCompanyOnboardingGetInput({ companyId: 'not-a-uuid' })).toBeNull()

    expect(parseCompanyOnboardingRetryInput({ companyId: COMPANY_ID, requestId: REQUEST_ID })).toEqual({
      companyId: COMPANY_ID,
      requestId: REQUEST_ID
    })
    expect(
      parseCompanyOnboardingRetryInput({ companyId: COMPANY_ID, requestId: REQUEST_ID, actor: 'x' })
    ).toBeNull()
    expect(parseCompanyOnboardingRetryInput({ companyId: COMPANY_ID, requestId: 'bad' })).toBeNull()
  })

  it('decodes nested Shell error envelopes, flat refusal envelopes, and HTTP status fallbacks', () => {
    expect(decodeCompanyOnboardingErrorCode({ schemaVersion: 1, error: { code: 'not_found' } }, 404)).toBe('not_found')
    expect(decodeCompanyOnboardingErrorCode({ schemaVersion: 1, error: { code: 'denied' } }, 403)).toBe('denied')
    expect(decodeCompanyOnboardingErrorCode({ schemaVersion: 1, error: { code: 'update_required' } }, 426)).toBe('update_required')
    expect(decodeCompanyOnboardingErrorCode({ error: 'rollout_held' }, 403)).toBe('rollout_held')
    expect(decodeCompanyOnboardingErrorCode({ error: 'company_rollout_held' }, 403)).toBe('rollout_held')
    expect(decodeCompanyOnboardingErrorCode({ error: 'capability_off' }, 403)).toBe('capability_off')
    expect(decodeCompanyOnboardingErrorCode({ error: 'contract_unsupported' }, 426)).toBe('update_required')
    expect(decodeCompanyOnboardingErrorCode(null, 404)).toBe('not_found')
    expect(decodeCompanyOnboardingErrorCode(null, 401)).toBe('unauthenticated')
    expect(decodeCompanyOnboardingErrorCode(null, 426)).toBe('update_required')
    expect(decodeCompanyOnboardingErrorCode(null, 429)).toBe('rate_limited')
    expect(decodeCompanyOnboardingErrorCode(null, 503)).toBe('unavailable')
  })

  it('classifies fallback errors and fallback status views accurately', () => {
    expect(isCompanyOnboardingFallbackError('not_found')).toBe(true)
    expect(isCompanyOnboardingFallbackError('rollout_held')).toBe(true)
    expect(isCompanyOnboardingFallbackError('capability_off')).toBe(true)
    expect(isCompanyOnboardingFallbackError('update_required')).toBe(true)

    expect(isCompanyOnboardingFallbackError('unavailable')).toBe(false)
    expect(isCompanyOnboardingFallbackError('rate_limited')).toBe(false)
    expect(isCompanyOnboardingFallbackError('conflict')).toBe(false)
    expect(isCompanyOnboardingFallbackError('unauthenticated')).toBe(false)

    expect(isCompanyOnboardingFallbackView(validStatus({ held: true, eligible: false, convergenceState: 'held_legacy' }))).toBe(true)
    expect(isCompanyOnboardingFallbackView(validStatus({ eligible: false, convergenceState: 'not_applicable' }))).toBe(true)
    expect(isCompanyOnboardingFallbackView(validStatus({ convergenceState: 'suppressed' }))).toBe(true)
    expect(isCompanyOnboardingFallbackView(validStatus({ convergenceState: 'preparing' }))).toBe(false)
    expect(isCompanyOnboardingFallbackView(validStatus({ convergenceState: 'room_ready_greeting_pending' }))).toBe(false)
    expect(isCompanyOnboardingFallbackView(validStatus({ convergenceState: 'ready' }))).toBe(false)
    expect(isCompanyOnboardingFallbackView(validStatus({ convergenceState: 'retry_required' }))).toBe(false)
  })
})
