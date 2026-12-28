import './chat-chips.css'

import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { X } from '@/lib/icons'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { AppStarterChip, BotApiChipTone, BotApiNativeChatChip } from '../../../shared/bot-api-chips'
import { isBotApiStartParam } from '../../../shared/bot-api-rich'
import type { MatrixAppMenu } from '../../../shared/matrix'

import { safeBotApiButtonUrl } from './bot-api-helpers'

/** Locked accessibility copy (Neon, A3-W). Other locales read English. */
const CHIPS_COPY = {
  en: { strip: 'Suggested actions', dismiss: 'Dismiss suggestion' },
  vi: { strip: 'Gợi ý thao tác', dismiss: 'Ẩn gợi ý' }
} as const

export function chatChipsCopy(locale: string | undefined) {
  return CHIPS_COPY[locale === 'vi' ? 'vi' : 'en']
}

/** What a tap asks for; the composer decides how (and never sends on the person's behalf). */
export type ChatChipTap =
  | { kind: 'reply'; text: string }
  | { kind: 'route'; routeId: string; startParam?: string; url?: string }
  | { kind: 'url'; url: string }

interface StripItem {
  key: string
  label: string
  tone: BotApiChipTone
  icon?: string
  tap: ChatChipTap
  /** Server chips only, and only when the bot allowed it. */
  dismiss?: () => void
}

export function serverChipTap(chip: BotApiNativeChatChip): ChatChipTap {
  if (chip.kind === 'reply') {
    return { kind: 'reply', text: chip.text }
  }

  if (chip.kind === 'route') {
    return {
      kind: 'route',
      routeId: chip.route_id,
      ...(chip.start_param ? { startParam: chip.start_param } : {}),
      ...(chip.url ? { url: chip.url } : {})
    }
  }

  return { kind: 'url', url: chip.url }
}

export function starterChipTap(chip: AppStarterChip, locale: string | undefined): ChatChipTap {
  return chip.action.kind === 'reply'
    ? { kind: 'reply', text: chip.action.text[locale === 'vi' ? 'vi' : 'en'] }
    : { kind: 'route', routeId: chip.action.route_id }
}

/**
 * A route opens in the chat's own app panel only when that route is declared in the app's menu or
 * composer actions right now; otherwise its safe HTTPS fallback (if any) opens in the browser.
 */
export async function launchChatChipRoute(
  tap: Extract<ChatChipTap, { kind: 'route' }>,
  options: {
    app: AppDescriptor
    menu: (appId: string) => Promise<MatrixAppMenu>
    openAppRoute?: (appId: string, routeId: string, startParam?: string) => void
    openUrl: (url: string) => void
  }
): Promise<void> {
  const { app, menu, openAppRoute, openUrl } = options

  const fallback = () => {
    const safe = safeBotApiButtonUrl(tap.url)

    if (safe) {
      openUrl(safe)
    }
  }

  if (!openAppRoute || app.availability !== 'available' || app.bot?.state !== 'active' || !app.bot.device) {
    fallback()

    return
  }

  try {
    const declared = await menu(app.app_id)

    if (
      declared.app.app_id === app.app_id &&
      [...declared.routes, ...(declared.actions ?? [])].some(route => route.id === tap.routeId)
    ) {
      openAppRoute(app.app_id, tap.routeId, isBotApiStartParam(tap.startParam) ? tap.startParam : undefined)

      return
    }
  } catch {
    // The declaration could not be read: the fallback below, never a guess.
  }

  fallback()
}

/**
 * One quiet row of pills above the composer: an app bot's suggestions for what to do next. The
 * same layout for every app; nothing here knows which app it is.
 */
export function MatrixAppBotChatChips({
  chips,
  starters,
  locale,
  onTap,
  onDismiss
}: {
  chips: readonly BotApiNativeChatChip[]
  /** Shown only when there are no server chips (the caller applies `starterChipsShown`). */
  starters?: readonly AppStarterChip[] | null
  locale: string | undefined
  onTap: (tap: ChatChipTap) => void
  onDismiss: (chip: BotApiNativeChatChip) => void
}) {
  const copy = chatChipsCopy(locale)

  const items: StripItem[] =
    chips.length > 0
      ? chips.map(chip => ({
          key: chip.instance_id,
          label: chip.label,
          tone: chip.tone,
          ...(chip.icon ? { icon: chip.icon } : {}),
          tap: serverChipTap(chip),
          ...(chip.dismissible ? { dismiss: () => onDismiss(chip) } : {})
        }))
      : (starters ?? []).map(chip => ({
          key: `starter:${chip.id}`,
          label: chip.label[locale === 'vi' ? 'vi' : 'en'],
          tone: chip.tone ?? 'neutral',
          ...(chip.icon ? { icon: chip.icon } : {}),
          tap: starterChipTap(chip, locale)
        }))

  if (items.length === 0) {
    return null
  }

  return (
    <div aria-label={copy.strip} className="atum-chat-chips" data-matrix-chat-chips role="group">
      {items.map(item => {
        const Icon = item.icon ? appSurfaceIcon(item.icon) : null

        return (
          <span
            className="atum-chat-chip"
            data-dismissible={item.dismiss ? true : undefined}
            data-matrix-chat-chip={item.tap.kind}
            data-tone={item.tone}
            key={item.key}
          >
            <button className="atum-chat-chip__main" onClick={() => onTap(item.tap)} type="button">
              {Icon && <Icon aria-hidden className="atum-chat-chip__icon" />}
              <span className="atum-chat-chip__label">{item.label}</span>
            </button>
            {item.dismiss && (
              <button
                aria-label={copy.dismiss}
                className="atum-chat-chip__dismiss"
                data-matrix-chat-chip-dismiss
                onClick={item.dismiss}
                type="button"
              >
                <X aria-hidden />
              </button>
            )}
          </span>
        )
      })}
    </div>
  )
}
