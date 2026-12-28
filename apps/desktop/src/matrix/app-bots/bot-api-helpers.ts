import type { AppDescriptor } from '../../../shared/app-catalog'
import {
  authorizedBotApi,
  authorizedBotApiRich,
  type BotApiRoomContext,
  isBotApiRoomForApp,
  isDirectAppBotRoom
} from '../../../shared/bot-api-room'
import type { MatrixMessage } from '../../../shared/matrix'

export { authorizedBotApi, authorizedBotApiRich, isDirectAppBotRoom }

const MAX_BUTTON_URL = 4_096

/** URL buttons are HTTPS-only and never carry embedded credentials (parity-tested against `app-bots/bot-api.ts`). */
export function safeBotApiButtonUrl(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_BUTTON_URL ||
    value.trim() !== value
  ) {
    return undefined
  }

  try {
    const url = new URL(value)

    return url.protocol === 'https:' && !url.username && !url.password ? value : undefined
  } catch {
    return undefined
  }
}

/** The catalog app whose official bot sent this message, if any. */
export function botApiAppForMessage(
  apps: readonly AppDescriptor[] | undefined,
  message: Pick<MatrixMessage, 'sender'>
): AppDescriptor | undefined {
  return apps?.find(app => app.bot?.user_id === message.sender)
}

/** An app's URL button is an app action (its sign-in, its checkout): the person's own browser, where their passwords and
 * passkeys are, and where the app's flow already returns from. */
export function openBotApiButtonLink(url: string): void {
  void window.atumMatrix?.openLink(url).catch(() => {})
}

/** Lightweight, Zod-free mirror of `isBotApiRoom` in `app-bots/bot-api.ts` (parity-tested). */
export function isBotApiRoom(
  messages: readonly MatrixMessage[],
  apps: readonly AppDescriptor[] | undefined,
  roomEncrypted: boolean,
  context?: BotApiRoomContext
): boolean {
  return Boolean(apps?.some(app => isBotApiRoomForApp(messages, app, roomEncrypted, context)))
}
