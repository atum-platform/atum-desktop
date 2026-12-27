import { useI18n } from '@/i18n'

import { type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import type { MatrixAgentView, MatrixSnapshot } from '../../../shared/matrix'
import { matrixRosterAgentName } from '../roster-model'
import { runMatrixCommand } from '../text-document-actions'

import { AppCard } from './app-card'
import { AssistantCard, AssistantCardSheet, openAssistantChat } from './assistant-card'
import { useAssistantCardCopy } from './copy'
import { type AssistantCardTarget, closeAssistantCard } from './store'

export function AssistantCardModal({
  agent,
  app,
  compact,
  openChat,
  snapshot,
  target
}: {
  agent?: MatrixAgentView
  app?: AppDescriptor
  compact: boolean
  openChat?: ((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null
  snapshot: MatrixSnapshot
  target: AssistantCardTarget | null
}) {
  const copy = useAssistantCardCopy()
  const { locale, t } = useI18n()

  if (agent) {
    const name = matrixRosterAgentName(agent, t.matrixShell.assistantName)
    const focusRoutines = target?.kind === 'agent' && target.focus === 'routines'

    return (
      <AssistantCardSheet
        compact={compact}
        focusName={target?.kind === 'agent' && target.focus === 'name'}
        label={copy.sheetLabel(name)}
        onClose={closeAssistantCard}
        open
      >
        <AssistantCard
          agent={agent}
          compact={compact}
          focusName={target?.kind === 'agent' && target.focus === 'name'}
          focusRoutines={focusRoutines}
          key={agent.principal}
          onClose={closeAssistantCard}
          onMessage={() => {
            closeAssistantCard()
            openAssistantChat(agent, snapshot, openChat)
          }}
          snapshot={snapshot}
        />
      </AssistantCardSheet>
    )
  }

  if (app) {
    const name = appLocalizedCopy(app.name, locale, app.app)

    return (
      <AssistantCardSheet compact={compact} label={copy.sheetLabel(name)} onClose={closeAssistantCard} open>
        <AppCard
          app={app}
          compact={compact}
          onClose={closeAssistantCard}
          onOpen={() => {
            closeAssistantCard()
            void runMatrixCommand({ kind: 'selectApp', appId: app.app_id }).catch(() => {})
          }}
        />
      </AssistantCardSheet>
    )
  }

  return null
}
