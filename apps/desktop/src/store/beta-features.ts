import { atom } from 'nanostores'

/**
 * Beta features for the active signed-in profile (shared/beta-features.ts): Team Space, hires and
 * skill purchases. Presentation only; the platform still decides every request.
 *
 * Unknown is "not beta". A read that fails keeps the profile's last answer, so a beta account is
 * not greyed out by one missed read once the platform has named it.
 */
export interface BetaFeaturesProjection {
  profile: string | null
  granted: boolean
}

interface BetaStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const STORAGE_PREFIX = 'hermes.desktop.atum.beta.profile.v1:'

export const $betaFeatures = atom<BetaFeaturesProjection>({ profile: null, granted: false })
let storage: BetaStorage | undefined

function browserStorage(): BetaStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

export function activateBetaFeaturesProfile(profile: string | null, cache = browserStorage()): void {
  if ($betaFeatures.get().profile === profile) {
    return
  }

  storage = cache
  let granted = false

  if (profile) {
    try {
      granted = storage?.getItem(STORAGE_PREFIX + encodeURIComponent(profile)) === 'true'
    } catch {
      /* No cache: not beta until the platform says so. */
    }
  }

  $betaFeatures.set({ profile, granted })
}

/** A late answer for another profile, or one that could not be read (null), changes nothing. */
export function applyBetaFeatures(profile: string, granted: boolean | null): boolean {
  const current = $betaFeatures.get()

  if (current.profile !== profile || typeof granted !== 'boolean') {
    return false
  }

  if (current.granted !== granted) {
    $betaFeatures.set({ profile, granted })
  }

  try {
    storage?.setItem(STORAGE_PREFIX + encodeURIComponent(profile), String(granted))
  } catch {
    /* Keep the in-memory answer when persistence is unavailable. */
  }

  return true
}

export function betaFeaturesFor(profile: string | null, projection = $betaFeatures.get()): boolean {
  return Boolean(profile) && projection.profile === profile && projection.granted
}

/**
 * The Settings Beta switch's account write for the active profile (src/matrix/beta-enrolment.ts).
 * `failed` stays until the next write, so the switch says honestly that the account part did not
 * take, and never spins.
 */
export interface BetaEnrolmentState {
  profile: string | null
  state: 'idle' | 'saving' | 'failed'
}

export const $betaEnrolment = atom<BetaEnrolmentState>({ profile: null, state: 'idle' })

export function betaEnrolmentFor(profile: string | null, enrolment = $betaEnrolment.get()): BetaEnrolmentState['state'] {
  return profile && enrolment.profile === profile ? enrolment.state : 'idle'
}

const INTENT_PREFIX = 'hermes.desktop.atum.beta.intent.v1:'
const CHANNEL_CHECKED_PREFIX = 'hermes.desktop.atum.beta.channel-checked.v1:'

function stored(prefix: string, profile: string): string | null {
  try {
    return (storage ?? browserStorage())?.getItem(prefix + encodeURIComponent(profile)) ?? null
  } catch {
    return null
  }
}

function store(prefix: string, profile: string, value: string): void {
  try {
    ;(storage ?? browserStorage())?.setItem(prefix + encodeURIComponent(profile), value)
  } catch {
    /* Without persistence the intent lasts this run only. */
  }
}

/** The account value the person last chose that the platform has not confirmed yet, if any. */
export function betaIntentFor(profile: string): boolean | undefined {
  const value = stored(INTENT_PREFIX, profile)

  return value === 'true' ? true : value === 'false' ? false : undefined
}

/** `undefined` clears it: confirmed, or refused for good. */
export function rememberBetaIntent(profile: string, beta: boolean | undefined): void {
  store(INTENT_PREFIX, profile, beta === undefined ? '' : String(beta))
}

/** Whether this profile's one look at a beta update channel chosen before the switch enrolled
 * accounts has happened (beta-enrolment.ts reconcileAccountBeta). */
export function betaChannelChecked(profile: string): boolean {
  return stored(CHANNEL_CHECKED_PREFIX, profile) === 'true'
}

export function markBetaChannelChecked(profile: string): void {
  store(CHANNEL_CHECKED_PREFIX, profile, 'true')
}
