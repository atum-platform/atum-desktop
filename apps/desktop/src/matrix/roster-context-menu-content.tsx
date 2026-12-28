import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { useI18n } from '@/i18n'
import { Info, Pencil, Trash2, UserCircle } from '@/lib/icons'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantNameLocked } from '../../shared/matrix-assistant-name-lock'

import { useAssistantCardLabelCopy } from './assistant-card/label-copy'
import type { useRoomMenuFlags } from './conversation-menu'
import { MatrixRoomCommonMenuItems } from './conversation-menu-content'

export interface RosterMenuAction {
  returnTo(): HTMLElement | null
  opensDialog(): void
}

export interface RosterMenuHostActions {
  rename(room: MatrixRoom, title: string, shared?: boolean): void
  end(room: MatrixRoom, kind: 'delete' | 'leave' | 'block', returnTo?: HTMLElement | null, userId?: string): void
  retire(agent: MatrixAgentView, name: string, returnTo?: HTMLElement | null): void
  report(room: MatrixRoom, userId: string, returnTo?: HTMLElement | null): void
}

export function RosterRoomMenuItems({
  action,
  fail,
  flags,
  host,
  profile,
  room,
  snapshot,
  title
}: {
  action: RosterMenuAction
  fail(cause?: unknown): void
  flags: ReturnType<typeof useRoomMenuFlags>
  host: RosterMenuHostActions
  profile?: { label: string; open(): void }
  room: MatrixRoom
  snapshot: MatrixSnapshot
  title: string
}) {
  return (
    <>
      {profile && (
        <>
          <ContextMenuItem data-matrix-view-profile onSelect={() => { action.opensDialog(); profile.open() }}>
            <UserCircle aria-hidden />{profile.label}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}
      <MatrixRoomCommonMenuItems
        fail={fail}
        flags={flags}
        markable={flags.unread.value || room.id !== snapshot.roomId}
        onEnd={(kind, userId) => { action.opensDialog(); host.end(room, kind, action.returnTo(), userId) }}
        onRename={shared => { action.opensDialog(); host.rename(room, title, shared) }}
        onReport={userId => { action.opensDialog(); host.report(room, userId, action.returnTo()) }}
        room={room}
        snapshot={snapshot}
        surface="context"
      />
    </>
  )
}

export function RosterAgentMenuItems({
  action,
  agent,
  host,
  name,
  onEditAgent,
  ready
}: {
  action: RosterMenuAction
  agent: MatrixAgentView
  host: RosterMenuHostActions
  name: string
  onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void
  ready: boolean
}) {
  const { t } = useI18n()
  const card = useAssistantCardLabelCopy()

  return (
    <>
      {onEditAgent && (
        <ContextMenuItem aria-label={`${card.menuEdit} ${name}`} data-matrix-edit-agent onSelect={() => { action.opensDialog(); onEditAgent(agent) }}>
          <UserCircle aria-hidden />{card.menuEdit}
        </ContextMenuItem>
      )}
      {onEditAgent && !isAssistantNameLocked(agent) && (
        <ContextMenuItem aria-label={`${card.menuRename} ${name}`} data-matrix-rename-agent disabled={!ready} onSelect={() => { action.opensDialog(); onEditAgent(agent, 'name') }}>
          <Pencil aria-hidden />{card.menuRename}
        </ContextMenuItem>
      )}
      {!agent.isDefault && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!ready} onSelect={() => { action.opensDialog(); host.retire(agent, name, action.returnTo()) }} variant="destructive">
            <Trash2 aria-hidden />{t.matrixShell.agentRetireAction(name)}
          </ContextMenuItem>
        </>
      )}
    </>
  )
}

export function RosterAppMenuItems({ action, onInfo }: { action: RosterMenuAction; onInfo(): void }) {
  const card = useAssistantCardLabelCopy()

  return (
    <ContextMenuItem data-matrix-app-info onSelect={() => { action.opensDialog(); onInfo() }}>
      <Info aria-hidden />{card.menuInfo}
    </ContextMenuItem>
  )
}
