import type { AppDescriptor, AppLocalizedCopy } from '../../../shared/app-catalog'

const APP_BOT_DISCLOSURE_VERSION = 1
const APP_BOT_HISTORY_DISCLOSURE_VERSION = 2
const MOON_APP_ONBOARDING_DISCLOSURE_VERSION = 3
const ANDY_APP_ONBOARDING_DISCLOSURE_VERSION = 2

const LEGACY_CONTAINED_APP_ONBOARDING = [
  { app: 'moon', disclosure: MOON_APP_ONBOARDING_DISCLOSURE_VERSION, has_history: true },
  { app: 'andy', disclosure: ANDY_APP_ONBOARDING_DISCLOSURE_VERSION, has_history: false }
] as const

/** Lightweight, Zod-free mirror of `appLocalizedCopy` in `shared/app-catalog.ts` (parity-tested). */
export function appLocalizedCopy(copy: AppLocalizedCopy | null, locale: string, fallback = ''): string {
  return copy?.[locale] ?? copy?.en ?? fallback
}

/** Lightweight, Zod-free mirror of `appBotDisclosureVersion` in `shared/app-catalog.ts` (parity-tested). */
export function appBotDisclosureVersion(app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>): number {
  const contained = LEGACY_CONTAINED_APP_ONBOARDING.some(
    row =>
      app.app === row.app &&
      (app.has_history === true) === row.has_history &&
      app.bot?.disclosure_version === row.disclosure
  )

  if (contained) {
    return app.bot!.disclosure_version
  }

  return app.has_history ? APP_BOT_HISTORY_DISCLOSURE_VERSION : APP_BOT_DISCLOSURE_VERSION
}
