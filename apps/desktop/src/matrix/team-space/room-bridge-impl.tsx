import { useStore } from '@nanostores/react'
import { useLayoutEffect, useMemo, useRef } from 'react'

import type { MatrixMessage, MatrixRoom, MatrixUiBridge } from '../../../shared/matrix'
import type { MatrixCompanyPresentationBinding } from '../../../shared/matrix-company-presentation'
import { type CompanyBoardCapture, useCompanyBoardCapture } from '../company-board-capture'
import { privateCosPresentationBinding } from '../company-presentation-binding'
import { useCompanyLineClock } from '../company-presentation-hooks'
import { companyTurnMemory } from '../company-turn-memory'

import {
  ArchivedChannelBanner,
  ChannelGlyphFor,
  ChannelHeaderMetaFor,
  ChannelTitleFor,
  useChannelTitle
} from './channel-chrome'
import {
  ConversationFaceFor,
  ConversationMenu,
  ConversationTitleFor,
  ReadOnlyConversationBanner,
  useConversationTitle
} from './conversation-chrome'
import { teamSpaceKey } from './keys'
import { MembershipLineView } from './membership-line'
import { registerPrivateCosStore } from './private-cos-atom'
import { $companyPrivateCos, companyPrivateCosRoom } from './private-cos-store'
import { scheduleAttempts } from './scheduled-attempt'
import { useScheduledPostsBridge } from './scheduled-availability'
import * as slashCommands from './slash-commands'
import { slashCommandsCopy } from './slash-commands-copy'
import { type CompanyChannelFacts, useCompanyChannelFacts } from './use-channel-facts'
import type { CompanyChannelView } from './views'

registerPrivateCosStore($companyPrivateCos)

export {
  ArchivedChannelBanner,
  ChannelGlyphFor,
  ChannelHeaderMetaFor,
  ChannelTitleFor,
  companyPrivateCosRoom,
  ConversationFaceFor,
  ConversationMenu,
  ConversationTitleFor,
  MembershipLineView,
  ReadOnlyConversationBanner
}

function useStableBinding(binding: MatrixCompanyPresentationBinding | undefined) {
  const key = binding ? JSON.stringify(binding) : ''

  return useMemo(() => (key ? (JSON.parse(key) as MatrixCompanyPresentationBinding) : undefined), [key])
}

export interface TeamSpaceComposerSyncState {
  slashCommands: typeof slashCommands
  slashCommandsCopy: typeof slashCommandsCopy
  channelTitle: string
  conversationTitle: string
  facts: CompanyChannelFacts
  scheduledPosts: ReturnType<typeof useScheduledPostsBridge>
  scheduleRunner: ReturnType<typeof scheduleAttempts> | undefined
}

function shallowEqualRecord(a: object, b: object): boolean {
  if (a === b) { return true }
  const aRec = a as Record<string, unknown>
  const bRec = b as Record<string, unknown>
  const keys = Object.keys(aRec)
  if (keys.length !== Object.keys(bRec).length) { return false }

  for (const key of keys) {
    if (!Object.is(aRec[key], bRec[key])) { return false }
  }

  return true
}

function channelFactsEqual(a: CompanyChannelFacts, b: CompanyChannelFacts): boolean {
  return (
    a === b ||
    (a.channel === b.channel &&
      a.conversation === b.conversation &&
      a.mentionRoom === b.mentionRoom &&
      a.attachments === b.attachments &&
      a.archived === b.archived &&
      a.state === b.state &&
      shallowEqualRecord(a.abilities, b.abilities) &&
      shallowEqualRecord(a.company, b.company))
  )
}

function captureCardEqual(a: CompanyBoardCapture | undefined, b: CompanyBoardCapture | undefined): boolean {
  if (a === b) { return true }
  if (!a || !b) { return false }

  return a.busy === b.busy && a.capture === b.capture && a.open === b.open
}

