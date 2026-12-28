import { useI18n } from '@/i18n'

import type { MatrixRoom } from '../../../shared/matrix'
import { matrixTeamSpaceCopy } from '../../../shared/matrix-team-space-copy'

import { ChannelIntroFor } from './channel-intro'

export function CompanyChannelEmptyState({
  accountKey,
  assistant,
  assistantEnabled,
  onAsk,
  room
}: {
  accountKey: string
  assistant: string
  assistantEnabled: boolean
  onAsk(prompt: string): void
  room: MatrixRoom
}) {
  const copy = matrixTeamSpaceCopy(useI18n().locale)

  return (
    <div className="row-start-2 min-w-0" data-matrix-company-channel-empty>
      <ChannelIntroFor
        accountKey={accountKey}
        emphasis
        extra={
          assistantEnabled ? (
            <button className="ak-btn ak-btn--sm" onClick={() => onAsk(copy.welcomePrompt(assistant))} type="button">
              {copy.askAssistant}
            </button>
          ) : undefined
        }
        placeholderName={room.name.replace(/^#/, '')}
        room={room}
      />
    </div>
  )
}
