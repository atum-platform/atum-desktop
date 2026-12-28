import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import type { HermesConfigRecord } from '@/types/hermes'

import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  isSupportedLocaleValue,
  localeConfigValue,
  normalizeLocale
} from './languages'
import { getLoadedTranslations, loadLocaleTranslations } from './loader'
import { setRuntimeI18nLocale } from './runtime'
import type { Locale, Translations } from './types'

export { LOCALE_META } from './languages'

export interface I18nConfigClient {
  getConfig: () => Promise<HermesConfigRecord>
  saveConfig: (config: HermesConfigRecord) => Promise<{ ok: boolean }>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function getConfigDisplayLanguage(config: HermesConfigRecord): unknown {
  return isRecord(config.display) ? config.display.language : undefined
}

export function withConfigDisplayLanguage(config: HermesConfigRecord, locale: Locale): HermesConfigRecord {
  const display = isRecord(config.display) ? config.display : {}

  return {
    ...config,
    display: {
      ...display,
      language: localeConfigValue(locale)
    }
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export interface I18nContextValue {
  configLoadError: Error | null
  hasConfiguredLocale: boolean
  isLoadingConfig: boolean
  isSavingLocale: boolean
  locale: Locale
  /** Apply an already-authoritative locale without writing profile config. */
  applyLocale: (next: Locale) => void
  saveError: Error | null
  setLocale: (next: Locale) => Promise<void>
  t: Translations
}

const I18nContext = createContext<I18nContextValue | null>(null)

function fallbackI18nContextValue(): I18nContextValue {
  // The mounted app always owns an I18nProvider. Reading the fallback catalog lazily here keeps
  // `en.ts` out of eager module evaluation while preserving isolated renders and tests.
  return {
    configLoadError: null,
    hasConfiguredLocale: false,
    isLoadingConfig: false,
    isSavingLocale: false,
    locale: FALLBACK_LOCALE,
    applyLocale: () => {},
    saveError: null,
    setLocale: async () => {},
    t: getLoadedTranslations(FALLBACK_LOCALE)!
  }
}

export interface I18nProviderProps {
  children: ReactNode
  configClient?: I18nConfigClient | null
  initialLocale?: unknown
}

export function I18nProvider({ children, configClient = null, initialLocale }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => normalizeLocale(initialLocale))
  const [retainedCatalog, setRetainedCatalog] = useState<Translations | undefined>(
    () => getLoadedTranslations(normalizeLocale(initialLocale)) ?? getLoadedTranslations(FALLBACK_LOCALE)
  )
  // The sync adapter mounts beneath this provider. Start in loading state so
  // it cannot seed/reset language before the existing config value arrives.
  const [isLoadingConfig, setIsLoadingConfig] = useState(() => Boolean(configClient))
  const [hasConfiguredLocale, setHasConfiguredLocale] = useState(false)
  const [isSavingLocale, setIsSavingLocale] = useState(false)
  const [configLoadError, setConfigLoadError] = useState<Error | null>(null)
  const [saveError, setSaveError] = useState<Error | null>(null)
  const transitionSeqRef = useRef(0)

  const loadedCatalog = getLoadedTranslations(locale)

  useEffect(() => {
    if (loadedCatalog) {
      setRetainedCatalog(previous => (previous === loadedCatalog ? previous : loadedCatalog))

      return
    }

    let cancelled = false

    void loadLocaleTranslations(locale)
      .then(catalog => {
        if (!cancelled) {
          setRetainedCatalog(catalog)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [loadedCatalog, locale])

  useEffect(() => {
    setRuntimeI18nLocale(locale)
    document.documentElement.lang = locale
  }, [locale])

  useEffect(() => {
    if (!configClient) {
      return
    }

    let cancelled = false
    const seq = ++transitionSeqRef.current

    setIsLoadingConfig(true)
    setConfigLoadError(null)

    configClient
      .getConfig()
      .then(async config => {
        const configured = getConfigDisplayLanguage(config)
        const next = normalizeLocale(configured)

        if (!getLoadedTranslations(next)) {
          await loadLocaleTranslations(next).catch(() => {})
        }

        if (!cancelled && transitionSeqRef.current === seq) {
          setHasConfiguredLocale(isSupportedLocaleValue(configured))
          setLocaleState(next)
          void window.hermesDesktop?.setLocale?.(next)
        }
      })
      .catch(error => {
        if (!cancelled && transitionSeqRef.current === seq) {
          setHasConfiguredLocale(false)
          setConfigLoadError(toError(error))
          setLocaleState(DEFAULT_LOCALE)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingConfig(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [configClient, initialLocale])

  const setLocale = useCallback(
    async (next: Locale) => {
      // Roll back to this render's visible locale. An effect-maintained ref
      // can still hold the startup default when a newly loaded locale paints.
      const previousLocale = locale
      const seq = ++transitionSeqRef.current

      setSaveError(null)

      if (!getLoadedTranslations(next)) {
        await loadLocaleTranslations(next).catch(() => {})
      }

      if (transitionSeqRef.current !== seq) {
        return
      }

      setLocaleState(next)

      if (!configClient) {
        return
      }

      setIsSavingLocale(true)

      try {
        const latestConfig = await configClient.getConfig()

        if (transitionSeqRef.current !== seq) {
          return
        }

        const result = await configClient.saveConfig(withConfigDisplayLanguage(latestConfig, next))

        if (!result.ok) {
          throw new Error('Failed to save language')
        }

        if (transitionSeqRef.current !== seq) {
          return
        }

        await window.hermesDesktop?.setLocale?.(next)
      } catch (error) {
        if (transitionSeqRef.current !== seq) {
          return
        }

        const nextError = toError(error)

        setLocaleState(previousLocale)
        setSaveError(nextError)

        throw nextError
      } finally {
        if (transitionSeqRef.current === seq) {
          setIsSavingLocale(false)
        }
      }
    },
    [configClient, locale]
  )

  // Account preference sync has already resolved authority in the main
  // process. It needs the same React-owned locale transition as the picker,
  // but must not re-save a cloud value into this machine's profile config.
  const applyLocale = useCallback((next: Locale) => {
    transitionSeqRef.current += 1
    setSaveError(null)
    setIsSavingLocale(false)
    setLocaleState(normalizeLocale(next))
  }, [])

  const t = loadedCatalog ?? retainedCatalog

  const value = useMemo<I18nContextValue | null>(
    () =>
      t
        ? {
            configLoadError,
            hasConfiguredLocale,
            isLoadingConfig,
            isSavingLocale,
            locale,
            applyLocale,
            saveError,
            setLocale,
            t
          }
        : null,
    [applyLocale, configLoadError, hasConfiguredLocale, isLoadingConfig, isSavingLocale, locale, saveError, setLocale, t]
  )

  if (!value) {
    return null
  }

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? fallbackI18nContextValue()
}
