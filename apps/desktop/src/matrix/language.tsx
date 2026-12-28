import { lazy, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'

import { NoticeBand } from '@/components/ui/error-state'
import { I18nProvider, useI18n } from '@/i18n'
import { getConfigDisplayLanguage, type I18nConfigClient } from '@/i18n/context'
import { DEFAULT_LOCALE, isSupportedLocaleValue, normalizeLocale } from '@/i18n/languages'
import { detectInitialLocale, rememberSpokenLocale } from '@/i18n/loader'

import { desktopLocaleFor } from '../../shared/desktop-locale'
import type { MatrixSnapshot } from '../../shared/matrix'

import { useMatrixDisplaySetting } from './display-setting-hook'
import { forgetFirstLanguage, markInstallSeeded, pendingFirstLanguage } from './first-language'

const LazyLanguageSwitcher = lazy(() =>
  import('@/components/language-switcher').then(module => ({ default: module.LanguageSwitcher }))
)

function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/**
 * Signed-out presentation only. Never seed an account from this unowned global key by itself
 * (only an install's first sign-in carries the window's language: first-language.ts). Until
 * someone picks a language here, sign-in speaks the system's language where Atum speaks it
 * (Vietnamese otherwise).
 */
export function matrixLanguageConfig(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  languages: readonly string[] | undefined = globalThis.navigator?.languages
): I18nConfigClient {
  const key = 'io.atum.desktop.language'

  return {
    async getConfig() {
      return { display: { language: storage?.getItem(key) ?? desktopLocaleFor(languages) ?? null } }
    },
    async saveConfig(config) {
      const language = getConfigDisplayLanguage(config)

      if (!isSupportedLocaleValue(language)) {
        throw new Error('matrix_language_invalid')
      }

      if (!storage) {
        throw new Error('matrix_language_unavailable')
      }

      storage.setItem(key, normalizeLocale(language))

      return { ok: true }
    }
  }
}

const quietControl =
  '-me-2 h-7 min-w-0 border-transparent bg-transparent px-2 text-(--atum-ink-faint) shadow-none hover:bg-(--atum-hover) hover:text-(--atum-ink)'

/** A setting's value at the end of its row (Settings › General): normal ink, not a hint. */
const rowControl =
  '-me-2 h-7 min-w-0 border-transparent bg-transparent px-2 text-(--atum-ink) shadow-none hover:bg-(--atum-hover)'

/** One i18n scope per human/device: old optimistic config writes cannot roll back a new account. */
export function MatrixLanguageProvider({ snapshot, children }: { snapshot: MatrixSnapshot; children: ReactNode }) {
  const signedOutConfig = useMemo(() => matrixLanguageConfig(safeLocalStorage()), [])
  const identityKey = snapshot.identity ? JSON.stringify(snapshot.identity) : undefined
  const prevIdentityKeyRef = useRef<string | undefined>(identityKey)
  const first = useMemo(() => {
    // Switching accounts or signing out before the prior account reached `ready` must never
    // carry a pending first-sign-in seed into a different account.
    if (prevIdentityKeyRef.current && prevIdentityKeyRef.current !== identityKey) {
      forgetFirstLanguage()
    }

    return identityKey ? pendingFirstLanguage() : undefined
  }, [identityKey])

  useEffect(() => {
    const prev = prevIdentityKeyRef.current
    prevIdentityKeyRef.current = identityKey

    if (prev && prev !== identityKey) {
      forgetFirstLanguage()
    }

    if (identityKey && !pendingFirstLanguage()) {
      // Any active signed-in session with no pending seed belongs to an existing install:
      // mark it seeded so a future sign-out and sign-in never treats the install as fresh.
      markInstallSeeded()
    }
  }, [identityKey])

  return (
    <I18nProvider
      configClient={snapshot.identity ? null : signedOutConfig}
      initialLocale={snapshot.identity ? first ?? snapshot.displayPreferences?.language?.value : detectInitialLocale()}
      key={identityKey}
    >
      {snapshot.identity && <MatrixLanguageProjection initialFirst={first} snapshot={snapshot} />}
      {snapshot.identity && <SpokenLanguageNote />}
      {children}
    </I18nProvider>
  )
}

/** Notes the signed-in language so the next launch has its catalog before the first frame. Signed
 * out, the window's own language is already known at launch. */
function SpokenLanguageNote() {
  const { locale } = useI18n()

  useEffect(() => rememberSpokenLocale(locale), [locale])

  return null
}

function MatrixLanguageProjection({ initialFirst, snapshot }: { initialFirst: ReturnType<typeof pendingFirstLanguage>; snapshot: MatrixSnapshot }) {
  const { applyLocale } = useI18n()
  // The language an install's first sign-in carried (first-language.ts) speaks from the first
  // signed-in frame, and is written to the account once it can take it: the app, the account
  // and the assistants then all use it. Only that one sign-in, once, seeds an account.
  const [first, setFirst] = useState(initialFirst)
  const saved = snapshot.displayPreferences?.language
  const language = first ?? saved?.value ?? DEFAULT_LOCALE
  const identity = snapshot.identity
  const written = useRef(false)

  useEffect(() => applyLocale(language), [applyLocale, language])

  useEffect(() => {
    if (!first) {
      return
    }

    // The account speaks it now: the window follows the account again.
    if (saved?.value === first) {
      forgetFirstLanguage()
      setFirst(undefined)

      return
    }

    if (!identity || !saved?.writable || snapshot.state !== 'ready' || written.current) {
      return
    }

    written.current = true
    void window.atumMatrix
      .command({ kind: 'displayPreference', identity, field: 'language', value: first, onlyIfUnset: true })
      .then(
        () => forgetFirstLanguage(),
        () => {
          // Account already had a saved preference (`matrix_display_preference_preserved`) or write
          // failed: drop the pending seed so the window immediately follows the account's value.
          forgetFirstLanguage()
          setFirst(undefined)
        }
      )
  }, [first, identity, saved?.value, saved?.writable, snapshot.state])

  return null
}

function AccountLanguageSettings({ snapshot, quiet }: { snapshot: MatrixSnapshot; quiet: boolean }) {
  const { change, disabled, readonly, notice, copy } = useMatrixDisplaySetting(snapshot, 'language')

  return (
    <div className={quiet ? undefined : 'py-2'} data-matrix-language-settings>
      <Suspense fallback={<span aria-hidden className="inline-block h-7 w-24" />}>
        <LazyLanguageSwitcher
          className={quiet ? `ak-select ${rowControl}` : undefined}
          disabled={disabled}
          onChange={change}
          showIcon={!quiet}
        />
      </Suspense>
      {(notice || readonly) && (
        <NoticeBand role="status" tone="notice">
          {notice ? copy[notice] : copy.readonly}
        </NoticeBand>
      )}
    </div>
  )
}

export function MatrixLanguageSettings({ quiet = false, snapshot }: { quiet?: boolean; snapshot?: MatrixSnapshot }) {
  return snapshot?.identity ? (
    <AccountLanguageSettings key={JSON.stringify(snapshot.identity)} quiet={quiet} snapshot={snapshot} />
  ) : (
    <SignedOutLanguageSettings quiet={quiet} />
  )
}

function SignedOutLanguageSettings({ quiet }: { quiet: boolean }) {
  const { configLoadError, isLoadingConfig, saveError, t } = useI18n()

  return (
    <div className={quiet ? undefined : 'py-2'} data-matrix-language-settings>
      {!isLoadingConfig && (
        <Suspense fallback={<span aria-hidden className="inline-block h-7 w-24" />}>
          <LazyLanguageSwitcher
            className={
              // Quiet: a text-weight control at the end of a row (sign-in, Settings), not a field.
              quiet ? `ak-select ${quietControl}` : undefined
            }
            showIcon={!quiet}
          />
        </Suspense>
      )}
      {(configLoadError || saveError) && (
        <NoticeBand role="status" tone="notice">
          {saveError ? t.language.saveError : t.matrixShell.languageLoadFailed}
        </NoticeBand>
      )}
    </div>
  )
}
