import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, desktopLocaleFor, isDesktopLocale } from '../../shared/desktop-locale'

export type FirstLanguage = Extract<DesktopLocale, 'en' | 'vi'>

/** The window's language at an install's first sign-in, until it is written to the account the
 * person signs in to (language.tsx). Separate from the signed-out window language
 * (`io.atum.desktop.language`), which never seeds an account by itself. */
const PENDING_KEY = 'io.atum.desktop.language.first'
/** Set once an install's first sign-in has started (it was the first-launch story's marker, so
 * installs that played the story never seed an account again). */
const SEEDED_KEY = 'io.atum.welcome.played'

/** The language as English or Tiếng Việt: itself when it is one of the two; English for another
 * language Atum speaks; Atum's default (Vietnamese) otherwise. */
export function firstLanguageFor(languages: readonly string[] | undefined): FirstLanguage {
  const system = desktopLocaleFor(languages)

  if (system === 'en' || system === 'vi') {
    return system
  }

  return system ? 'en' : DEFAULT_DESKTOP_LOCALE === 'en' ? 'en' : 'vi'
}

export function pendingFirstLanguage(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage
): DesktopLocale | undefined {
  try {
    const value = storage?.getItem(PENDING_KEY)

    return isDesktopLocale(value) ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * The language a sign-in carries. An install's first sign-in (and a retry of it) takes the
 * window's language as it stands, the Mac's language unless the footer switcher changed it,
 * and keeps it until the account takes it. Any later sign-in on this install carries nothing,
 * so an account that already has a language keeps it. Unreadable storage carries nothing.
 */
export function firstSignInLanguage(
  windowLocale: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage
): FirstLanguage | undefined {
  try {
    if (!storage || (storage.getItem(SEEDED_KEY) === '1' && storage.getItem(PENDING_KEY) === null)) {
      return undefined
    }

    const language = firstLanguageFor([windowLocale])
    storage.setItem(PENDING_KEY, language)
    storage.setItem(SEEDED_KEY, '1')

    return language
  } catch {
    return undefined
  }
}

export function forgetFirstLanguage(storage: Pick<Storage, 'removeItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(PENDING_KEY)
  } catch {
    // Writing it once more is harmless.
  }
}
