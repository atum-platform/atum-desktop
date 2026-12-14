import { useStore } from '@nanostores/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'

import { AtumSegmented } from '@/components/ui/atum-segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ChevronRight, Lock, Messages } from '@/lib/icons'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import {
  isValidPeerBotAgentMxid,
  isValidPeerBotDailyTurns,
  isValidPeerBotHumanMxid,
  type MatrixPeerBotErrorCode,
  type MatrixPeerBotRoom,
  PEER_BOT_DAILY_TURNS_DEFAULT,
  PEER_BOT_DAILY_TURNS_MAX,
  PEER_BOT_DAILY_TURNS_MIN,
  PEER_BOT_SCOPE_MAX
} from '../../../shared/matrix-peer-bots'
import { useMatrixAgentAttribution } from '../agent-attribution-store'
import { agentRuntimePrincipal } from '../agent-runtime-principal'
import { type BotCommsCopy, useBotCommsCopy } from '../bot-comms-copy'
import {
  $matrixPeerBots,
  bindMatrixPeerBotsOwner,
  findPendingPeerBotInvite,
  loadMatrixPeerBots,
  useMatrixPeerBots,
  type UseMatrixPeerBotsResult,
  usePeerBotProposalDraft,
  usePendingPeerBotInvite
} from '../peer-bots-store'
import { attributionEligible, verifiedAssistantLabel, VerifiedAssistantPill } from '../verified-assistant'

import { friendName, FriendPicker } from './friend-picker'
import { RowGlyph } from './row-glyph'

const DEPTH_OPTIONS = ['1', '2', '3'] as const

function peerErrorText(copy: BotCommsCopy, code: MatrixPeerBotErrorCode, retryAfterSeconds?: number): string {
  const base = copy.peerErrors[code]

  return code === 'rate_limited' && retryAfterSeconds ? `${base} ${copy.tryAgainIn(retryAfterSeconds)}` : base
}

/** Who the other side is: the platform's name for them, a known chat's name, else their ID. */
function peerOwnerName(snapshot: MatrixSnapshot, room: MatrixPeerBotRoom): string {
  return room.peerOwnerDisplayName?.trim() || friendName(snapshot, room.peerOwnerMxid)
}

function parseTurns(text: string): number | undefined {
  if (!/^\d{1,3}$/.test(text.trim())) {
    return undefined
  }

  const value = Number(text.trim())

  return isValidPeerBotDailyTurns(value) ? value : undefined
}

/**
 * MSG-SLICE-5 "Bot-to-bot chats": this assistant's chats with friends' assistants, grouped as
 * needs your approval, waiting for the other owner, active, and ended. Every state is said as
 * itself (loading, none, not available for this account, failure with Retry); each owner pays
 * for their own assistant, and only the owner's own private instructions are ever shown.
 */
export function PeerBotsRow({
  agent,
  name,
  snapshot
}: {
  agent: MatrixAgentView
  name: string
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const agentPrincipal = agentRuntimePrincipal(agent)
  const peer = useMatrixPeerBots(snapshot, agentPrincipal)
  const [open, setOpen] = useState(false)
  const wasOpenedRef = useRef(false)
  const status = peer.list.status
  const live = peer.rooms.filter(room => room.state !== 'revoked').length
  const incoming = peer.grouped.pendingIncoming.length

  useEffect(() => {
    wasOpenedRef.current = false
  }, [agentPrincipal])

  const value =
    status === 'disabled'
      ? copy.guestsOff
      : status === 'error' && peer.rooms.length === 0
        ? copy.retry
        : status === 'ready' || peer.rooms.length > 0
          ? live > 0
            ? copy.peerCount(live)
            : copy.peerNone
          : '…'

  return (
    <>
      <button
        aria-expanded={open}
        className="atum-settings-row atum-settings-link"
        data-assistant-card-peer-bots
        onClick={() => {
          setOpen(current => {
            const next = !current

            if (next && wasOpenedRef.current) {
              void peer.reload({ background: true })
            }

            if (next) {
              wasOpenedRef.current = true
            }

            return next
          })
        }}
        type="button"
      >
        <RowGlyph icon={Messages} />
        <span className="atum-settings-row-title min-w-0 flex-1">{copy.peerRow}</span>
        {incoming > 0 && (
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--atum-attention)" data-peer-bots-attention />
        )}
        <span className="atum-card-row-value" data-peer-bots-value={status}>
          {value}
        </span>
        <ChevronRight aria-hidden className="atum-settings-chevron" data-open={open || undefined} />
      </button>
      {open && <PeerBotsPanel assistantName={name} copy={copy} peer={peer} snapshot={snapshot} />}
    </>
  )
}

