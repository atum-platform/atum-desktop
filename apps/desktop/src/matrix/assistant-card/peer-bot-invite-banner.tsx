import { useStore } from '@nanostores/react'
import { lazy, Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Messages } from '@/lib/icons'

import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { type MatrixPeerBotRoom, PEER_BOT_DAILY_TURNS_DEFAULT } from '../../../shared/matrix-peer-bots'
import { type BotCommsCopy, useBotCommsCopy } from '../bot-comms-copy'
import {
  $matrixPeerBots,
  findPendingPeerBotInvite,
  loadMatrixPeerBots,
  useMatrixPeerBots,
  usePeerBotRoster,
  usePendingPeerBotInvite
} from '../peer-bots-store'
import { attributionEligible } from '../verified-assistant'

import { friendName } from './friend-picker'

const LazyPeerBotAcceptDialog = lazy(() =>
  import('./peer-bots-panel').then(module => ({ default: module.PeerBotAcceptDialog }))
)
const LazyPeerBotRevokeDialog = lazy(() =>
  import('./peer-bots-panel').then(module => ({ default: module.PeerBotRevokeDialog }))
)

function peerOwnerName(snapshot: MatrixSnapshot, room: MatrixPeerBotRoom): string {
  return room.peerOwnerDisplayName?.trim() || friendName(snapshot, room.peerOwnerMxid)
}

/**
 * Bounded follow-up delays (~400ms and ~1200ms total) for Safe Invite Preview when a Matrix
 * invitation arrives slightly before the platform commits the matching peer-bot proposal row.
 */
export const PEER_BOT_INVITE_RETRY_DELAYS_MS = [400, 800] as const

/**
 * The Safe Invite Preview revalidates each of the owner's cloud assistants' bot-to-bot lists
 * whenever a new eligible invite room opens (or the owner's agents/account change), so an
 * invitation from a friend's assistant surfaces bot-to-bot consent controls even after an earlier
 * empty list load. When the first lookup misses due to invite-before-commit ordering, it schedules
 * bounded cancellable follow-up revalidations (~400ms and ~1200ms).
 */
export function usePeerBotInviteDiscovery(
  snapshot: MatrixSnapshot,
  inviterId: string | undefined,
  roomId?: string
): void {
  const store = useStore($matrixPeerBots)
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''
  const eligible = attributionEligible(snapshot, inviterId)
  const domainEnabled = snapshot.domainEnabled !== false

  const idsKey = usePeerBotRoster(snapshot)

  useEffect(() => {
    if (
      !eligible ||
      !ownerUserId ||
      !domainEnabled ||
      !idsKey ||
      !window.atumMatrix?.peerBots ||
      store.owner !== ownerUserId ||
      store.deviceId !== ownerDeviceId
    ) {
      return
    }

    const generation = store.generation
    const ids = idsKey.split(',')
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const clearRetryTimer = () => {
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }
    }

    const isStillCurrent = (): boolean => !cancelled && $matrixPeerBots.get().generation === generation

    const unsubscribe = $matrixPeerBots.listen(nextState => {
      if (nextState.generation !== generation) {
        cancelled = true
        clearRetryTimer()
      } else if (roomId && findPendingPeerBotInvite(roomId, ids, nextState)) {
        clearRetryTimer()
      }
    })

    const runWave = async (attempt: number): Promise<void> => {
      if (!isStillCurrent()) {
        return
      }

      if (attempt > 0 && roomId && findPendingPeerBotInvite(roomId, ids)) {
        return
      }

      const settled = await Promise.allSettled(ids.map(id => loadMatrixPeerBots(id, undefined, { background: true })))

      if (!isStillCurrent()) {
        return
      }

      if (!roomId || findPendingPeerBotInvite(roomId, ids)) {
        return
      }

      const results = settled.map(entry => (entry.status === 'fulfilled' ? entry.value : undefined))
      const allDisabled = results.length > 0 && results.every(result => result && !result.ok && result.code === 'disabled')
      const anyRateLimited = results.some(result => result && !result.ok && result.code === 'rate_limited')

      if (allDisabled || anyRateLimited) {
        return
      }

      const nextDelayMs = PEER_BOT_INVITE_RETRY_DELAYS_MS[attempt]

      if (nextDelayMs === undefined) {
        return
      }

      clearRetryTimer()
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        void runWave(attempt + 1)
      }, nextDelayMs)
    }

    void runWave(0)

    return () => {
      cancelled = true
      clearRetryTimer()
      unsubscribe()
    }
  }, [domainEnabled, eligible, idsKey, ownerDeviceId, ownerUserId, roomId, store.deviceId, store.generation, store.owner])
}

