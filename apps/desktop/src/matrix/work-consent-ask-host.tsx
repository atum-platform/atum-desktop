import type { WorkConsentAskRoomContext } from '../../shared/matrix-work-consent-ask'

import { useWorkConsentAsk, type WorkConsentAskMessage } from './work-consent-ask'
import { WorkConsentCard } from './work-consent-card'

export interface WorkConsentAskHostProps {
  room: WorkConsentAskRoomContext | null | undefined
  ownerUserId?: string
  assistantUserId: string | undefined
  messages: readonly WorkConsentAskMessage[]
}

export function WorkConsentAskHost({ room, ownerUserId, assistantUserId, messages }: WorkConsentAskHostProps) {
  const workConsentAsk = useWorkConsentAsk({ room, ownerUserId, assistantUserId, messages })

  if (!workConsentAsk.asking || !workConsentAsk.ask) {
    return null
  }

  return (
    <WorkConsentCard
      ask={workConsentAsk.ask}
      error={workConsentAsk.error}
      onAllow={() => void workConsentAsk.allow()}
      onDismiss={workConsentAsk.dismiss}
      phase={workConsentAsk.phase}
    />
  )
}
