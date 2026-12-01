/**
 * Beta features: Team Space, hires and skill purchases (owner, 2026-11-25). Everyone else sees
 * them as "Coming soon" until they work well; beta accounts (the owner, test accounts) keep them.
 *
 * This is the one reader of that fact. The platform names it on the signed-in account's `/me`
 * answer as `betaFeatures: true`; anything else (absent, false, malformed, an older Shell) is
 * "not beta". Presentation only: the platform still decides every request.
 */
export function readBetaFeatures(me: unknown): boolean {
  return Boolean(me) && typeof me === 'object' && (me as { betaFeatures?: unknown }).betaFeatures === true
}

/**
 * The answer to the Settings Beta switch's account write (`PUT /account/beta`, platform spec
 * `spec/account-beta-features.md`): the platform's confirmed setting, or why it is unchanged.
 * `refused` is a definitive no (invalid input or a refused identity); `retry` covers a paused
 * self-service, an undetermined result, a lapsed sign-in and being offline, so the client tries
 * again at the next sign-in or refresh.
 */
export type BetaFeaturesWrite = { betaFeatures: boolean } | { failed: 'refused' | 'retry' }

/** The platform's PUT answer: exactly one boolean `betaFeatures`, nothing else counts. */
export function readBetaFeaturesWrite(value: unknown): boolean | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const betaFeatures = (value as { betaFeatures?: unknown }).betaFeatures

  return typeof betaFeatures === 'boolean' ? betaFeatures : null
}
