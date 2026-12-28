import { desktopLocaleFor } from '../../shared/desktop-locale'

import { DEFAULT_LOCALE, isSupportedLocaleValue, normalizeLocale } from './languages'
import type { Locale, Translations } from './types'

const LOADED: Partial<Record<Locale, Translations>> = {}
const IN_FLIGHT = new Map<Locale, Promise<Translations>>()

export function getLoadedTranslations(locale: Locale): Translations | undefined {
  return LOADED[locale]
}

export function loadLocaleTranslations(locale: Locale): Promise<Translations> {
  const existing = LOADED[locale]

  if (existing) {
    return Promise.resolve(existing)
  }

  const pending = IN_FLIGHT.get(locale)

  if (pending) {
    return pending
  }

  const load = ((): Promise<Translations> => {
    switch (locale) {
      case 'ja':
        return import('./ja').then(module => module.ja)
      case 'zh':
        return import('./zh').then(module => module.zh)
      case 'zh-hant':
        return import('./zh-hant').then(module => module.zhHant)
      case 'vi':
        return import('./vi').then(module => module.vi)
      case 'en':
      default:
        return import('./en').then(module => module.en)
    }
  })()
    .then(catalog => {
      LOADED[locale] = catalog

      return catalog
    })
    .finally(() => {
      IN_FLIGHT.delete(locale)
    })

  IN_FLIGHT.set(locale, load)

  return load
}

export function detectInitialLocale(): Locale {
  let stored: string | null = null

  try {
    stored = globalThis.localStorage?.getItem('io.atum.desktop.language') ?? null
  } catch {
    stored = null
  }

  const detected = stored ?? desktopLocaleFor(globalThis.navigator?.languages) ?? DEFAULT_LOCALE

  return normalizeLocale(detected)
}

const LAST_SPOKEN_KEY = 'io.atum.desktop.language.spoken'

/**
 * Notes the language the window is speaking, only so the next launch can load its catalog before the
 * first frame. An account's language lives with the account and is unknown until main answers; without
 * this note a Japanese or Chinese account opens in the fallback language and switches a moment later.
 * Never read to choose a language.
 */
export function rememberSpokenLocale(locale: Locale): void {
  try {
    if (globalThis.localStorage?.getItem(LAST_SPOKEN_KEY) !== locale) {
      globalThis.localStorage?.setItem(LAST_SPOKEN_KEY, locale)
    }
  } catch {
    // Storage is unavailable: the next launch loads the catalog when it learns the language.
  }
}

/** The catalogs worth having before the first frame: the signed-out language and the one last spoken. */
export function localesToPreload(): Locale[] {
  const locales = [detectInitialLocale()]

  try {
    // A pending first sign-in belongs to the account, not the signed-out picker.
    for (const key of ['io.atum.desktop.language.first', LAST_SPOKEN_KEY]) {
      const spoken = globalThis.localStorage?.getItem(key)
      if (isSupportedLocaleValue(spoken) && !locales.includes(normalizeLocale(spoken))) {
        locales.push(normalizeLocale(spoken))
      }
    }
  } catch {
    // Storage is unavailable.
  }

  return locales
}

export function registerTranslationsForTest(catalogs: Partial<Record<Locale, Translations>>): void {
  Object.assign(LOADED, catalogs)
}

export function resetLoadedTranslationsForTest(locales?: readonly Locale[]): void {
  if (locales) {
    for (const locale of locales) {
      delete LOADED[locale]
      IN_FLIGHT.delete(locale)
    }

    return
  }

  for (const locale of Object.keys(LOADED) as Locale[]) {
    if (locale !== 'en') {
      delete LOADED[locale]
      IN_FLIGHT.delete(locale)
    }
  }
}
