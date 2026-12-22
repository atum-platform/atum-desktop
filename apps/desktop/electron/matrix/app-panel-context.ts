import type { AppDescriptor } from '../../shared/app-catalog'
import { isPanelContextStart, parseAppPanelContextContent } from '../../shared/app-panel-context'
import { isDirectAppBotRoom } from '../../shared/bot-api-room'
import type { MatrixSdkCommand, MatrixSnapshot } from '../../shared/matrix'
import type { AppViewPanelContextSnapshot } from '../app-view/panel-context'

type VisibleRoom = Pick<MatrixSnapshot, 'identity' | 'roomId' | 'rooms' | 'state'>

/** The room on screen, when it is this signed catalog app's own one-to-one Bot API chat. */
export function panelContextRoom(app: AppDescriptor | undefined, state: VisibleRoom): string | null {
  const room = state.state === 'ready' && state.roomId ? state.rooms.find(each => each.id === state.roomId) : undefined

  return room && app?.bot?.transport_mode === 'bot_api' &&
    room.participants?.length === 2 && room.participants.every(member => member.membership === 'join') &&
    isDirectAppBotRoom(app, { room, ownUserId: state.identity?.userId })
    ? room.id
    : null
}

/**
 * The one place a renderer's intent becomes a context: everything sent is read here from main's own
 * view, catalog and room. An intent that no longer describes the screen is dropped and the message
 * goes out as it always did. Synchronous, so nothing can move between this and the dispatch.
 */
export function matrixPanelContextSend(
  command: MatrixSdkCommand,
  current: {
    state: VisibleRoom
    apps: readonly AppDescriptor[]
    account: { accountKey: string; generation: number } | null
    snapshot: (input: { viewId: string; revision: string }) => AppViewPanelContextSnapshot | null
  }
): MatrixSdkCommand {
  if (command.kind !== 'send' || !('panelContext' in command)) {
    return command
  }

  const { panelContext: intent, ...send } = command

  if (!intent || send.replyTo || send.threadRootId || send.botApiReply || send.roomMention || isPanelContextStart(send.body)) {
    return send
  }

  const app = current.apps.find(each => each.app_id === intent.appId)
  const bot = app?.bot

  if (!bot || panelContextRoom(app, current.state) !== send.roomId) {
    return send
  }

  const value = current.snapshot({ viewId: intent.viewId, revision: intent.revision })

  const content =
    value &&
    value.app === app.app &&
    value.appId === app.app_id &&
    value.roomId === send.roomId &&
    value.accountKey === current.account?.accountKey &&
    value.generation === current.account.generation
      ? parseAppPanelContextContent({ v: 1, app_id: app.app_id, ...value.context })
      : null

  return content ? { ...send, appPanelContext: { botUserId: bot.user_id, content } } : send
}
