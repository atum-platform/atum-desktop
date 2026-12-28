import { useStore } from '@nanostores/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { Users } from '@/lib/icons-core'

import type { MatrixCommand, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { matrixBlockableInviter } from '../../shared/matrix-invitation'

import { $matrixAppFaceUsers, matrixAvatarFace } from './avatar-face'
import { useConversationCopy } from './conversation-copy'
import { runMatrixCommand } from './text-document-actions'
import { InviteAttributionCard } from './verified-assistant'

const LazyPendingPeerBotInviteBanner = lazy(() =>
  import('./assistant-card/peer-bot-invite-banner').then(module => ({ default: module.PendingPeerBotInviteBanner }))
)

export function useConversationAction() {
  const live = useRef(true)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const run = (command: MatrixCommand, done: () => void = () => {}) => {
    if (busy.current) { return }
    busy.current = true; setPending(true); setError(false)
    void runMatrixCommand(command)
      .then(() => { if (live.current) { done() } })
      .catch(() => { if (live.current) { setError(true) } })
      .finally(() => { busy.current = false; if (live.current) { setPending(false) } })
  }
  return { pending, error, run }
}

export function ConversationMembership({ onPartialFailure, room, snapshot }: {
  onPartialFailure?: (cause: unknown) => void; room: MatrixRoom; snapshot: MatrixSnapshot
}) {
  const copy = useConversationCopy()
  const action = useConversationAction()
  const [declining, setDeclining] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const ready = snapshot.state === 'ready' && !action.pending
  const canDeclineAndBlock = room.membership === 'invite' && room.roomType !== MATRIX_ASSISTANT_ROOM_TYPE && matrixBlockableInviter(snapshot, room.inviterId)
  const inviterLabel = room.inviterName && room.inviterId && room.inviterName !== room.inviterId ? `${room.inviterName} (${room.inviterId})` : (room.inviterId ?? '')
  useEffect(() => { if (blocking && !canDeclineAndBlock) { setBlocking(false) } }, [blocking, canDeclineAndBlock])

  if (room.membership !== 'invite') { return <NoticeBand tone="notice">{copy.noMembership}</NoticeBand> }

  return (
    <section aria-label={copy.invited} className="flex flex-col gap-2 px-4 py-2" data-matrix-membership>
      <InviteAttributionCard room={room} snapshot={snapshot} />
      <Suspense fallback={null}>
        <LazyPendingPeerBotInviteBanner room={room} snapshot={snapshot} />
      </Suspense>
      <Button disabled={!ready} onClick={() => action.run({ kind: 'join', roomId: room.id })}>{copy.accept}</Button>
      {declining ? (
        <div className="flex gap-2">
          <Button disabled={!ready} onClick={() => action.run({ kind: 'leave', roomId: room.id })} size="sm" variant="destructive">{copy.confirmDecline}</Button>
          <Button disabled={action.pending} onClick={() => setDeclining(false)} size="sm" variant="text">{copy.cancel}</Button>
        </div>
      ) : (
        <Button disabled={!ready} onClick={() => setDeclining(true)} size="sm" variant="text">{copy.decline}</Button>
      )}
      {canDeclineAndBlock && (
        <Button disabled={!ready} onClick={() => setBlocking(true)} size="sm" variant="textDestructive">{copy.declineAndBlock}</Button>
      )}
      {action.error && <NoticeBand role="alert" tone="failure">{copy.error}</NoticeBand>}
      {blocking && canDeclineAndBlock && (
        <ConfirmDialog
          cancelLabel={copy.cancel} confirmLabel={copy.declineAndBlock} description={copy.declineAndBlockNotice(inviterLabel)}
          destructive onClose={() => setBlocking(false)} onConfirm={async () => {
            try { await runMatrixCommand({ kind: 'declineAndBlock', roomId: room.id, userId: room.inviterId! }) }
            catch (error) {
              if (error instanceof Error && error.message.includes('matrix_invitation_blocked_not_declined')) {
                if (onPartialFailure) { setBlocking(false); onPartialFailure(error); return }
                throw new Error(copy.declineAndBlockPartial)
              }
              throw new Error(copy.error)
            }
          }} open
          title={copy.confirmDeclineAndBlock}
        />
      )}
    </section>
  )
}

export const matrixMemberCount = (snapshot: MatrixSnapshot) =>
  (snapshot.members ?? []).filter(m => m.membership !== 'ban').length

export function MatrixMembersButton({ onOpen, snapshot }: { onOpen(): void; snapshot: MatrixSnapshot }) {
  const copy = useConversationCopy()
  const label = `${copy.members} (${matrixMemberCount(snapshot)})`
  const owner = snapshot.identity?.userId
  const people = (snapshot.members ?? []).filter(m => m.membership === 'join' && m.userId !== owner)
  const visible = people.slice(0, 3)
  const extra = Math.max(0, people.length - visible.length)
  const appUsers = useStore($matrixAppFaceUsers)
  return (
    <Tip label={label}>
      <button aria-label={label} className="atum-icon-btn atum-members-stack flex h-7 min-w-7 items-center justify-center rounded-full px-1"
        data-matrix-members onClick={onOpen} type="button">
        {visible.length ? (
          <span aria-hidden className="flex -space-x-1.5" data-matrix-member-avatars>
            {visible.map(m => (
              <AtumAssistantAvatar className="size-5 shrink-0 rounded-full text-[0.5625rem]" face={matrixAvatarFace(m.userId, appUsers)} id={m.userId} key={m.userId} name={m.name} />
            ))}
            {extra > 0 && <span className="atum-avatar grid size-5 place-items-center bg-(--atum-sunk) text-[0.5rem] font-semibold text-(--atum-ink-muted)">+{extra}</span>}
          </span>
        ) : <Users aria-hidden className="size-4" />}
      </button>
    </Tip>
  )
}
