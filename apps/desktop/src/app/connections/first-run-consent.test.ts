import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED,
  type WorkAccountConsentRecord,
  type WorkAccountConsentSetInput
} from '../../../shared/matrix-work'

import { grantFirstRunWorkAccountConsent, resetFirstRunAsk } from './first-run-controller'
import { $workAccountConsent, resetAccountConnections, syncWorkAccountConsentRecord } from './store'

const GRANTED: WorkAccountConsentRecord = {
  state: 'on',
  alsoWhenScheduled: true,
  revision: 1,
  grantedAt: 1_700_000_000_000,
  pausedPlans: []
}

/** The platform's 409 as it reaches the window: Electron keeps only the message, which carries the code (platform.ts). */
const ALREADY_CONFIGURED = () => Promise.reject(new Error(`Error invoking remote method: Error: ${WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED}`))

/**
 * A tiny model of platform 0616's `work_account_consent_set` under the owner lock: an `onlyIfUntouched` write succeeds only while
 * the account has no account-level or legacy per-plan history; a deliberate (Settings) write always succeeds.
 */
function platform(initial: { history: boolean; record?: WorkAccountConsentRecord }) {
  let history = initial.history
  let record: WorkAccountConsentRecord = initial.record ?? { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }

  return {
    readAccountConsent: vi.fn(async () => record),
    setAccountConsent: vi.fn(async (input: WorkAccountConsentSetInput) => {
      if (input.onlyIfUntouched && history) {
        return ALREADY_CONFIGURED()
      }

      history = true
      record = { ...GRANTED, revision: record.revision + 1, alsoWhenScheduled: input.alsoWhenScheduled }

      return record
    })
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

describe('the first chat’s AI-plan opt-in (platform 0616 onlyIfUntouched)', () => {
  it('grants with the server-side onlyIfUntouched guard and never reads legacy per-plan consent', async () => {
    const server = platform({ history: false })
    const readPlanConsent = vi.fn()

    await expect(grantFirstRunWorkAccountConsent({ ...server, readPlanConsent } as never)).resolves.toBe('granted')

    expect(server.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, onlyIfUntouched: true })
    expect(readPlanConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toMatchObject({ status: 'ready', record: { state: 'on', revision: 1 } })
  })

  it('two Macs racing: the first wins, the second is refused cleanly and shows the account’s real answer', async () => {
    const server = platform({ history: false })

    const [first, second] = await Promise.all([
      grantFirstRunWorkAccountConsent(server),
      grantFirstRunWorkAccountConsent(server)
    ])

    expect([first, second].sort()).toEqual(['already_configured', 'granted'])
    // One write each; the refused Mac never retries and never writes a deliberate (unguarded) grant.
    expect(server.setAccountConsent).toHaveBeenCalledTimes(2)
    expect(server.setAccountConsent.mock.calls.every(([input]) => input.onlyIfUntouched === true)).toBe(true)
    await vi.waitFor(() => expect(server.readAccountConsent).toHaveBeenCalled())
    await vi.waitFor(() => expect($workAccountConsent.get().record).toMatchObject({ state: 'on', revision: 1 }))
  })

  it('an earlier revoke on a plan this Mac does not detect (hasHistory) is never silently re-granted', async () => {
    // Revoked legacy per-plan rows only: the account record still reads untouched (revision 0, no timestamps).
    const server = platform({ history: true })

    await expect(grantFirstRunWorkAccountConsent(server)).resolves.toBe('already_configured')

    expect(server.setAccountConsent).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect($workAccountConsent.get().status).toBe('ready'))
    expect($workAccountConsent.get().record).toMatchObject({ state: 'off', revision: 0 })
  })

  it('ignores a delayed answer that arrives after an account switch', async () => {
    let answer!: (record: WorkAccountConsentRecord) => void
    const setAccountConsent = vi.fn(() => new Promise<WorkAccountConsentRecord>(resolve => { answer = resolve }))

    const running = grantFirstRunWorkAccountConsent({ setAccountConsent })
    // Sign-out / switch: the consent store and the first run both move to the next account.
    resetAccountConnections()
    resetFirstRunAsk()
    answer(GRANTED)

    await expect(running).resolves.toBe('aborted')
    expect($workAccountConsent.get()).toMatchObject({ status: 'idle', record: null })
  })

  it('ignores a delayed refusal after an account switch too (no refresh for the next account)', async () => {
    let refuse!: (error: Error) => void
    const readAccountConsent = vi.fn(async () => GRANTED)
    const setAccountConsent = vi.fn(() => new Promise<WorkAccountConsentRecord>((_, reject) => { refuse = reject }))

    const running = grantFirstRunWorkAccountConsent({ readAccountConsent, setAccountConsent })
    resetAccountConnections()
    refuse(new Error(WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED))

    await expect(running).resolves.toBe('aborted')
    expect(readAccountConsent).not.toHaveBeenCalled()
  })

  it('a failed or unconfirmed write is visible and retryable, and never collapses to "off"', async () => {
    syncWorkAccountConsentRecord({ state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] })
    const before = $workAccountConsent.get().record

    await expect(
      grantFirstRunWorkAccountConsent({ setAccountConsent: async () => { throw new Error('device_services_503') } })
    ).resolves.toBe('unavailable')
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: before, error: 'device_services_503' })

    await expect(
      grantFirstRunWorkAccountConsent({ setAccountConsent: async () => ({ ...GRANTED, state: 'off' as const }) as never })
    ).resolves.toBe('unavailable')
    expect($workAccountConsent.get()).toMatchObject({ status: 'error', error: 'work_consent_not_confirmed' })

    resetAccountConnections()
    await expect(grantFirstRunWorkAccountConsent({})).resolves.toBe('unavailable')
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: null, error: 'work_consent_unavailable' })
  })
})
