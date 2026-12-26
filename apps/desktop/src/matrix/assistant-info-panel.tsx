import { useI18n } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { matrixAgentDeskText } from '../../shared/matrix-agent-desk-copy'

import { MatrixAgentDeskFiles, MatrixAgentDeskNowSection, useMatrixAgentDesk } from './agent-desk'
import { useAssistantCardControls } from './assistant-card/agent-controls'
import { AssistantCard } from './assistant-card/assistant-card'
import type { MatrixCloudStop } from './use-cloud-stop'

export { matrixAssistantPanelRoom } from './assistant-info-model'

/** What the agent's panel was opened for: its name to rename, or its routines (the composer's "Add routines"). */
export type MatrixAgentPanelFocus = 'name' | 'routines'

/**
 * The agent's one panel (owner 2026-12-14: "two views / two agent cards? Should unify"): the agent's
 * own pinned tab in its 1:1 chat's side panel, so the tab strip and its + new tab are always there.
 * Its card (every row the sheet has) with the desk's live parts folded in: Open computer and what it
 * is doing now while it works or waits, this chat's notifications, your devices it can use, Pause,
 * and its files. The chat header's panel toggle, its name or face, its roster Info and Settings › its
 * row all open this same tab; the address bar lives on the new tab (+), not here.
 */
export function MatrixAgentPanel({
  active,
  agent,
  cloudStop,
  focus,
  focusRequest,
  onClose,
  onOpenScreen,
  room,
  screenRunning,
  snapshot
}: {
  /** On screen: device and host reads run only then. */
  active: boolean
  agent: MatrixAgentView
  cloudStop: MatrixCloudStop
  focus?: MatrixAgentPanelFocus
  focusRequest?: number
  /** Closes the side panel (Message, or a card row that leaves for another screen). */
  onClose(): void
  /** Persistent entry to the agent's cloud computer, even while idle. */
  onOpenScreen?: () => void
  room: MatrixRoom
  screenRunning?: boolean
  /** The snapshot as this room's agent sees it (`snapshotForRoom`). */
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const desk = useMatrixAgentDesk({ active, agent, cloudStop, room, snapshot })
  const controls = useAssistantCardControls({ active, agent, desk, room })

  return (
    <div
      aria-label={matrixAgentDeskText(locale).desk(desk.name)}
      className="atum-assistant-panel h-full min-h-0 overflow-y-auto pb-6"
      data-agent-desk
      data-matrix-assistant-info={agent.principal}
      role="region"
    >
      <AssistantCard
        agent={agent}
        compact
        controls={controls}
        focusName={focus === 'name'}
        focusRoutines={focus === 'routines'}
        key={`${agent.principal}:${focus ?? ''}:${focusRequest ?? ''}`}
        lead={
          <MatrixAgentDeskNowSection
            cloudStop={cloudStop}
            desk={desk}
            onOpenScreen={onOpenScreen}
            screenRunning={screenRunning}
          />
        }
        onClose={onClose}
        onMessage={onClose}
        placement="panel"
        snapshot={snapshot}
        trail={<MatrixAgentDeskFiles active={active} agent={agent} desk={desk} roomId={room.id} />}
      />
    </div>
  )
}