export function TeamSpaceComposerBridge({
  accountKey,
  companies,
  fallbackConversationTitle,
  onSync,
  room,
  teamSpaceBox
}: {
  accountKey: string
  companies: MatrixUiBridge['companies']
  fallbackConversationTitle: string
  onSync(state: TeamSpaceComposerSyncState): void
  room: MatrixRoom
  teamSpaceBox: boolean
}) {
  const scheduledPosts = useScheduledPostsBridge(companies, teamSpaceBox, accountKey)
  const scheduleAttemptsRef = useRef<ReturnType<typeof scheduleAttempts> | undefined>(undefined)
  const scheduleAttemptsFor = useRef<unknown>(undefined)

  if (scheduledPosts && scheduleAttemptsFor.current !== scheduledPosts.schedule) {
    scheduleAttemptsFor.current = scheduledPosts.schedule
    scheduleAttemptsRef.current = scheduleAttempts(scheduledPosts.schedule, undefined, accountKey)
  }

  const channelTitle = useChannelTitle(accountKey, room, (room.name ?? '').trim().replace(/^#/, ''))
  const conversationTitle = useConversationTitle(accountKey, room, room.name?.trim() || fallbackConversationTitle)
  const facts = useCompanyChannelFacts(accountKey, room)

  const onSyncRef = useRef(onSync)
  onSyncRef.current = onSync
  const lastRef = useRef<TeamSpaceComposerSyncState | null>(null)

  useLayoutEffect(() => {
    const prev = lastRef.current
    const next: TeamSpaceComposerSyncState = {
      slashCommands,
      slashCommandsCopy,
      channelTitle,
      conversationTitle,
      facts,
      scheduledPosts,
      scheduleRunner: scheduleAttemptsRef.current
    }

    if (
      prev &&
      prev.channelTitle === next.channelTitle &&
      prev.conversationTitle === next.conversationTitle &&
      prev.scheduledPosts === next.scheduledPosts &&
      prev.scheduleRunner === next.scheduleRunner &&
      channelFactsEqual(prev.facts, next.facts)
    ) {
      return
    }

    lastRef.current = next
    onSyncRef.current(next)
  }, [channelTitle, conversationTitle, facts, scheduledPosts])

  return null
}

export interface TeamSpaceConversationSyncState {
  captureCard: CompanyBoardCapture | undefined
  channelFacts: CompanyChannelFacts
  companyNow: number
  companyPresentation: MatrixCompanyPresentationBinding | undefined
  companyTurns: ReturnType<typeof companyTurnMemory>
  privateCosAgentUserId: string | undefined
  privateCosRoom: MatrixRoom | undefined
}

export function TeamSpaceConversationBridge({
  accountKey,
  messages,
  onSync,
  room
}: {
  accountKey: string
  messages: readonly MatrixMessage[]
  onSync(state: TeamSpaceConversationSyncState): void
  room: MatrixRoom
}) {
  const privateCosRecordKey = room.companyPrivateCos ? teamSpaceKey(accountKey, room.companyPrivateCos.companyId) : ''
  const privateCosState = useStore($companyPrivateCos, { keys: privateCosRecordKey ? [privateCosRecordKey] : [] })[privateCosRecordKey]
  const companyPresentation = useStableBinding(privateCosPresentationBinding(privateCosState, room))
  const companyTurns = companyTurnMemory(accountKey)
  const companyNow = useCompanyLineClock(messages, companyTurns)
  const channelFacts = useCompanyChannelFacts(accountKey, room)
  const captureCard = useCompanyBoardCapture(accountKey, room)
  const privateCosRoom = companyPrivateCosRoom(privateCosState, [room])
  const privateCosAgentUserId = privateCosState?.view.state === 'ready' ? privateCosState.view.binding?.agentUserId : undefined

  const onSyncRef = useRef(onSync)
  onSyncRef.current = onSync
  const lastRef = useRef<TeamSpaceConversationSyncState | null>(null)

  useLayoutEffect(() => {
    const prev = lastRef.current
    const next: TeamSpaceConversationSyncState = {
      captureCard,
      channelFacts,
      companyNow,
      companyPresentation,
      companyTurns,
      privateCosAgentUserId,
      privateCosRoom
    }

    if (
      prev &&
      prev.companyNow === next.companyNow &&
      prev.companyPresentation === next.companyPresentation &&
      prev.companyTurns === next.companyTurns &&
      prev.privateCosAgentUserId === next.privateCosAgentUserId &&
      prev.privateCosRoom === next.privateCosRoom &&
      channelFactsEqual(prev.channelFacts, next.channelFacts) &&
      captureCardEqual(prev.captureCard, next.captureCard)
    ) {
      return
    }

    lastRef.current = next
    onSyncRef.current(next)
  }, [captureCard, channelFacts, companyNow, companyPresentation, companyTurns, privateCosAgentUserId, privateCosRoom])

  return null
}

export function TeamSpaceHeaderChannelBridge({
  accountKey,
  onChannel,
  room
}: {
  accountKey: string
  onChannel(channel: CompanyChannelView | undefined): void
  room: MatrixRoom
}) {
  const { channel } = useCompanyChannelFacts(accountKey, room)
  const onChannelRef = useRef(onChannel)
  onChannelRef.current = onChannel

  useLayoutEffect(() => {
    onChannelRef.current(channel)
  }, [accountKey, channel, room.id])

  return null
}