type PanelDialog =
  | { kind: 'propose' }
  | { kind: 'accept'; room: MatrixPeerBotRoom }
  | { kind: 'end'; room: MatrixPeerBotRoom }
  | { kind: 'decline'; room: MatrixPeerBotRoom }

export function PeerBotsPanel({
  assistantName,
  copy,
  peer,
  snapshot
}: {
  assistantName: string
  copy: BotCommsCopy
  peer: UseMatrixPeerBotsResult
  snapshot: MatrixSnapshot
}) {
  const [dialog, setDialog] = useState<PanelDialog>()
  const { list, grouped } = peer
  const status = list.status
  const ready = snapshot.state === 'ready'

  if (status === 'disabled') {
    return (
      <div className="px-3.5 pb-3" data-peer-bots-panel data-peer-bots-state="disabled">
        <Caption data-peer-bots-disabled>{copy.peerDisabled}</Caption>
      </div>
    )
  }

  const failure =
    status === 'error' ? (
      <div className="flex items-center gap-2 py-1.5" data-error-code={list.code} data-peer-bots-error role="alert">
        <span className="min-w-0 flex-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
          {copy.peerLoadFailed}
          {list.code === 'rate_limited' && list.retryAfterSeconds ? ` ${copy.tryAgainIn(list.retryAfterSeconds)}` : ''}
        </span>
        <Button onClick={() => void peer.reload()} size="inline" variant="textStrong">
          {copy.retry}
        </Button>
      </div>
    ) : null

  const sections: Array<{ key: string; title: string; rooms: readonly MatrixPeerBotRoom[] }> = [
    { key: 'incoming', title: copy.peerIncoming, rooms: grouped.pendingIncoming },
    { key: 'outgoing', title: copy.peerOutgoing, rooms: grouped.pendingOutgoing },
    { key: 'active', title: copy.peerActive, rooms: grouped.active }
  ]

  const row = (room: MatrixPeerBotRoom) => (
    <PeerBotRoomItem
      copy={copy}
      key={room.room}
      onAccept={() => setDialog({ kind: 'accept', room })}
      onDecline={() => setDialog({ kind: 'decline', room })}
      onEnd={() => setDialog({ kind: 'end', room })}
      peer={peer}
      ready={ready}
      room={room}
      snapshot={snapshot}
    />
  )

  return (
    <div className="space-y-2 px-3.5 pb-3" data-peer-bots-panel data-peer-bots-state={status}>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-peer-bots-each-pays>
        {copy.peerEachPays}
      </p>
      {failure}
      {peer.rooms.length === 0 ? (
        failure ? null : status === 'ready' ? (
          <Caption data-peer-bots-empty>{copy.peerEmpty}</Caption>
        ) : (
          <Caption data-peer-bots-loading>{copy.peerLoading}</Caption>
        )
      ) : (
        <>
          {sections.map(section =>
            section.rooms.length > 0 ? (
              <section data-peer-bots-section={section.key} key={section.key}>
                <h4 className="pt-1 text-(length:--atum-t-label) font-medium text-(--atum-ink-muted)">{section.title}</h4>
                <ul className="divide-y divide-(--atum-line)">{section.rooms.map(row)}</ul>
              </section>
            ) : null
          )}
          {grouped.revoked.length > 0 && (
            <details data-peer-bots-section="revoked">
              <summary className="cursor-pointer pt-1 text-(length:--atum-t-label) font-medium text-(--atum-ink-muted)">
                {copy.peerRevoked} ({grouped.revoked.length})
              </summary>
              <ul className="divide-y divide-(--atum-line)">{grouped.revoked.map(row)}</ul>
            </details>
          )}
        </>
      )}
      <Button
        data-peer-bots-propose
        disabled={!ready}
        onClick={() => setDialog({ kind: 'propose' })}
        size="sm"
        type="button"
        variant="secondary"
      >
        {copy.peerPropose}
      </Button>
      {dialog?.kind === 'propose' && (
        <PeerBotProposeDialog assistantName={assistantName} onClose={() => setDialog(undefined)} peer={peer} snapshot={snapshot} />
      )}
      {dialog?.kind === 'accept' && (
        <PeerBotAcceptDialog
          assistantName={assistantName}
          onClose={() => setDialog(undefined)}
          peer={peer}
          room={dialog.room}
          snapshot={snapshot}
        />
      )}
      {(dialog?.kind === 'end' || dialog?.kind === 'decline') && (
        <PeerBotRevokeDialog
          mode={dialog.kind}
          onClose={() => setDialog(undefined)}
          peer={peer}
          room={dialog.room}
          snapshot={snapshot}
        />
      )}
    </div>
  )
}

