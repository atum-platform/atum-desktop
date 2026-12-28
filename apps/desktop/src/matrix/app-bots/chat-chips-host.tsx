import { useEffect } from 'react'

import type { Locale } from '@/i18n'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { AppStarterChip } from '../../../shared/bot-api-chips'

import { retainChatChipsAccount, starterChipsShown, useAppBotChatChips } from './chat-chips'
import { markChatChipsLoaded } from './chat-chips-gate'
import { type ChatChipTap, MatrixAppBotChatChips } from './chat-chips-strip'

export function AppBotChatChipsHost({
  accountKey,
  app,
  confirmedZeroOwnMessages,
  idle,
  latestBotMessageId,
  locale,
  onTap,
  roomId,
  signalRevision,
  starterChips
}: {
  accountKey: string
  app: AppDescriptor
  confirmedZeroOwnMessages: boolean
  idle: boolean
  latestBotMessageId: string | undefined
  locale: Locale
  onTap(tap: ChatChipTap): void
  roomId: string
  signalRevision: number | undefined
  starterChips: readonly AppStarterChip[] | undefined
}) {
  useEffect(() => {
    const retained = markChatChipsLoaded()

    if (retained !== undefined) {
      retainChatChipsAccount(retained)
    }
  }, [])

  const appChips = useAppBotChatChips({
    bridge: window.atumMatrix.apps,
    accountKey,
    app,
    roomId,
    eligible: true,
    latestBotMessageId,
    signalRevision
  })

  if (!idle) {
    return null
  }

  const chipsStarters =
    appChips.chips.length === 0 && starterChipsShown(appChips.state, starterChips, confirmedZeroOwnMessages)
      ? starterChips
      : null

  if (appChips.chips.length === 0 && !chipsStarters) {
    return null
  }

  return (
    <MatrixAppBotChatChips
      chips={appChips.chips}
      locale={locale}
      onDismiss={appChips.dismiss}
      onTap={onTap}
      starters={chipsStarters}
    />
  )
}
