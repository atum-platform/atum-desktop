import {
  $betaEnrolment,
  applyBetaFeatures,
  betaChannelChecked,
  betaEnrolmentFor,
  betaIntentFor,
  markBetaChannelChecked,
  rememberBetaIntent
} from '@/store/beta-features'

import type { AtumUpdateChannel } from '../../shared/atum-update-flow'
import type { BetaFeaturesWrite } from '../../shared/beta-features'
import type { MatrixUiBridge } from '../../shared/matrix'

/**
 * The Settings Beta switch's account part (owner, 2026-12-01): one switch picks the beta update
 * channel and enrols this account in beta features (Team Space, hires, skill purchases). The
 * platform owns the account value (`PUT /account/beta`, platform `spec/account-beta-features.md`);
 * this module sends the person's choice, applies the answer to `$betaFeatures` at once so Team Space
 * and hiring switch on without a restart, and retries an unconfirmed choice at the next sign-in.
 */
export type BetaEnrolmentBridge = Pick<MatrixUiBridge, 'betaFeatures' | 'setBetaFeatures'>

let writes = 0

/** Bumped around every write: a `/me` read that started before or during one is stale. */
export function betaWriteEpoch(): number {
  return writes
}

function settle(profile: string, state: 'idle' | 'failed'): void {
  if ($betaEnrolment.get().profile === profile) {
    $betaEnrolment.set({ profile, state })
  }
}

/** Sends the choice and applies the platform's answer; true only when the account now matches. */
export async function setAccountBeta(profile: string, beta: boolean, bridge: BetaEnrolmentBridge): Promise<boolean> {
  if (!bridge.setBetaFeatures) {
    return false
  }

  writes += 1
  rememberBetaIntent(profile, beta)
  $betaEnrolment.set({ profile, state: 'saving' })

  let result: BetaFeaturesWrite

  try {
    result = await bridge.setBetaFeatures(beta)
  } catch {
    result = { failed: 'retry' }
  }

  writes += 1

  if ('betaFeatures' in result) {
    applyBetaFeatures(profile, result.betaFeatures)
    rememberBetaIntent(profile, undefined)
    settle(profile, result.betaFeatures === beta ? 'idle' : 'failed')

    return result.betaFeatures === beta
  }

  // A definitive refusal is not retried; anything else is, at the next sign-in or refresh.
  if (result.failed === 'refused') {
    rememberBetaIntent(profile, undefined)
  }

  // Spec: keep the last confirmed setting and refresh `/me` before showing a new value.
  try {
    applyBetaFeatures(profile, (await bridge.betaFeatures?.()) ?? null)
  } catch {
    /* Keep the last answer. */
  }

  settle(profile, 'failed')

  return false
}

/**
 * After a `/me` read at sign-in or refresh: send a choice the platform has not confirmed yet, once
 * per read. The first time a profile is seen with a known update channel, a beta channel chosen
 * before this switch enrolled accounts counts as choosing beta for the account too (the owner had
 * switched Beta on and expected Team Space). An enrolled account needs nothing here: the switch
 * shows on whenever the account is enrolled.
 */
export function reconcileAccountBeta(
  profile: string,
  granted: boolean,
  channel: AtumUpdateChannel | undefined,
  bridge: BetaEnrolmentBridge
): void {
  if (!bridge.setBetaFeatures || betaEnrolmentFor(profile) === 'saving') {
    return
  }

  let intent = betaIntentFor(profile)

  if (intent === undefined && channel && !betaChannelChecked(profile)) {
    markBetaChannelChecked(profile)
    intent = channel === 'beta' && !granted ? true : undefined
  }

  if (intent === undefined) {
    return
  }

  if (intent === granted) {
    rememberBetaIntent(profile, undefined)

    return
  }

  void setAccountBeta(profile, intent, bridge)
}

interface ChannelSource {
  get(): { update: { channel: AtumUpdateChannel } } | null
  listen(listener: (status: { update: { channel: AtumUpdateChannel } } | null) => void): () => void
}

/**
 * Reconciles now; when the update status has not arrived yet, the one channel look waits for it.
 * Returns the cleanup for the reading effect.
 */
export function reconcileAccountBetaOnRead(
  profile: string,
  granted: boolean,
  bridge: BetaEnrolmentBridge,
  channels: ChannelSource
): () => void {
  const status = channels.get()

  reconcileAccountBeta(profile, granted, status?.update.channel, bridge)

  if (status) {
    return () => {}
  }

  const unsubscribe = channels.listen(next => {
    if (next) {
      unsubscribe()
      reconcileAccountBeta(profile, granted, next.update.channel, bridge)
    }
  })

  return unsubscribe
}