function PeerBotRoomItem({
  copy,
  onAccept,
  onDecline,
  onEnd,
  peer,
  ready,
  room,
  snapshot
}: {
  copy: BotCommsCopy
  onAccept(): void
  onDecline(): void
  onEnd(): void
  peer: UseMatrixPeerBotsResult
  ready: boolean
  room: MatrixPeerBotRoom
  snapshot: MatrixSnapshot
}) {
  const action = peer.roomActions[room.room]
  const busy = action?.status === 'submitting'
  const incoming = room.state === 'pending_peer' && room.role === 'peer'

  return (
    <li className="py-2" data-peer-bot-room={room.room} data-peer-bot-state={room.state}>
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">
            {copy.peerWith(peerOwnerName(snapshot, room))}
          </span>
          <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">
            {copy.peerLimits(room.myDailyTurns, room.maxDepth)}
            {room.fundingReady === false && room.state !== 'revoked' ? ` · ${copy.peerFundingPending}` : ''}
          </span>
          {room.myScope && (
            <span
              className="mt-0.5 flex items-start gap-1 text-(length:--atum-t-caption) text-(--atum-ink-faint)"
              data-peer-bot-my-scope
              title={copy.peerScopePrivate}
            >
              <Lock aria-label={copy.peerScopePrivate} className="mt-0.5 size-3 shrink-0" />
              <span className="line-clamp-2 min-w-0">{room.myScope}</span>
            </span>
          )}
        </span>
        {room.state !== 'revoked' && (
          <span className="flex shrink-0 items-center gap-3">
            {incoming && (
              <Button data-peer-bot-accept disabled={!ready || busy} onClick={onAccept} size="inline" variant="textStrong">
                {copy.peerAccept}
              </Button>
            )}
            <Button
              data-peer-bot-end
              disabled={!ready || busy}
              onClick={incoming ? onDecline : onEnd}
              size="inline"
              variant="textDestructive"
            >
              {incoming ? copy.peerDecline : copy.peerEnd}
            </Button>
          </span>
        )}
      </div>
      {action?.status === 'error' && (
        <p className="pt-1 text-(length:--atum-t-caption) text-(--atum-danger)" data-error-code={action.code} role="alert">
          {peerErrorText(copy, action.code, action.retryAfterSeconds)}
        </p>
      )}
    </li>
  )
}

function Caption({ children, ...data }: { children: ReactNode; [key: `data-${string}`]: unknown }) {
  return (
    <p className="py-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" {...data}>
      {children}
    </p>
  )
}

/** The cost and loop-safety words every bot-to-bot form shows before it writes anything (S7). */
function PeerBotDisclosure({ copy, depth, turns }: { copy: BotCommsCopy; depth: number; turns: number }) {
  return (
    <div className="rounded-md bg-(--atum-sunk) px-3 py-2 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-peer-bot-disclosure>
      <p className="font-medium text-(--atum-ink)" data-peer-bot-each-pays>
        {copy.peerEachPays}
      </p>
      <p className="mt-0.5">{copy.peerDisclosure(depth, turns)}</p>
    </div>
  )
}

function ScopeField({
  copy,
  disabled,
  onChange,
  value
}: {
  copy: BotCommsCopy
  disabled: boolean
  onChange(value: string): void
  value: string
}) {
  const id = useId()

  return (
    <div className="space-y-1">
      <label className="flex items-center gap-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" htmlFor={id}>
        <span>{copy.peerScopeLabel}</span>
      </label>
      <Textarea
        aria-describedby={`${id}-private`}
        data-peer-bot-scope
        disabled={disabled}
        id={id}
        maxLength={PEER_BOT_SCOPE_MAX}
        onChange={event => onChange(event.target.value)}
        placeholder={copy.peerScopePlaceholder}
        rows={2}
        value={value}
      />
      <p
        className="flex items-center gap-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
        data-peer-bot-scope-private
        id={`${id}-private`}
      >
        <Lock aria-hidden className="size-3 shrink-0" />
        {copy.peerScopePrivate}
      </p>
    </div>
  )
}

