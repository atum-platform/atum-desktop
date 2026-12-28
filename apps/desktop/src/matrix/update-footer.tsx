import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { lazy, Suspense, useMemo } from 'react'

import { useI18n } from '@/i18n'

import { ATUM_LINKS } from './atum-links'
import { $matrixDesktopServices } from './desktop-services'
import { requestMatrixSettings } from './settings-requests'

const LazySidebarUpdatePill = lazy(() =>
  import('./updates/sidebar-pill').then(module => ({ default: module.SidebarUpdatePill }))
)

/** The feedback sheet: opened from the account menu or Settings, mounted once by the rail. */
export const $matrixFeedbackOpen = atom(false)

/** One native-authoritative update control at the rail foot. */
export function MatrixUpdateFooter() {
  const status = useStore($matrixDesktopServices)
  const { locale } = useI18n()
  const bridge = window.atumDesktopServices

  const actions = useMemo(() => bridge?.downloadUpdate ? {
    checkUpdates: bridge.checkUpdates, downloadUpdate: bridge.downloadUpdate, restart: bridge.restart,
    cancelRestart: bridge.cancelRestart
  } : null, [bridge])

  if (!status?.desktopUpdate || !actions) {return null}

  return (
    <Suspense fallback={null}>
      <LazySidebarUpdatePill
        bridge={actions}
        busy={status.busy}
        installFailureCause={status.installFailureCause}
        interrupts={status.interruptible}
        locale={locale}
        openAiPlans={() => requestMatrixSettings('aiPlans')}
        openReleaseHistory={() => void window.atumMatrix.openLink(ATUM_LINKS.download)}
        openWork={status.restartOpenWork}
        refusal={status.restartRefusal}
        securityBusy={status.securityBusy}
        state={status.desktopUpdate}
        workBridge={window.atumMatrix?.work}
      />
    </Suspense>
  )
}
