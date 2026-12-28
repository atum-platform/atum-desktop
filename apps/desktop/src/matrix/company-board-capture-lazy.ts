import { useCallback, useRef, useState } from 'react'

import type { MatrixRoom } from '../../shared/matrix'
import { parseMatrixMessageLink } from '../../shared/matrix-message-link'

import type { CompanyBoardCapture } from './company-board-capture'
import { companySpaceScope, patchCompanySpacePreferences } from './company-space-store'
import { $companyChannels, channelViewForRoom } from './team-space/channels-store'
import { teamSpaceKey } from './team-space/keys'
import { useCompanyChannelFacts } from './team-space/use-channel-facts'
import type { CompanyChannelView } from './team-space/views'

export type { CompanyBoardCapture }

function captureAllowed(channel: CompanyChannelView | undefined): channel is CompanyChannelView {
  return Boolean(channel && channel.visibility === 'public' && channel.state === 'active')
}

async function captureId(purpose: 'card' | 'request', parts: readonly string[]): Promise<string> {
  const bytes = new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([purpose, ...parts])))
  ).slice(0, 16)

  bytes[6] = (bytes[6]! & 0x0f) | 0x50
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Lazy-adapter counterpart of `useCompanyBoardCapture`: personal chat never loads `company-desktop-adapter.ts`. */
export function useLazyCompanyBoardCapture(
  accountKey: string,
  room: MatrixRoom | undefined
): CompanyBoardCapture | undefined {
  const companyId = room?.companyChannel?.companyId
  const { channel } = useCompanyChannelFacts(accountKey, room)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const latest = useRef({ channel, room })
  latest.current = { channel, room }

  const capture = useCallback(
    async (body: string, link: string) => {
      if (inFlight.current || !companyId) {
        return undefined
      }

      inFlight.current = true

      try {
        const [{ companyDesktopAdapter }, { companyBoardCaptureDraft }] = await Promise.all([
          import('./company-desktop-adapter'),
          import('./company-board-capture')
        ])
        const adapter = companyDesktopAdapter()
        const draft = companyBoardCaptureDraft(body, link)
        const target = parseMatrixMessageLink(link)
        const live = latest.current
        const liveBinding = live.room?.companyChannel

        const stored = liveBinding
          ? channelViewForRoom($companyChannels.get()[teamSpaceKey(accountKey, liveBinding.companyId)], live.room)
          : undefined

        if (!adapter || !draft || !target || !liveBinding || liveBinding.companyId !== companyId ||
          target.companyId !== companyId || target.roomId !== live.room?.id || !captureAllowed(live.channel) ||
          !captureAllowed(stored) || stored.id !== live.channel.id || stored.id !== liveBinding.channelId) {
          throw new Error('company_board_capture_unavailable')
        }

        setBusy(true)

        const parts = [accountKey, companyId, target.roomId, target.eventId, draft.title, draft.description]

        const result = await adapter.commandBoard(companyId, {
          schemaVersion: 1,
          operation: 'create',
          requestId: await captureId('request', parts),
          cardId: await captureId('card', parts),
          title: draft.title,
          description: draft.description
        }, '1.1')

        return ('currentCard' in result ? result.currentCard : result.card).cardId
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    },
    [accountKey, companyId]
  )

  const open = useCallback(
    (cardId: string) => {
      if (!companyId) {
        return
      }

      patchCompanySpacePreferences(companySpaceScope(accountKey, companyId), {
        tab: 'board',
        boardView: 'board',
        projectId: null,
        ownerMemberRef: null,
        due: 'all',
        selectedCardId: cardId
      })
    },
    [accountKey, companyId]
  )

  const usable = Boolean(companyId && captureAllowed(channel) && typeof window !== 'undefined' && window.atumMatrix?.companies)

  return usable ? { busy, capture, open } : undefined
}
