import { useStore } from '@nanostores/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { VerifiedMark } from '@/components/verified-mark'
import { useI18n } from '@/i18n'
import { AlertCircle, EyeOff, Flag, MoreHorizontal, Plus, Trash2, Users } from '@/lib/icons'

import { appLocalizedCopy } from '../../shared/app-catalog'
import type { MatrixCommand, MatrixMember, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { matrixBlockableInviter } from '../../shared/matrix-invitation'
import { accountVerificationTier } from '../../shared/verification'

import { useAppCopy } from './app-copy'
import { $matrixAppFaceUsers, matrixAvatarFace } from './avatar-face'
import { useChatCopy } from './chat-copy'
import { matrixChatTitle } from './chat-title'
import { useConversationCopy } from './conversation-copy'
import { focusDialogField, MatrixDialogHeader } from './dialog-header'
import { type MatrixGroupDetailField, MatrixGroupDetailsHeader } from './group-details'
import { useGroupPickerCopy } from './group-picker-copy'
import { useModerationCopy } from './moderation-copy'
import { useMatrixHandleContacts } from './person-handle-contacts'
import { useMatrixHandles } from './person-handles'
import { matrixMemberLabel } from './person-name'
import { personalGroupDetails, reportablePerson } from './roster-model'
import { runMatrixCommand } from './text-document-actions'
import { InviteAttributionCard } from './verified-assistant'

const LazyMatrixAddMembers = lazy(() =>
  import('./add-members').then(module => ({ default: module.MatrixAddMembers }))
)
const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)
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

