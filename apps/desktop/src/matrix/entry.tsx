import '../styles.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { ErrorBoundary } from '@/components/error-boundary'
import { I18nProvider } from '@/i18n'
import { getLoadedTranslations, loadLocaleTranslations, localesToPreload } from '@/i18n/loader'

import { MatrixApp } from './app'
import { applyMatrixMaterial } from './appearance'
import { MatrixCrashFallback } from './crash-fallback'
import { installMatrixDiagnostics, MatrixDesktopServicesBootstrap, reportMatrixRendererError } from './desktop-services'
import { MatrixLoginStartupMention } from './login-startup-settings'

function mountMatrixApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider configClient={null}>
        <ErrorBoundary
          fallback={({ reset }) => <MatrixCrashFallback reset={reset} />}
          label="matrix"
          onError={reportMatrixRendererError}
        >
          <MatrixApp>
            <MatrixDesktopServicesBootstrap />
            <MatrixLoginStartupMention />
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
  void Promise.all(missing.map(locale => loadLocaleTranslations(locale).catch(() => {}))).finally(mountMatrixApp)
}
