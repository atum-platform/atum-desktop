import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { ChevronRight } from '@/lib/icons'

import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { matrixNotificationCopy } from '../../../shared/matrix-notification-copy'
import { useChatCopy } from '../chat-copy'
import { useRoomFlag } from '../conversation-menu'
import { MatrixRoomNotificationLevels, useRoomNotificationMode } from '../notification-level-menu'
import { MATRIX_PIN_LIMIT } from '../room-navigation'
import { runMatrixCommand } from '../text-document-actions'

import type { ManageWords } from './panel-copy'

/**
 * The app chat's own room, handed to the panel by the workbench with the chat's existing handlers.
 * Absent (no joined room, or a host that does not offer them): the Conversation section is absent.
 */
export interface AppPanelConversation {
  room: MatrixRoom
  fail(cause?: unknown): void
  /** Opens the chat's existing background picker; absent where the chat header cannot show it. */
  onBackground?(): void
}

const PinGlyph = appSurfaceIcon('push-pin')
const UnpinGlyph = appSurfaceIcon('push-pin-slash')
const BellGlyph = appSurfaceIcon('bell')
const PaletteGlyph = appSurfaceIcon('palette')

/**
 * Desktop slice 4 (plan §6, R3-C1): Pin, Notifications and Background for the app's chat, the same
 * controls and words as the chat's "…" menu, acting on the same room flags through the same
 * commands. There is deliberately no Delete chat and no Remove app here: Delete chat stays in the
 * chat header menu only.
 */
export function AppConversationSection(props: { conversation: AppPanelConversation; snapshot: MatrixSnapshot; words: ManageWords }) {
  // Everything here belongs to one chat: another chat starts over, so nothing reaches the wrong one.
  return <ConversationRows key={props.conversation.room.id} {...props} />
}

function ConversationRows({
  conversation: { fail, onBackground, room },
  snapshot,
  words
}: {
  conversation: AppPanelConversation
  snapshot: MatrixSnapshot
  words: ManageWords
}) {
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const notification = matrixNotificationCopy(locale)
  const pin = useRoomFlag(Boolean(room.favourite))
  const mode = useRoomNotificationMode(room, snapshot, fail)
  const ready = snapshot.state === 'ready'
  const pinCount = snapshot.rooms.filter(value => value.membership === 'join' && value.favourite).length
  const pinLimited = !pin.value && pinCount >= MATRIX_PIN_LIMIT

  if (room.membership !== 'join') {
    return null
  }

  const PinIcon = pin.value ? UnpinGlyph : PinGlyph

  return (
    <section aria-labelledby="app-panel-section-conversation" className="app-panel-manage" data-app-panel-conversation>
      <h3 className="app-panel-section-title" id="app-panel-section-conversation">
        {words.sectionConversation}
      </h3>
      <ul className="app-panel-list" role="list">
        <li>
          <button
            aria-pressed={pin.value}
            className="app-panel-page app-panel-manage-row"
            data-app-panel-conversation-row="pin"
            disabled={!ready || pin.busy || pinLimited}
            onClick={() =>
              pin.change(
                !pin.value,
                () => runMatrixCommand({ kind: 'favourite', roomId: room.id, favourite: !pin.value }),
                fail
              )
            }
            type="button"
          >
            <PinIcon aria-hidden className="ak-icon app-panel-page-glyph" />
            <span className="app-panel-page-label app-panel-page-label--wrap">
              {pinLimited ? t.atum.roster.pinLimit : pin.value ? chat.unpin : chat.pin}
            </span>
          </button>
        </li>
        <li>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild disabled={mode.disabled}>
              <button
                aria-label={words.rowValue(notification.notifications, notification.roomModes[mode.selected])}
                className="app-panel-page app-panel-manage-row"
                data-app-panel-conversation-row="notifications"
                disabled={mode.disabled}
                type="button"
              >
                <BellGlyph aria-hidden className="ak-icon app-panel-page-glyph" />
                <span className="app-panel-manage-text">
                  <span className="app-panel-manage-label">{notification.notifications}</span>
                  <span className="app-panel-manage-value">{notification.roomModes[mode.selected]}</span>
                </span>
                <ChevronRight aria-hidden className="ak-icon app-panel-manage-chevron" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <MatrixRoomNotificationLevels mode={mode} room={room} />
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
        {onBackground && (
          <li>
            <button
              className="app-panel-page app-panel-manage-row"
              data-app-panel-conversation-row="background"
              onClick={onBackground}
              type="button"
            >
              <PaletteGlyph aria-hidden className="ak-icon app-panel-page-glyph" />
              <span className="app-panel-page-label">{chat.background}</span>
              <ChevronRight aria-hidden className="ak-icon app-panel-manage-chevron" />
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
