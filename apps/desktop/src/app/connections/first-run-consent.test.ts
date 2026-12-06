import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { MatrixWorkPlanConsent, WorkAccountConsentRecord } from '../../../shared/matrix-work'

import {
  $firstRunAsk,
  type FirstRunAskRunner,
  grantFirstRunWorkAccountConsentIfNeeded,
  registerFirstRunAskRunner,
  resetFirstRunAsk,
  runFirstRunSure,
  setFirstRunHasConnectedPlans
} from './first-run-controller'
import { $accountConnections, $workAccountConsent, resetAccountConnections } from './store'

const NEVER_GRANTED: WorkAccountConsentRecord = {
  state: 'off',
  alsoWhenScheduled: false,
  revision: 0,
  pausedPlans: []
}

const GRANTED: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: true,
  revision: 1,
  grantedAt: 1_700_000_000_000,
  pausedPlans: []
}

const REVOKED: WorkAccountConsentRecord = {
  state: 'off',
  alsoWhenScheduled: false,
  revision: 2,
  grantedAt: 1_700_000_000_000,
  revokedAt: 1_700_000_100_000,
  pausedPlans: []
}

const LEGACY_NEVER_GRANTED: MatrixWorkPlanConsent = {
  state: 'off',
  agents: [],
  eligible: [],
  macs: [],
  alsoWhenScheduled: false
}

const LEGACY_REVOKED: MatrixWorkPlanConsent = {
  ...LEGACY_NEVER_GRANTED,
  grantedAt: 1_700_000_000_000,
  revokedAt: 1_700_000_050_000
}

function makeRunner(hasConnectedPlans?: () => boolean): FirstRunAskRunner {
  return {
    pending: () => [],
    run: vi.fn(async () => {}),
    admitLearning: vi.fn(async () => {}),
    notNow: vi.fn(async () => {}),
    ...(hasConnectedPlans ? { hasConnectedPlans } : {})
  }
}

beforeEach(() => {
  resetAccountConnections()
  resetFirstRunAsk()
})

afterEach(() => {
  resetAccountConnections()
  resetFirstRunAsk()
})

describe('first-run Sure onboarding account consent', () => {
  it('grants once-and-done account consent when an AI plan is connected and neither account nor legacy consent was revoked', async () => {
    const readAccountConsent = vi.fn(async () => NEVER_GRANTED)
    const readPlanConsent = vi.fn(async () => LEGACY_NEVER_GRANTED)
    const setAccountConsent = vi.fn(async () => GRANTED)
    const runner = makeRunner(() => true)
    registerFirstRunAskRunner(runner)

    await runFirstRunSure(100, { work: { readAccountConsent, readPlanConsent, setAccountConsent } })

    expect(readAccountConsent).toHaveBeenCalledOnce()
    expect(readPlanConsent).toHaveBeenCalled()
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: GRANTED, error: null })
    expect(runner.admitLearning).toHaveBeenCalledOnce()
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('detects connected AI plans from first-run labels or account connections when runner omits hasConnectedPlans', async () => {
    const readAccountConsent = vi.fn(async () => NEVER_GRANTED)
    const setAccountConsent = vi.fn(async () => GRANTED)
    setFirstRunHasConnectedPlans(true, ['codex'])
    registerFirstRunAskRunner(makeRunner())

    await runFirstRunSure(100, { work: { readAccountConsent, setAccountConsent } })

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })

    resetFirstRunAsk()
    resetAccountConnections()
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    registerFirstRunAskRunner(makeRunner())

    await runFirstRunSure(100, { work: { readAccountConsent, setAccountConsent } })

    expect(setAccountConsent).toHaveBeenCalledTimes(2)
  })

  it('does not touch account consent when no AI plans are connected', async () => {
    const readAccountConsent = vi.fn(async () => NEVER_GRANTED)
    const setAccountConsent = vi.fn(async () => GRANTED)
    registerFirstRunAskRunner(makeRunner(() => false))

    await runFirstRunSure(100, { work: { readAccountConsent, setAccountConsent } })

    expect(readAccountConsent).not.toHaveBeenCalled()
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('never re-grants after explicit account revoke', async () => {
    const readAccountConsent = vi.fn(async () => REVOKED)
    const setAccountConsent = vi.fn(async () => GRANTED)
    registerFirstRunAskRunner(makeRunner(() => true))

    await runFirstRunSure(100, { work: { readAccountConsent, setAccountConsent } })

    expect(readAccountConsent).toHaveBeenCalledOnce()
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('never auto-grants over a legacy per-plan revoke on a connected plan (P1-2)', async () => {
    const readAccountConsent = vi.fn(async () => NEVER_GRANTED)
    const readPlanConsent = vi.fn(async plan => (plan === 'claude' ? LEGACY_REVOKED : LEGACY_NEVER_GRANTED))
    const setAccountConsent = vi.fn(async () => GRANTED)
    setFirstRunHasConnectedPlans(true, ['codex', 'claude'])
    registerFirstRunAskRunner(makeRunner(() => true))

    await runFirstRunSure(100, { work: { readAccountConsent, readPlanConsent, setAccountConsent } })

    expect(readPlanConsent).toHaveBeenCalledWith('claude')
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('skips redundant write when account consent is already on', async () => {
    const readAccountConsent = vi.fn(async () => GRANTED)
    const setAccountConsent = vi.fn(async () => GRANTED)

    await expect(grantFirstRunWorkAccountConsentIfNeeded({ readAccountConsent, setAccountConsent })).resolves.toBe(
      'already_on'
    )
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('never blocks onboarding when offline while preserving a visible retryable consent error (P1-6)', async () => {
    const readAccountConsent = vi.fn(async () => {
      throw new Error('device_services_503')
    })
    const setAccountConsent = vi.fn(async () => GRANTED)
    const runner = makeRunner(() => true)
    registerFirstRunAskRunner(runner)

    await expect(runFirstRunSure(100, { work: { readAccountConsent, setAccountConsent } })).resolves.toBeUndefined()

    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({
      status: 'error',
      record: null,
      error: 'device_services_503'
    })
    expect(runner.admitLearning).toHaveBeenCalledOnce()
    expect($firstRunAsk.get().phase).toBe('done')
  })
})
