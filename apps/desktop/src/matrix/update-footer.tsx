import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { lazy, Suspense, useMemo } from 'react'

import { useProviderUpdates } from '@/app/connections/provider-updates-store'
import { useI18n } from '@/i18n'

import { providerUpdatesPillState } from '../../shared/matrix-provider-updates'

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
  // Background AI plan updates fold into this same pill; there is no second update control (REQ-PROVIDER-AUTO-UPDATE-01).
  const providerUpdates = useProviderUpdates(window.atumMatrix?.work)
  const plans = providerUpdatesPillState(providerUpdates)
  const plansQueued = Boolean(providerUpdates?.plans.some(each =>
    each.state === 'available' || each.state === 'failed' || each.state === 'updating' || each.state === 'waiting_for_turn'))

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
        plans={plans}
        plansQueued={plansQueued}
        refusal={status.restartRefusal}
        securityBusy={status.securityBusy}
        state={status.desktopUpdate}
      />
    </Suspense>
  )
}
