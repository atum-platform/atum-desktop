import '../styles.css'

import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'

import { ErrorBoundary } from '@/components/error-boundary'
import { I18nProvider } from '@/i18n'
import { detectInitialLocale, getLoadedTranslations, loadLocaleTranslations, localesToPreload } from '@/i18n/loader'

import { MatrixApp } from './app'
import { applyMatrixMaterial } from './appearance'
import { MatrixCrashFallback } from './crash-fallback'
import { installMatrixDiagnostics, MatrixDesktopServicesBootstrap, reportMatrixRendererError } from './desktop-services'

const LazyMatrixLoginStartupMention = lazy(() =>
  import('./login-startup-settings').then(module => ({ default: module.MatrixLoginStartupMention }))
)

function mountMatrixApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider configClient={null} initialLocale={detectInitialLocale()}>
        <ErrorBoundary
          fallback={({ reset }) => <MatrixCrashFallback reset={reset} />}
          label="matrix"
          onError={reportMatrixRendererError}
        >
          <MatrixApp>
            <MatrixDesktopServicesBootstrap />
            {window.atumLoginStartup && (
              <Suspense fallback={null}>
                <LazyMatrixLoginStartupMention />
              </Suspense>
            )}
          </MatrixApp>
        </ErrorBoundary>
      </I18nProvider>
    </StrictMode>
  )
}

// No legacy main.tsx, messaging composition, reporting or account synchronizer.
applyMatrixMaterial()
installMatrixDiagnostics()

const missing = localesToPreload().filter(locale => !getLoadedTranslations(locale))

if (missing.length === 0) {
  mountMatrixApp()
} else {
  void Promise.all(missing.map(locale => loadLocaleTranslations(locale).catch(() => {})))
    .then(() => {
      const initial = detectInitialLocale()

      if (!getLoadedTranslations(initial) && !getLoadedTranslations('en')) {
        return loadLocaleTranslations('en').catch(() => {})
      }
    })
    .finally(mountMatrixApp)
}
