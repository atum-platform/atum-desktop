import './bot-api-rich.css'

import { useRef } from 'react'

import { ExternalLink } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { AppDescriptor } from '../../../shared/app-catalog'
import {
  type BotApiRichAction,
  type BotApiRichButton,
  type BotApiRichCard,
  type BotApiRichRenderModel,
  isBotApiStartParam
} from '../../../shared/bot-api-rich'
import { isDirectAppBotRoom } from '../../../shared/bot-api-room'
import type { MatrixAppMenu, MatrixRoom } from '../../../shared/matrix'

import { safeBotApiButtonUrl } from './bot-api-helpers'
import { MatrixBotApiText, openBotApiButtonLink } from './bot-api-text'

type RouteTarget = Pick<Extract<BotApiRichButton, { kind: 'route' }>, 'route_id' | 'start_param' | 'url'>

export interface BotApiRichContext {
  /** The catalog app whose official bot sent the message (sender already verified). */
  app: AppDescriptor
  messageId: string
  room: Pick<MatrixRoom, 'direct' | 'encrypted' | 'membership' | 'participants'>
  ownUserId: string | undefined
  /** Inside a thread panel: replies never go there. */
  thread: boolean
  /** The room's newest message from anyone but this account. */
  latestIncomingId: string | undefined
  composer: { ready: boolean; resend(body: string, botApiReply?: { appId: string; sourceEventId: string }): void } | null | undefined
  /** Opens the chat's own app panel on a declared route (the composer "+" path). */
  openAppRoute?: (appId: string, routeId: string, startParam?: string) => void
}

/**
 * A reply button sends words as the person, so it is live only where that cannot reach anyone but
 * the bot: the room is the exact joined one-to-one DM of this owner and this catalog bot (known
 * members, nobody else joined or invited), outside any thread, on the bot's newest message, with a
 * composer ready to send. Called when drawing and again at the moment of sending.
 */
export function botApiRichReplyAllowed(context: BotApiRichContext): boolean {
  return Boolean(
    !context.thread &&
      !context.room.encrypted &&
      context.latestIncomingId === context.messageId &&
      context.composer?.ready &&
      isDirectAppBotRoom(context.app, { room: context.room, ownUserId: context.ownUserId })
  )
}

/** A route opens in-app only for the room's own app, ready, with the route declared in its menu. */
function routePanelUsable(context: BotApiRichContext): boolean {
  const bot = context.app.bot

  return Boolean(
    context.openAppRoute &&
      context.app.availability === 'available' &&
      bot?.state === 'active' &&
      bot.device &&
      isDirectAppBotRoom(context.app, { room: context.room, ownUserId: context.ownUserId })
  )
}

interface Handlers {
  url(url: string): void
  route(target: RouteTarget): void
  reply?: (text: string) => void
}

function RichButton({ button, handlers }: { button: BotApiRichButton; handlers: Handlers }) {
  const className =
    'ak-btn ak-btn--plain ak-btn--sm h-auto min-h-(--ak-h-sm) w-full min-w-0 whitespace-normal break-words text-center'

  if (button.kind === 'reply') {
    return (
      <button
        className={className}
        data-matrix-bot-api-button="reply"
        disabled={!handlers.reply}
        onClick={() => handlers.reply?.(button.text)}
        type="button"
      >
        {button.label}
      </button>
    )
  }

  if (button.kind === 'route') {
    return (
      <button className={className} data-matrix-bot-api-button="route" onClick={() => handlers.route(button)} type="button">
        {button.label}
      </button>
    )
  }

  return (
    <button className={className} data-matrix-bot-api-button="url" onClick={() => handlers.url(button.url)} type="button">
      <span className="min-w-0">{button.label}</span>
      <ExternalLink aria-hidden className="atum-bot-rich__external" />
    </button>
  )
}

