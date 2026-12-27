import { desktopLocaleFor } from '../../shared/desktop-locale'

import { en } from './en'
import { DEFAULT_LOCALE, normalizeLocale } from './languages'
import type { Locale, Translations } from './types'
import { vi } from './vi'

const LOADED: Partial<Record<Locale, Translations>> = { en, vi }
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
        return Promise.resolve(vi)
      case 'en':
      default:
        return Promise.resolve(en)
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
    stored =
      globalThis.localStorage?.getItem('io.atum.desktop.language.first') ??
      globalThis.localStorage?.getItem('io.atum.desktop.language') ??
      null
  } catch {
    stored = null
  }

  const detected = stored ?? desktopLocaleFor(globalThis.navigator?.languages) ?? DEFAULT_LOCALE

  return normalizeLocale(detected)
}

export function preloadInitialLocale(): Promise<void> {
  const locale = detectInitialLocale()

  if (LOADED[locale]) {
    return Promise.resolve()
  }

  return loadLocaleTranslations(locale).then(
    () => undefined,
    () => undefined
  )
}

export function registerTranslationsForTest(catalogs: Partial<Record<Locale, Translations>>): void {
  Object.assign(LOADED, catalogs)
}