function TurnsField({
  copy,
  disabled,
  invalid,
  onChange,
  value
}: {
  copy: BotCommsCopy
  disabled: boolean
  invalid: boolean
  onChange(value: string): void
  value: string
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.peerTurnsLabel}</span>
      <Input
        aria-invalid={invalid || undefined}
        data-peer-bot-turns
        disabled={disabled}
        inputMode="numeric"
        max={PEER_BOT_DAILY_TURNS_MAX}
        min={PEER_BOT_DAILY_TURNS_MIN}
        onChange={event => onChange(event.target.value)}
        type="number"
        value={value}
      />
      {invalid && (
        <span className="block text-(length:--atum-t-caption) text-(--atum-danger)" role="alert">
          {copy.peerTurnsInvalid}
        </span>
      )}
    </label>
  )
}

/**
 * "Start a bot-to-bot chat…": the other owner, then (folded) their assistant, the daily reply cap,
 * the replies-in-a-row limit and the owner's private instructions. One idempotency key per
 * attempt: a retry of the same request reuses it; changing any field makes a new one.
 */
export function PeerBotProposeDialog({
  assistantName,
  onClose,
  peer,
  snapshot
}: {
  assistantName: string
  onClose(): void
  peer: UseMatrixPeerBotsResult
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const ownerUserId = snapshot.identity?.userId ?? ''
  const proposal = usePeerBotProposalDraft()
  const { draft, updateDraft } = proposal
  const [turnsText, setTurnsText] = useState(String(PEER_BOT_DAILY_TURNS_DEFAULT))
  const [agentText, setAgentText] = useState('')
  const [tried, setTried] = useState(false)
  const [error, setError] = useState<{ code: MatrixPeerBotErrorCode; retryAfterSeconds?: number }>()
  const submitting = peer.proposeState.status === 'submitting'
  const { resetProposeState } = peer

  useEffect(() => {
    resetProposeState()
  }, [resetProposeState])

  const validOwner = useCallback(
    (userId: string) => isValidPeerBotHumanMxid(userId, { ownerMxid: ownerUserId || undefined }),
    [ownerUserId]
  )

  const turns = parseTurns(turnsText)
  const agentValid = agentText.trim() === '' || isValidPeerBotAgentMxid(agentText.trim())

  const submit = async () => {
    setTried(true)

    if (submitting || !draft.peerOwnerMxid || turns === undefined || !agentValid) {
      return
    }

    setError(undefined)
    // The hook adds this assistant's ID; the draft keeps the stable request ID across retries.
    const { action: _action, assistantId: _assistantId, ...request } = proposal.toRequest('')
    const result = await peer.propose(request)

    if (result.ok) {
      proposal.markSucceeded()
      onClose()
    } else {
      setError({ code: result.code, ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}) })
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !submitting && onClose()} open>
      <DialogContent className="z-[150] max-w-lg" data-peer-bot-propose-dialog overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{copy.peerProposeTitle(assistantName)}</DialogTitle>
          <DialogDescription>{copy.peerProposeSubtitle}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          data-peer-bot-propose-form
          data-request-id={draft.requestId}
          noValidate
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          {error && (
            <NoticeBand data-error-code={error.code} data-peer-bot-propose-error role="alert" tone="failure">
              {peerErrorText(copy, error.code, error.retryAfterSeconds)}
            </NoticeBand>
          )}
          <FriendPicker
            disabled={submitting}
            invalid={tried && !draft.peerOwnerMxid ? copy.friendInvalid : undefined}
            label={copy.peerOwnerLabel}
            onChange={peerOwnerMxid => updateDraft({ peerOwnerMxid })}
            placeholder={copy.friendPlaceholder}
            snapshot={snapshot}
            validate={validOwner}
            value={draft.peerOwnerMxid}
          />
          <div className="space-y-1.5">
            <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.peerDepthLabel}</span>
            <AtumSegmented<(typeof DEPTH_OPTIONS)[number]>
              disabled={submitting}
              label={copy.peerDepthLabel}
              onChange={depth => updateDraft({ maxDepth: Number(depth) })}
              options={DEPTH_OPTIONS.map(depth => ({ id: depth, label: copy.peerDepthOption(Number(depth)) }))}
              value={String(draft.maxDepth) as (typeof DEPTH_OPTIONS)[number]}
            />
          </div>
          <TurnsField
            copy={copy}
            disabled={submitting}
            invalid={turns === undefined}
            onChange={text => {
              setTurnsText(text)
              const parsed = parseTurns(text)

              if (parsed !== undefined) {
                updateDraft({ dailyTurns: parsed })
              }
            }}
            value={turnsText}
          />
          <ScopeField copy={copy} disabled={submitting} onChange={scope => updateDraft({ scope })} value={draft.scope} />
          <details data-peer-bot-more>
            <summary className="cursor-pointer text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.peerMore}</summary>
            <label className="mt-2 block space-y-1">
              <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.peerAgentLabel}</span>
              <Input
                aria-invalid={!agentValid || undefined}
                data-peer-bot-agent
                disabled={submitting}
                onChange={event => {
                  const text = event.target.value
                  setAgentText(text)
                  const trimmed = text.trim()
                  updateDraft({ peerAgentMxid: trimmed && isValidPeerBotAgentMxid(trimmed) ? trimmed : null })
                }}
                placeholder="@agent-…:atumplatform.com"
                spellCheck={false}
                value={agentText}
              />
              <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">
                {agentValid ? copy.peerAgentHelp : copy.peerAgentInvalid}
              </span>
            </label>
          </details>
          <PeerBotDisclosure copy={copy} depth={draft.maxDepth} turns={turns ?? draft.dailyTurns} />
          <DialogFooter>
            <Button disabled={submitting} onClick={onClose} type="button" variant="ghost">
              {copy.cancel}
            </Button>
            <Button data-peer-bot-propose-send disabled={submitting || snapshot.state !== 'ready'} type="submit">
              {submitting ? copy.peerSending : copy.peerSend}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Accepting an incoming request: who asked (their assistant verified by the platform when it
 * can be), the replies-in-a-row limit they set, and this owner's own daily cap and private
 * instructions, with the same "each owner pays" words.
 */
