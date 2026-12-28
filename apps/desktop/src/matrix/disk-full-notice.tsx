import type { Locale } from '@/i18n'
import { AlertTriangle } from '@/lib/icons'

import { diskFullCopy } from './disk-full-copy'

export function MatrixDiskFullComposerNotice({ locale }: { locale: Locale }) {
  const deviceHealth = diskFullCopy[locale]

  return (
    <div className="ak-notice ak-notice--warn mb-(--ak-s2) rounded-(--ak-r-xl)" data-matrix-composer-notice="disk-full" role="status">
      <AlertTriangle aria-hidden className="ak-icon" />
      <span className="ak-notice-main">
        <span className="flex items-center gap-(--ak-s2)">
          <span className="ak-notice-title min-w-0 flex-1">{deviceHealth.diskFullTitle}</span>
          {window.atumMatrix.openStorageSettings && (
            <span className="ak-notice-actions">
              <button className="ak-btn ak-btn--sm" onClick={() => void window.atumMatrix.openStorageSettings?.().catch(() => {})} type="button">{deviceHealth.openStorage}</button>
            </span>
          )}
        </span>
        <span className="ak-notice-body">{deviceHealth.diskFullBody}</span>
      </span>
    </div>
  )
}

export function MatrixDiskFullHelp({ locale }: { locale: Locale }) {
  return <>{diskFullCopy[locale].diskFullHelp}</>
}
