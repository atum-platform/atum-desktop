import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, desktopLocaleFor, isDesktopLocale } from '../../shared/desktop-locale'

export type FirstLanguage = Extract<DesktopLocale, 'en' | 'vi'>

/** The window's language at an install's first sign-in, until it is written to the account the
 * person signs in to (language.tsx). Separate from the signed-out window language
 * (`io.atum.desktop.language`), which never seeds an account by itself. */
const PENDING_KEY = 'io.atum.desktop.language.first'
/** Set once an install's first sign-in has started or an existing signed-in session was observed
 * (reuses the first-launch story's marker so upgraded installs never seed an account again). */
const SEEDED_KEY = 'io.atum.welcome.played'

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** The language as English or Tiếng Việt: itself when it is one of the two; English for another
 * language Atum speaks; Atum's default (Vietnamese) otherwise. */
export function firstLanguageFor(languages: readonly string[] | undefined): FirstLanguage {
  const system = desktopLocaleFor(languages)

  if (system === 'en' || system === 'vi') {
    return system
  }

  return system ? 'en' : DEFAULT_DESKTOP_LOCALE === 'en' ? 'en' : 'vi'
}

export function pendingFirstLanguage(storage?: Pick<Storage, 'getItem'>): DesktopLocale | undefined {
  try {
    const store = storage ?? defaultStorage()
    const value = store?.getItem(PENDING_KEY)

    return isDesktopLocale(value) ? value : undefined
  } catch {
    return undefined
  }
}

/** Marks this install as having an existing account so a later sign-out/sign-in never seeds. */
export function markInstallSeeded(storage?: Pick<Storage, 'setItem'>) {
  try {
    const store = storage ?? defaultStorage()
    store?.setItem(SEEDED_KEY, '1')
  } catch {
    // Unwritable storage already prevents seeding on sign-in.
  }
}

/**
 * The language a sign-in carries. An install's first sign-in (and a retry of it) takes the
 * window's supported desktop locale as it stands — matching the Mac's language or any footer
 * switcher selection — and keeps it until the account takes it (only if the account has no saved
 * language). Any later sign-in on this install carries nothing. Unreadable storage carries nothing.
 */
export function firstSignInLanguage(
  windowLocale: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): DesktopLocale | undefined {
  try {
    const store = storage ?? defaultStorage()

    if (!store || (store.getItem(SEEDED_KEY) === '1' && store.getItem(PENDING_KEY) === null)) {
      return undefined
    }

    const language: DesktopLocale = isDesktopLocale(windowLocale) ? windowLocale : DEFAULT_DESKTOP_LOCALE
    store.setItem(PENDING_KEY, language)
    store.setItem(SEEDED_KEY, '1')

    return language
  } catch {
    return undefined
  }
}

export function forgetFirstLanguage(storage?: Pick<Storage, 'removeItem'>) {
  try {
    const store = storage ?? defaultStorage()
    store?.removeItem(PENDING_KEY)
  } catch {
    // Writing it once more is harmless.
  }
}