function MatrixAppBotInvites({ room, snapshot }: { room: MatrixRoom; snapshot: MatrixSnapshot }) {
  const { locale } = useI18n()
  const appCopy = useAppCopy()
  const [pending, setPending] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const apps = (snapshot.apps?.apps ?? []).filter(
    app => app.bot && !room.participants?.some(m => m.userId === app.bot!.user_id && ['join', 'invite'].includes(m.membership))
  )
  if (apps.length === 0 || room.membership !== 'join' || !room.canInvite) { return null }

  return (
    <section className="mt-4" data-app-bot-member-add>
      <h3 className="text-(length:--atum-t-body) font-medium text-(--atum-ink-muted)">{appCopy.title}</h3>
      <div className="mt-2 flex flex-col gap-2">
        {apps.map(app => {
          const bot = app.bot!
          const available = snapshot.apps?.state === 'ready' && bot.state === 'active' && Boolean(bot.device) && bot.groups && bot.consent === 'accepted' && app.link.state === 'linked'
          return (
            <div className="flex items-center gap-2" key={app.app_id}>
              <span className="min-w-0 flex-1 truncate text-sm">{bot.display_name}</span>
              <Button disabled={!available || pending !== null} onClick={() => {
                setPending(app.app_id); setFailed(false)
                void window.atumMatrix.apps?.botInvite(app.app_id, room.id).catch(() => setFailed(true)).finally(() => setPending(null))
              }} size="sm" type="button">
                {appCopy.addToGroup(appLocalizedCopy(app.name, locale, bot.display_name))}
              </Button>
              {!available && <span className="text-xs text-(--atum-ink-muted)">{bot.groups ? appCopy.groupSetupNeeded : appCopy.groupUnavailable}</span>}
            </div>
          )
        })}
      </div>
      {failed && <NoticeBand className="mt-2" role="alert" tone="failure">{appCopy.groupAddFailed}</NoticeBand>}
    </section>
  )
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

type MemberAction = { kind: 'ignore' | 'ban' | 'unban' | 'remove'; userId: string; membership: string }

export const matrixMemberCount = (snapshot: MatrixSnapshot) =>
  (snapshot.members ?? []).filter(m => m.membership !== 'ban').length

export function MatrixMembers({ onOpenChange, open, room, snapshot }: {
  onOpenChange(open: boolean): void; open: boolean; room: MatrixRoom; snapshot: MatrixSnapshot
}) {
  const copy = useConversationCopy()
  const moderation = useModerationCopy()
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const action = useConversationAction()
  const pickerCopy = useGroupPickerCopy()
  const [adding, setAdding] = useState(false)
  const [addMounted, setAddMounted] = useState(false)
  const details = personalGroupDetails(room, snapshot)
  const [editing, setEditing] = useState<MatrixGroupDetailField | null>(null)
  const [confirm, setConfirm] = useState<MemberAction | null>(null)
  const [reporting, setReporting] = useState({ open: false, userId: '' })
  const [reportMounted, setReportMounted] = useState(false)
  const ready = snapshot.state === 'ready' && !action.pending
  const joined = room.membership === 'join'
  const members: readonly MatrixMember[] = snapshot.members ?? []
  const appUsers = useStore($matrixAppFaceUsers)
  const owner = snapshot.identity?.userId
  const people = { handles: useMatrixHandles(owner), members, ownerUserId: owner, unnamed: copy.unnamed }
  useMatrixHandleContacts(owner, open ? members.map(m => m.userId) : [], Boolean(snapshot.domainEnabled))

  const target = confirm ? members.find(m => m.userId === confirm.userId) : undefined
  const targetAllowed = confirm && target && joined && (confirm.kind === 'ignore' ||
    (confirm.kind === 'ban' ? target.canBan : confirm.kind === 'unban' ? target.canUnban : target.canRemove))
  useEffect(() => { if (confirm && (!targetAllowed || target?.membership !== confirm.membership)) { setConfirm(null) } }, [confirm, targetAllowed, target?.membership])
  useEffect(() => { if (!open) { setAdding(false); setEditing(null) } }, [open])
  useEffect(() => { if (editing && !details?.[editing]) { setEditing(null) } }, [details, editing])

  const title = `${copy.members} (${matrixMemberCount(snapshot)})`
  const targetName = target ? matrixMemberLabel(target, people).name : ''
  const confirmation = confirm && {
    ignore: { title: chat.memberIgnoreTitle(targetName), description: moderation.notice, label: moderation.ignore },
    ban: { title: chat.memberBanTitle(targetName), description: moderation.banNotice, label: moderation.ban },
    unban: { title: chat.memberUnbanTitle(targetName), description: undefined, label: moderation.unban },
    remove: { title: chat.memberRemoveTitle(targetName), description: chat.memberRemoveBody, label: copy.remove }
  }[confirm.kind]

  return (
    <>
      <Dialog onOpenChange={v => { onOpenChange(v); if (!v) { setConfirm(null) } }} open={open}>
        <DialogContent aria-describedby={undefined} className="atum-sheet max-w-md" data-matrix-membership
          onEscapeKeyDown={e => { if (editing) { e.preventDefault(); setEditing(null) } }}
          onOpenAutoFocus={focusDialogField} showCloseButton={false}>
          {details ? (
            <>
              <MatrixGroupDetailsHeader details={details} editing={editing} onEditing={setEditing} room={room}
                title={matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })} />
              <h3 className="mb-1 text-(length:--atum-t-label) font-semibold text-(--atum-ink-muted)" data-matrix-members-label>{title}</h3>
            </>
          ) : <MatrixDialogHeader title={title} />}
          <ul className="-mx-2 flex flex-col">
            {members.map(member => {
              const label = matrixMemberLabel(member, people)
              const ignored = snapshot.ignoredUsers?.includes(member.userId)
              const own = member.userId === owner
              return (
                <li className="atum-row flex min-h-10 items-center gap-2.5 px-2 py-1" data-matrix-member={member.userId} key={member.userId}>
                  <AtumAssistantAvatar className="size-6 shrink-0 rounded-(--atum-r-avatar-sm,6px) text-[0.6875rem] leading-none"
                    face={matrixAvatarFace(member.userId, appUsers)} id={member.userId} name={label.name} />
                  <span className="min-w-0 flex-1" data-matrix-member-name>
                    <span className="block truncate text-(length:--atum-t-control)">
                      <span className="font-medium text-(--atum-ink)">{label.name}</span>
                      <VerifiedMark className="ms-1 align-[-0.125rem]" tier={accountVerificationTier(snapshot.officialAccounts, member.userId)} />
                    </span>
                    {label.address && <span className="block truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-person-handle>{label.address}</span>}
                  </span>
                  {(own || member.membership !== 'join' || ignored) && (
                    <span className="shrink-0 text-(length:--atum-t-label) text-(--atum-ink-muted)">
                      {own ? t.dm.you : member.membership === 'ban' ? moderation.banned : member.membership === 'invite' ? copy.invited : chat.ignored}
                    </span>
                  )}
                  {!own && joined && (
                    <DropdownMenu>
                      <Tip label={chat.memberOptions(label.name)}>
                        <DropdownMenuTrigger asChild>
                          <button aria-label={chat.memberOptions(label.name)} className="atum-icon-btn size-7 shrink-0" disabled={!ready} type="button">
                            <MoreHorizontal aria-hidden className="size-4" />
                          </button>
                        </DropdownMenuTrigger>
                      </Tip>
                      <DropdownMenuContent align="end" className="z-[140] min-w-44">
                        <DropdownMenuItem onSelect={() => ignored
                          ? action.run({ kind: 'ignore', userId: member.userId, ignored: false })
                          : setConfirm({ kind: 'ignore', userId: member.userId, membership: member.membership })}>
                          <EyeOff aria-hidden />{ignored ? moderation.unignore : moderation.ignore}
                        </DropdownMenuItem>
                        {reportablePerson(room, snapshot, member.userId) && (
                          <DropdownMenuItem data-matrix-report-person onSelect={() => { setReportMounted(true); setReporting({ open: true, userId: member.userId }) }}>
                            <Flag aria-hidden />{chat.reportPerson}
                          </DropdownMenuItem>
                        )}
                        {(member.canBan || member.canUnban) && (
                          <DropdownMenuItem onSelect={() => setConfirm({ kind: member.canUnban ? 'unban' : 'ban', userId: member.userId, membership: member.membership })}
                            variant={member.canUnban ? 'default' : 'destructive'}>
                            <AlertCircle aria-hidden />{member.canUnban ? moderation.unban : moderation.ban}
                          </DropdownMenuItem>
                        )}
                        {member.canRemove && (
                          <DropdownMenuItem onSelect={() => setConfirm({ kind: 'remove', userId: member.userId, membership: member.membership })} variant="destructive">
                            <Trash2 aria-hidden />{copy.remove}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              )
            })}
          </ul>
          {joined && <MatrixAppBotInvites room={room} snapshot={snapshot} />}
          {joined && room.canInvite && (
            <button className="atum-row mt-3 -mx-2 flex h-10 items-center gap-2.5 px-2 text-left text-(length:--atum-t-control) font-medium text-(--atum-ink) disabled:opacity-45"
              data-matrix-add-members-open disabled={!ready} onClick={() => { setAddMounted(true); setAdding(true) }} type="button">
              <span className="grid size-6 shrink-0 place-items-center rounded-(--atum-r-avatar-sm,6px) bg-(--atum-sunk) text-(--atum-ink-muted)">
                <Plus aria-hidden className="size-4" />
              </span>
              {pickerCopy.addMembers}
            </button>
          )}
          {action.error && <NoticeBand className="mt-3" role="alert" tone="failure">{copy.error}</NoticeBand>}
        </DialogContent>
      </Dialog>
      {joined && room.canInvite && (addMounted || (open && adding)) && (
        <Suspense fallback={null}>
          <LazyMatrixAddMembers members={members} onOpenChange={setAdding} open={open && adding} room={room} snapshot={snapshot} />
        </Suspense>
      )}
      {!open && action.error && (
        <Tip label={copy.error}>
          <span className="inline-flex text-destructive" role="status">
            <AlertCircle aria-hidden className="size-4" /><span className="sr-only">{copy.error}</span>
          </span>
        </Tip>
      )}
      {(reportMounted || (open && reporting.open)) && (
        <Suspense fallback={null}>
          <LazyMatrixReportDialog body={chat.reportPersonBody} onOpenChange={v => setReporting(p => ({ ...p, open: v }))}
            onReport={reason => runMatrixCommand({ kind: 'reportUser', roomId: room.id, userId: reporting.userId, ...(reason ? { reason } : {}) })}
            open={open && reporting.open} title={chat.reportPersonTitle} />
        </Suspense>
      )}
      {confirm && confirmation && (
        <ConfirmDialog cancelLabel={copy.cancel} confirmLabel={confirmation.label} description={confirmation.description}
          destructive={confirm.kind === 'ban' || confirm.kind === 'remove'} onClose={() => setConfirm(null)} onConfirm={async () => {
            const cmd: MatrixCommand = confirm.kind === 'ignore'
              ? { kind: 'ignore', userId: confirm.userId, ignored: true }
              : confirm.kind === 'remove'
                ? { kind: 'removeMember', roomId: room.id, userId: confirm.userId }
                : { kind: confirm.kind, roomId: room.id, userId: confirm.userId }
            try { await runMatrixCommand(cmd) } catch { throw new Error(copy.error) }
          }} open
          title={confirmation.title} />
      )}
    </>
  )
}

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