export function PeerBotAcceptDialog({
  assistantName,
  onAccepted,
  onClose,
  peer,
  room,
  snapshot
}: {
  assistantName: string
  onAccepted?(): void
  onClose(): void
  peer: UseMatrixPeerBotsResult
  room: MatrixPeerBotRoom
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const [turnsText, setTurnsText] = useState(String(PEER_BOT_DAILY_TURNS_DEFAULT))
  const [scope, setScope] = useState('')
  const [error, setError] = useState<{ code: MatrixPeerBotErrorCode; retryAfterSeconds?: number }>()
  const action = peer.roomActions[room.room]
  const submitting = action?.status === 'submitting'
  const turns = parseTurns(turnsText)
  const owner = peerOwnerName(snapshot, room)
  const agentMxid = room.peerAgentMxid ?? undefined
  const eligible = attributionEligible(snapshot, agentMxid)
  const attribution = useMatrixAgentAttribution(snapshot, eligible ? [agentMxid] : [])
  const entry = eligible ? attribution.get(agentMxid) : undefined

  const submit = async () => {
    if (submitting || turns === undefined) {
      return
    }

    setError(undefined)
    const trimmed = scope.trim()
    const result = await peer.accept({ roomId: room.room, dailyTurns: turns, scope: trimmed ? trimmed : null })

    if (result.ok) {
      onAccepted?.()
      onClose()
    } else {
      setError({ code: result.code, ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}) })
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !submitting && onClose()} open>
      <DialogContent className="z-[150] max-w-lg" data-peer-bot-accept-dialog overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{copy.peerAcceptTitle}</DialogTitle>
          <DialogDescription>{copy.peerAcceptFrom(owner)}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          noValidate
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          {error && (
            <NoticeBand data-error-code={error.code} data-peer-bot-accept-error role="alert" tone="failure">
              {peerErrorText(copy, error.code, error.retryAfterSeconds)}
            </NoticeBand>
          )}
          <div className="space-y-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
            {entry?.status === 'verified' && (
              <VerifiedAssistantPill
                label={verifiedAssistantLabel(copy, entry.data, snapshot.identity?.userId)}
                prefix={copy.verified}
              />
            )}
            <p className="font-mono select-text">{room.peerOwnerMxid}</p>
            <p data-peer-bot-accept-as>{copy.peerAcceptAs(assistantName)}</p>
            <p data-peer-bot-accept-depth>{copy.peerAcceptDepthFixed(room.maxDepth)}</p>
          </div>
          <TurnsField copy={copy} disabled={submitting} invalid={turns === undefined} onChange={setTurnsText} value={turnsText} />
          <ScopeField copy={copy} disabled={submitting} onChange={setScope} value={scope} />
          <PeerBotDisclosure copy={copy} depth={room.maxDepth} turns={turns ?? PEER_BOT_DAILY_TURNS_DEFAULT} />
          <DialogFooter>
            <Button disabled={submitting} onClick={onClose} type="button" variant="ghost">
              {copy.cancel}
            </Button>
            <Button data-peer-bot-accept-confirm disabled={submitting || snapshot.state !== 'ready'} type="submit">
              {submitting ? copy.peerAccepting : copy.peerAcceptConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Ending (or declining) a bot-to-bot chat, with "Also remove my assistant from the chat" on by default. */
export function PeerBotRevokeDialog({
  mode,
  onClose,
  peer,
  room,
  snapshot
}: {
  mode: 'decline' | 'end'
  onClose(): void
  peer: UseMatrixPeerBotsResult
  room: MatrixPeerBotRoom
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const checkboxId = useId()
  const [leaveRoom, setLeaveRoom] = useState(true)
  const [error, setError] = useState<{ code: MatrixPeerBotErrorCode; retryAfterSeconds?: number }>()
  const submitting = peer.roomActions[room.room]?.status === 'submitting'
  const owner = peerOwnerName(snapshot, room)
  const decline = mode === 'decline'

  const confirm = async () => {
    if (submitting) {
      return
    }

    setError(undefined)
    const result = await peer.revoke({ roomId: room.room, leaveRoom })

    if (result.ok) {
      onClose()
    } else {
      setError({ code: result.code, ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}) })
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !submitting && onClose()} open>
      <DialogContent className="z-[150] max-w-md" data-peer-bot-revoke-dialog={mode} overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{decline ? copy.peerDeclineTitle : copy.peerRevokeTitle}</DialogTitle>
          <DialogDescription>{decline ? copy.peerDeclineBody(owner) : copy.peerRevokeBody(owner)}</DialogDescription>
        </DialogHeader>
        {error && (
          <NoticeBand data-error-code={error.code} data-peer-bot-revoke-error role="alert" tone="failure">
            {peerErrorText(copy, error.code, error.retryAfterSeconds)}
          </NoticeBand>
        )}
        <label className="flex items-center gap-2 text-(length:--atum-t-control) text-(--atum-ink)" htmlFor={checkboxId}>
          <Checkbox
            checked={leaveRoom}
            data-peer-bot-leave-room
            disabled={submitting}
            id={checkboxId}
            onCheckedChange={value => setLeaveRoom(value === true)}
          />
          {copy.peerRevokeLeave}
        </label>
        <DialogFooter>
          <Button disabled={submitting} onClick={onClose} type="button" variant="ghost">
            {copy.cancel}
          </Button>
          <Button
            data-peer-bot-revoke-confirm
            disabled={submitting || snapshot.state !== 'ready'}
            onClick={() => void confirm()}
            type="button"
            variant="destructive"
          >
            {submitting ? copy.peerRevoking : decline ? copy.peerDecline : copy.peerRevokeConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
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

  const agentPrincipals = (snapshot.agents ?? [])
    .map(agent => agentRuntimePrincipal(agent))
    .filter((id): id is string => Boolean(id))

  const idsKey = agentPrincipals.join(',')

  useEffect(() => {
    if (ownerUserId) {
      bindMatrixPeerBotsOwner({ userId: ownerUserId, deviceId: ownerDeviceId })
    } else if (snapshot.state === 'signed_out') {
      bindMatrixPeerBotsOwner(null)
    }
  }, [ownerDeviceId, ownerUserId, snapshot.state])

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
      } else if (roomId && findPendingPeerBotInvite(roomId)) {
        clearRetryTimer()
      }
    })

    const runWave = async (attempt: number): Promise<void> => {
      if (!isStillCurrent()) {
        return
      }

      if (attempt > 0 && roomId && findPendingPeerBotInvite(roomId)) {
        return
      }

      const settled = await Promise.allSettled(ids.map(id => loadMatrixPeerBots(id, undefined, { background: true })))

      if (!isStillCurrent()) {
        return
      }

      if (!roomId || findPendingPeerBotInvite(roomId)) {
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

  return <PendingPeerBotInviteCard assistantId={match.assistantId} copy={copy} peerRoom={match.room} snapshot={snapshot} />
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
        <PeerBotAcceptDialog
          assistantName={assistantName}
          onClose={() => setDialog(undefined)}
          peer={peer}
          room={peerRoom}
          snapshot={snapshot}
        />
      )}
      {dialog === 'decline' && (
        <PeerBotRevokeDialog mode="decline" onClose={() => setDialog(undefined)} peer={peer} room={peerRoom} snapshot={snapshot} />
      )}
    </div>
  )
}