function ButtonRow({ buttons, handlers }: { buttons: readonly BotApiRichButton[]; handlers: Handlers }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${buttons.length}, minmax(0, 1fr))` }}>
      {buttons.map((button, index) => (
        <RichButton button={button} handlers={handlers} key={`${index}:${button.kind}:${button.label}`} />
      ))}
    </div>
  )
}

function actionOpen(action: BotApiRichAction, handlers: Handlers) {
  if (action.kind === 'route') {
    handlers.route(action)
  } else {
    handlers.url(action.url)
  }
}

function RichCard({ card, handlers }: { card: BotApiRichCard; handlers: Handlers }) {
  const heading = (
    <>
      {(card.eyebrow || card.badge) && (
        <span className="atum-bot-card__top">
          {card.eyebrow && <span className="atum-bot-card__eyebrow">{card.eyebrow}</span>}
          {card.badge && (
            <span className="atum-bot-card__badge" data-tone={card.badge.tone}>
              {card.badge.text}
            </span>
          )}
        </span>
      )}
      <span className="atum-bot-card__title">{card.title}</span>
      {card.subtitle && <span className="atum-bot-card__subtitle">{card.subtitle}</span>}
    </>
  )

  return (
    <article className="atum-bot-card" data-matrix-bot-api-card={card.id ?? true}>
      {card.action ? (
        <button
          className="atum-bot-card__main"
          data-matrix-bot-api-card-action={card.action.kind}
          onClick={() => actionOpen(card.action!, handlers)}
          type="button"
        >
          {heading}
        </button>
      ) : (
        <div className="atum-bot-card__main">{heading}</div>
      )}
      {card.fields && (
        <dl className="atum-bot-card__fields">
          {card.fields.map((field, index) => (
            <div className="atum-bot-card__field" key={`${index}:${field.label}`}>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.footer && <p className="atum-bot-card__footer">{card.footer}</p>}
      {card.buttons && (
        <div className="atum-bot-card__buttons">
          <ButtonRow buttons={card.buttons} handlers={handlers} />
        </div>
      )}
    </article>
  )
}

/**
 * One authorized `atum.bot-api/1.2` message: its clean text (never the v1 fallback tail), its cards
 * and its typed keyboard, which replaces the v1 URL keyboard. Every app gets the same layout;
 * nothing here knows which app sent it.
 */
export function MatrixBotApiRich({
  body,
  rich,
  context,
  withText = true,
  menu = appId => window.atumMatrix.apps?.menu(appId) ?? Promise.reject(new Error('matrix_app_unavailable')),
  onOpenLink = openBotApiButtonLink
}: {
  /** The message's plain body: shown if the rich HTML cannot be read at all. */
  body: string
  rich: BotApiRichRenderModel
  context: BotApiRichContext
  /** A photo message draws its own caption; only the cards and keyboard come from here. */
  withText?: boolean
  /** Test seam: the app's declared menu, read at the moment a route button is pressed. */
  menu?: (appId: string) => Promise<MatrixAppMenu>
  onOpenLink?: (url: string) => void
}) {
  // Handlers re-read the newest render's room, composer and catalog when pressed, never a
  // closure from when the message was first drawn.
  const live = useRef(context)
  live.current = context
  const routing = useRef(false)

  const openUrl = (url: string) => {
    const safe = safeBotApiButtonUrl(url)

    if (safe) {
      onOpenLink(safe)
    }
  }

  const handlers: Handlers = {
    url: openUrl,
    route: target => {
      if (routing.current) {
        return
      }

      const current = live.current

      if (!routePanelUsable(current)) {
        openUrl(target.url)

        return
      }

      routing.current = true

      void menu(current.app.app_id)
        .then(
          declared => {
            const now = live.current

            if (
              declared.app.app_id === now.app.app_id &&
              [...declared.routes, ...(declared.actions ?? [])].some(route => route.id === target.route_id) &&
              routePanelUsable(now)
            ) {
              now.openAppRoute!(
                now.app.app_id,
                target.route_id,
                isBotApiStartParam(target.start_param) ? target.start_param : undefined
              )
            } else {
              openUrl(target.url)
            }
          },
          () => openUrl(target.url)
        )
        .finally(() => {
          routing.current = false
        })
    },
    ...(botApiRichReplyAllowed(context)
      ? {
          reply: (text: string) => {
            const current = live.current

            if (botApiRichReplyAllowed(current)) {
              current.composer!.resend(text, {
                appId: current.app.app_id,
                sourceEventId: current.messageId
              })
            }
          }
        }
      : {})
  }

  const keyboard = rich.keyboard.length > 0 && rich.keyboard.length <= 8 ? rich.keyboard : []

  if (!withText && rich.cards.length === 0 && keyboard.length === 0) {
    return null
  }

  return (
    <div className="atum-bot-rich" data-matrix-bot-api-rich>
      {withText && (
        <MatrixBotApiText
          body={rich.text.kind === 'plain' ? rich.text.body : body}
          formattedBody={rich.text.kind === 'html' ? rich.text.html : undefined}
        />
      )}
      {rich.cards.length > 0 && (
        <div
          className={cn('atum-bot-rich__cards', rich.layout === 'carousel' && 'atum-bot-rich__cards--carousel')}
          data-matrix-bot-api-cards={rich.layout ?? 'stack'}
        >
          {rich.cards.map((card, index) => (
            <RichCard card={card} handlers={handlers} key={card.id ?? index} />
          ))}
        </div>
      )}
      {keyboard.length > 0 && (
        <div className="atum-bot-rich__keyboard" data-matrix-bot-api-keyboard>
          {keyboard.map((row, rowIndex) => (
            <div data-matrix-bot-api-keyboard-row={rowIndex} key={rowIndex}>
              <ButtonRow buttons={row} handlers={handlers} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