/**
 * Inside an invitation: a friend's assistant asked to chat with one of the owner's assistants.
 * "Review & accept" opens the accept form (cost and loop limits said first); "Decline" ends the
 * request. The invitation's own Accept / Decline / Decline & block stay as they are.
 */
export function PendingPeerBotInviteBanner({ room, snapshot }: { room: MatrixRoom; snapshot: MatrixSnapshot }) {
  const copy = useBotCommsCopy()
  usePeerBotInviteDiscovery(snapshot, room.inviterId, room.id)
  const match = usePendingPeerBotInvite(snapshot, room.id)

  if (!match) {
    return null
  }

  return (
    <PendingPeerBotInviteCard
      assistantId={match.assistantId}
      copy={copy}
      key={JSON.stringify([snapshot.identity?.userId, snapshot.identity?.deviceId, match.assistantId, room.id])}
      peerRoom={match.room}
      snapshot={snapshot}
    />
  )
}

function PendingPeerBotInviteCard({
  assistantId,
  copy,
  peerRoom,
  snapshot
}: {
  assistantId: string
  copy: BotCommsCopy
  peerRoom: MatrixPeerBotRoom
  snapshot: MatrixSnapshot
}) {
  const peer = useMatrixPeerBots(snapshot, assistantId, undefined, { revalidateOnMount: false })
  const [dialog, setDialog] = useState<'accept' | 'decline'>()
  const agent = (snapshot.agents ?? []).find(each => each.principal === assistantId)
  const assistantName = agent?.name?.trim() || copy.yourAssistant
  const owner = peerOwnerName(snapshot, peerRoom)
  const busy = peer.roomActions[peerRoom.room]?.status === 'submitting'
  const ready = snapshot.state === 'ready'

  return (
    <div
      aria-label={copy.peerInviteTitle}
      className="rounded-lg border border-(--atum-line) px-3 py-2"
      data-peer-bot-invite={peerRoom.room}
      role="group"
    >
      <p className="flex items-center gap-1.5 text-(length:--atum-t-control) font-medium text-(--atum-ink)">
        <Messages aria-hidden className="size-4 shrink-0" />
        {copy.peerInviteTitle}
      </p>
      <p className="mt-0.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.peerInviteBody(owner, assistantName)}</p>
      <p className="mt-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-peer-bot-invite-disclosure>
        {copy.peerEachPays} {copy.peerDisclosure(peerRoom.maxDepth, PEER_BOT_DAILY_TURNS_DEFAULT)}
      </p>
      <div className="mt-2 flex gap-3">
        <Button data-peer-bot-invite-accept disabled={!ready || busy} onClick={() => setDialog('accept')} size="sm">
          {copy.peerReview}
        </Button>
        <Button data-peer-bot-invite-decline disabled={!ready || busy} onClick={() => setDialog('decline')} size="sm" variant="text">
          {copy.peerDecline}
        </Button>
      </div>
      {dialog === 'accept' && (
        <Suspense fallback={null}>
          <LazyPeerBotAcceptDialog
            assistantName={assistantName}
            onClose={() => setDialog(undefined)}
            peer={peer}
            room={peerRoom}
            snapshot={snapshot}
          />
        </Suspense>
      )}
      {dialog === 'decline' && (
        <Suspense fallback={null}>
          <LazyPeerBotRevokeDialog mode="decline" onClose={() => setDialog(undefined)} peer={peer} room={peerRoom} snapshot={snapshot} />
        </Suspense>
      )}
    </div>
  )
}
