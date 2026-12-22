import { fillMacCopy, macPriorityCopy } from '@/app/settings/mac-priority-copy'
import { useI18n } from '@/i18n'

import type { WorkAgentPlans } from '../../shared/matrix-work'
import type { WorkRelaySelection } from '../../shared/matrix-work-relay'

import { executionDeviceRealName } from './execution-device-name'

/** An assistant pinned to one Mac never uses the saved Mac order. Draws nothing for one that is not pinned. */
export function MacPinNotice({ className, machines, selection }: {
  className?: string
  machines?: WorkAgentPlans['machines']
  selection: WorkRelaySelection | null
}) {
  const { locale } = useI18n()

  if (!selection?.deviceServiceId) {return null}
  const copy = macPriorityCopy(locale)
  const named = machines?.[selection.plan]?.find(machine => machine.id === selection.deviceServiceId)?.name
  const macName = named && executionDeviceRealName({ displayName: named })

  return (
    <p className={className} data-mac-priority-pin role="note">
      {macName ? fillMacCopy(copy.exclusive_pin_banner, { macName }) : copy.exclusive_pin_banner_unnamed}
    </p>
  )
}
