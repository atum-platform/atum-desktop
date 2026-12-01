import { atom } from 'nanostores'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $betaEnrolment,
  activateBetaFeaturesProfile,
  betaEnrolmentFor,
  betaFeaturesFor,
  betaIntentFor
} from '@/store/beta-features'

import type { AtumUpdateChannel } from '../../shared/atum-update-flow'
import type { BetaFeaturesWrite } from '../../shared/beta-features'

import { type BetaEnrolmentBridge, reconcileAccountBeta, reconcileAccountBetaOnRead, setAccountBeta } from './beta-enrolment'
import { readProfileBetaFeatures } from './surface-sources'

/** A platform that holds one account's beta value and answers like the spec. */
function platform(initial: boolean, refuse?: BetaFeaturesWrite) {
  let value = initial

  const setBetaFeatures = vi.fn(async (beta: boolean): Promise<BetaFeaturesWrite> => {
    if (refuse) {
      return refuse
    }

    value = beta

    return { betaFeatures: value }
  })

  const betaFeatures = vi.fn(async () => value)

  return { bridge: { betaFeatures, setBetaFeatures } satisfies BetaEnrolmentBridge, setBetaFeatures, betaFeatures }
}

const settled = () => vi.waitFor(() => expect(betaEnrolmentFor('a')).not.toBe('saving'))

beforeEach(() => {
  localStorage.clear()
  activateBetaFeaturesProfile(null)
  activateBetaFeaturesProfile('a')
  $betaEnrolment.set({ profile: null, state: 'idle' })
})

afterEach(() => {
  activateBetaFeaturesProfile(null)
})

describe('Settings Beta switch: account part', () => {
  it('turning it on enrols the account and opens beta features at once, without a restart', async () => {
    const { bridge, setBetaFeatures } = platform(false)

    expect(betaFeaturesFor('a')).toBe(false)
    expect(await setAccountBeta('a', true, bridge)).toBe(true)
    expect(setBetaFeatures).toHaveBeenCalledWith(true)
    expect(betaFeaturesFor('a')).toBe(true)
    expect(betaEnrolmentFor('a')).toBe('idle')
    expect(betaIntentFor('a')).toBeUndefined()

    expect(await setAccountBeta('a', false, bridge)).toBe(true)
    expect(betaFeaturesFor('a')).toBe(false)
  })

  it('a refusal keeps the last confirmed value, re-reads /me, says so, and is not retried', async () => {
    const { bridge, betaFeatures } = platform(false, { failed: 'refused' })

    expect(await setAccountBeta('a', true, bridge)).toBe(false)
    expect(betaFeatures).toHaveBeenCalled()
    expect(betaFeaturesFor('a')).toBe(false)
    expect(betaEnrolmentFor('a')).toBe('failed')
    expect(betaIntentFor('a')).toBeUndefined()
  })

  it('a paused service or being offline keeps the choice for the next sign-in, which sends it again', async () => {
    const paused = platform(false, { failed: 'retry' })

    expect(await setAccountBeta('a', true, paused.bridge)).toBe(false)
    expect(betaEnrolmentFor('a')).toBe('failed')
    expect(betaIntentFor('a')).toBe(true)

    const offline = { ...paused.bridge, setBetaFeatures: vi.fn(async () => Promise.reject(new Error('offline'))) }
    expect(await setAccountBeta('a', true, offline)).toBe(false)
    expect(betaIntentFor('a')).toBe(true)

    // Next sign-in: the read lands, the pending choice is sent, and Team Space opens.
    const back = platform(false)
    reconcileAccountBeta('a', false, 'beta', back.bridge)
    await settled()
    expect(back.setBetaFeatures).toHaveBeenCalledWith(true)
    expect(betaFeaturesFor('a')).toBe(true)
    expect(betaIntentFor('a')).toBeUndefined()
  })

  it('at the first sign-in, a beta update channel chosen before this switch enrols the account once', async () => {
    const { bridge, setBetaFeatures } = platform(false)

    reconcileAccountBeta('a', false, 'beta', bridge)
    await settled()
    expect(setBetaFeatures).toHaveBeenCalledTimes(1)
    expect(betaFeaturesFor('a')).toBe(true)

    // Once: an opt-out made later elsewhere (the phone) is not undone by this Mac's channel.
    setBetaFeatures.mockClear()
    reconcileAccountBeta('a', false, 'beta', bridge)
    await Promise.resolve()
    expect(setBetaFeatures).not.toHaveBeenCalled()
  })

  it('an enrolled account or the latest channel needs no write at sign-in', async () => {
    const enrolled = platform(true)
    reconcileAccountBeta('a', true, 'latest', enrolled.bridge)
    reconcileAccountBeta('a', true, 'beta', enrolled.bridge)

    activateBetaFeaturesProfile('b')
    const stable = platform(false)
    reconcileAccountBeta('b', false, 'latest', stable.bridge)
    await Promise.resolve()
    expect(enrolled.setBetaFeatures).not.toHaveBeenCalled()
    expect(stable.setBetaFeatures).not.toHaveBeenCalled()
  })

  it('waits for the update channel when the read lands before it is known', async () => {
    const channels = atom<{ update: { channel: AtumUpdateChannel } } | null>(null)
    const { bridge, setBetaFeatures } = platform(false)

    reconcileAccountBetaOnRead('a', false, bridge, channels)
    expect(setBetaFeatures).not.toHaveBeenCalled()
    channels.set({ update: { channel: 'beta' } })
    await settled()
    expect(setBetaFeatures).toHaveBeenCalledWith(true)
    expect(betaFeaturesFor('a')).toBe(true)
  })

  it('a /me read overtaken by a Settings write does not undo the new value', async () => {
    let answer!: (value: boolean | null) => void
    const landed = vi.fn(() => () => {})

    readProfileBetaFeatures('a', () => new Promise<boolean | null>(resolve => (answer = resolve)), landed)
    await setAccountBeta('a', true, platform(false).bridge)
    answer(false)
    await Promise.resolve()
    await Promise.resolve()
    expect(betaFeaturesFor('a')).toBe(true)
    expect(landed).not.toHaveBeenCalled()

    // A read that lands normally goes on to the reconcile.
    readProfileBetaFeatures('a', async () => true, landed)
    await vi.waitFor(() => expect(landed).toHaveBeenCalledWith(true))
  })
})
