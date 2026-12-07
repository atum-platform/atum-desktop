import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { ATUM_RIGHT_CARD } from '@/app/atum/panel-layout'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import { Clock, FileText, Plus, X } from '@/lib/icons'

import { companyBoardOwnerChoice, toggleCompanyBoardOwner } from '../../../../shared/matrix-company-board-ownership'
import {
  WAVE_A_DOC_KINDS,
  WAVE_A_DOC_ROOTS,
  WAVE_A_LIMITS,
  WAVE_A_PRIORITIES,
  type WaveAApprovalKind,
  type WaveABacklink,
  type WaveACard,
  type WaveACommand,
  type WaveADocKind,
  type WaveAError,
  type WaveAExecutionCategory,
  type WaveAExecutionOptions,
  type WaveAPatch
} from '../../../../shared/matrix-team-space-board-wave-a'
import { type CompanyBoardCommand, companyDesktopAdapter } from '../../company-desktop-adapter'
import { TEAM_SPACE_DETAIL_PANE_CLASS, useTeamSpaceDetailPane } from '../detail-pane'

import { ApprovalItem } from './approvals'
import {
  newRequestId,
  nextWaveAFetchToken,
  stampWaveACards,
  waveACardToken,
  type WaveAClient,
  type WaveACommandOf
} from './client'
import type { WaveABoardCopy } from './copy'
import {
  agentName,
  BallChip,
  chip,
  DueChip,
  KeyChip,
  OwnerFaces,
  PriorityMark,
  type WaveAAgent,
  type WaveAMember
} from './parts'

type Notice = { tone: 'failure' | 'notice'; text: string }

/** The existing board command's patch: status moves, the whole ownership set, or the due date. */
type NativePatch = Extract<CompanyBoardCommand, { operation: 'patch' }>['patch']

const SHORT_KEY = /^[A-Z0-9]{2,6}-[1-9][0-9]{0,18}$/u

export function normalizeShortKey(value: string, prefix = 'TSK'): string | null {
  const trimmed = value.trim().toUpperCase()
  const key = /^\d+$/u.test(trimmed) ? `${prefix}-${trimmed}` : trimmed

  return SHORT_KEY.test(key) ? key : null
}

function nextMorning(days: number): string {
  const value = new Date()
  value.setDate(value.getDate() + days)
  value.setHours(9, 0, 0, 0)

  return value.toISOString()
}

function nextMonday(): string {
  const value = new Date()
  const ahead = ((8 - value.getDay()) % 7) || 7
  value.setDate(value.getDate() + ahead)
  value.setHours(9, 0, 0, 0)

  return value.toISOString()
}

/** Which approval, if any, the Shell requires before this bot may run this work type on this card. */
export function requiredApprovalKind(card: WaveACard, category: WaveAExecutionCategory | undefined): WaveAApprovalKind | null {
  if (category?.spendsMoney) {
    return 'spend_override'
  }

  if (category?.externalSend) {
    return 'external_send'
  }

  return card.requiresApproval ? 'workspace_tools' : null
}

function errorText(copy: WaveABoardCopy, error: WaveAError): string {
  switch (error) {
    case 'denied': return copy.denied

    case 'invalid': return copy.invalid

    case 'limit': return copy.limit

    case 'missing': return copy.missing

    case 'expired': return copy.approvalExpired

    case 'conflict': return copy.conflict

    default: return copy.unavailable
  }
}

function Section({ children, title, action }: { action?: ReactNode; children: ReactNode; title: string }) {
  return (
    <section aria-label={title} className="grid gap-2 border-t border-(--atum-panel-line) pt-4">
      <header className="flex min-h-6 items-center gap-2">
        <h3 className="text-[0.6875rem] font-semibold tracking-wide text-(--ak-ink-3) uppercase">{title}</h3>
        {action && <span className="ms-auto">{action}</span>}
      </header>
      {children}
    </section>
  )
}

function Row({ children, label }: { children: ReactNode; label: string }) {
  return (
    // Label beside value in a roomy card; stacked when the card is narrow (the pane follows the window).
    <div className="grid min-h-8 grid-cols-1 items-center gap-x-2 gap-y-1 @[18rem]:grid-cols-[minmax(5rem,6.5rem)_minmax(0,1fr)]">
      <span className="truncate text-[0.75rem] text-(--ak-ink-3)">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  )
}

/** A compact "TSK-12" field: Enter or the button submits; the key is normalized before it is sent. */
function KeyField({ busy, label, onSubmit, prefix }: {
  busy: boolean
  label: string
  onSubmit(key: string): void
  prefix: string
}) {
  const [value, setValue] = useState('')
  const key = normalizeShortKey(value, prefix)

  return (
    <form
      className="flex min-w-0 items-center gap-1"
      onSubmit={event => {
        event.preventDefault()

        if (key) {
          onSubmit(key)
          setValue('')
        }
      }}
    >
      <Input
        aria-label={label}
        className="h-7 w-28 min-w-0 font-mono text-xs"
        maxLength={26}
        onChange={event => setValue(event.target.value)}
        placeholder={`${prefix}-12`}
        value={value}
      />
      <Button aria-label={label} disabled={busy || !key} size="icon-xs" type="submit" variant="ghost">
        <Plus aria-hidden />
      </Button>
    </form>
  )
}

export interface WaveAInspectorProps {
  client: WaveAClient
  companyId: string
  cardId: string
  seed?: WaveACard
  copy: WaveABoardCopy
  locale: string
  keyPrefix: string
  members: WaveAMember[]
  agents: WaveAAgent[]
  viewerMemberRef?: string
  /** The viewer owns or administers the company (undefined while unknown: the platform decides). */
  viewerManages?: boolean
  /**
   * The board's Refresh/Retry count: each change re-reads the open card, which may sit off the grouped list
   * (a task link) and so would otherwise keep a stale approval state after Refresh.
   */
  refreshTick?: number
  /** Cards already on screen, to name relations without another read. */
  lookup(cardId: string): WaveACard | undefined
  onCard(card: WaveACard): void
  /** A fresh read said the card no longer exists for this person. */
  onGone?(cardId: string): void
  onClose(): void
  onOpenCard(cardId: string): void
}

/**
 * The task inspector: one right card beside the board. Every write names the revision the card was read at;
 * a 409 keeps the person's view and offers Reload, never a silent overwrite. Priority and labels apply at once
 * and roll back if the Shell refuses them.
 */
export function WaveAInspector({
  agents,
  cardId,
  client,
  companyId,
  copy,
  keyPrefix,
  locale,
  lookup,
  members,
  onCard,
  onClose,
  onGone,
  onOpenCard,
  refreshTick = 0,
  seed,
  viewerManages,
  viewerMemberRef
}: WaveAInspectorProps) {
  const [card, setCardState] = useState<WaveACard | undefined>(seed?.cardId === cardId ? seed : undefined)
  // Which read the card on screen came from (see `nextWaveAFetchToken`), so a same-revision answer that was
  // issued later (an approval decided, a Refresh) replaces it and an older one never does.
  const cardRef = useRef(card)
  const tokenRef = useRef(seed?.cardId === cardId ? waveACardToken(seed) : 0)
  const latestRead = useRef(0)
  const [gone, setGone] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [related, setRelated] = useState<Readonly<Record<string, Pick<WaveACard, 'shortKey' | 'title'>>>>({})
  const [backlinks, setBacklinks] = useState<{ path: string; cards: WaveABacklink[] }>()
  const [labelDraft, setLabelDraft] = useState('')
  const [docDraft, setDocDraft] = useState('')
  const [docKind, setDocKind] = useState<WaveADocKind>('reference')
  const heading = useRef<HTMLHeadingElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useTeamSpaceDetailPane('task', true, () => closeRef.current())

  // The board hands a fresh callback each render; hold it by ref so reads keyed on the card stay stable.
  const onCardRef = useRef(onCard)
  onCardRef.current = onCard

  const onGoneRef = useRef(onGone)
  onGoneRef.current = onGone

  const setCard = useCallback((next: WaveACard | undefined | ((current: WaveACard | undefined) => WaveACard | undefined)) => {
    const value = typeof next === 'function' ? next(cardRef.current) : next
    cardRef.current = value
    setCardState(value)
  }, [])

  /** Adopts a Shell answer issued at `token` unless the card on screen is already newer. */
  const adopt = useCallback((next: WaveACard, token: number): boolean => {
    const current = cardRef.current

    if (current && (next.revision < current.revision || (next.revision === current.revision && token < tokenRef.current))) {
      return false
    }

    stampWaveACards([next], token)
    tokenRef.current = token
    setCard(next)
    onCardRef.current(next)

    return true
  }, [setCard])

  const reload = useCallback(async () => {
    const token = nextWaveAFetchToken()
    latestRead.current = token
    const result = await client.call({ operation: 'card', cardId })

    // A later read is already on its way: this answer may be older than what it will bring.
    if (latestRead.current !== token) {
      return
    }

    if (result.ok) {
      adopt(result.value, token)
      setGone(false)
      setConflict(false)
      setFailed(false)
    } else if (result.error === 'missing') {
      // Deleted, or no longer shared with this person: nothing of the old card stays on screen.
      setCard(undefined)
      setGone(true)
      setConflict(false)
      setFailed(false)
      setNotice(undefined)
      onGoneRef.current?.(cardId)
    } else {
      setFailed(true)
    }
  }, [adopt, cardId, client, setCard])

  // Always read the card fresh on open: the list row may be a page old, and the inspector writes against it.
  useEffect(() => {
    setConflict(false)
    setNotice(undefined)
    setBacklinks(undefined)
    void reload()
  }, [reload])

  // Refresh on the board re-reads the open card as well. The read is stamped later than anything on screen, so a
  // decision made elsewhere at the same revision (Pending -> Approved) replaces the old answer.
  const readAtTick = useRef(refreshTick)

  useEffect(() => {
    if (readAtTick.current === refreshTick) {
      return
    }

    readAtTick.current = refreshTick
    void reload()
  }, [refreshTick, reload])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [cardId])

  // Seed fresher board answers (another write elsewhere, a Refresh) into the open card: a higher revision, or
  // the same revision read later (approval decisions leave the revision unchanged).
  useEffect(() => {
    if (gone || !seed || seed.cardId !== cardId || seed === cardRef.current) {
      return
    }

    const current = cardRef.current
    const token = waveACardToken(seed)

    if (!current || seed.revision > current.revision || (seed.revision === current.revision && token > tokenRef.current)) {
      tokenRef.current = Math.max(tokenRef.current, token)
      setCard(seed)
    }
  }, [cardId, gone, seed, setCard])

  const relationIds = useMemo(() => card
    ? [...new Set([...card.blocks, ...card.blockedBy, ...card.children,
        ...(card.parentCard ? [card.parentCard] : []), ...(card.duplicateOfCard ? [card.duplicateOfCard] : [])])]
    : [], [card])

  useEffect(() => {
    let live = true

    for (const id of relationIds) {
      const local = lookup(id)

      if (local) {
        setRelated(current => (current[id] ? current : { ...current, [id]: local }))

        continue
      }

      if (related[id]) {
        continue
      }

      void client.call({ operation: 'card', cardId: id }).then(result => {
        if (live && result.ok) {
          setRelated(current => ({ ...current, [id]: result.value }))
        }
      })
    }

    return () => {
      live = false
    }
    // `related` is read as a cache only; re-running on it would refetch nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, lookup, relationIds])

  const fail = useCallback((error: WaveAError) => {
    if (error === 'conflict') {
      setConflict(true)

      return
    }

    if (error === 'cancelled') {
      return
    }

    setNotice({ tone: 'failure', text: errorText(copy, error) })

    if (error === 'expired') {
      void reload()
    }
  }, [copy, reload])

  async function run(
    command: WaveACommandOf<'patch' | 'block' | 'unblock' | 'link_doc' | 'unlink_doc'>
  ): Promise<boolean> {
    setBusy(true)
    setNotice(undefined)
    const token = nextWaveAFetchToken()
    const result = await client.call(command as WaveACommand)
    setBusy(false)

    if (result.ok) {
      adopt(result.value as WaveACard, token)

      return true
    }

    fail(result.error)

    return false
  }

  async function patch(change: WaveAPatch, optimistic: Partial<WaveACard> = {}) {
    if (!card) {
      return
    }

    const before = card
    setCard({ ...card, ...optimistic })

    if (!(await run({ operation: 'patch', cardId: card.cardId, expectedRevision: before.revision, patch: change }))) {
      setCard(current => (current?.revision === before.revision ? before : current))
    }
  }

  /**
   * Ordinary moves (accept, To do, In progress, Blocked, Done) stay on the existing native board command, which
   * Wave A keeps with its own provenance; this seam owns only cancel and restore. The card is re-read after.
   */
  async function move(status: 'to_do' | 'in_progress' | 'blocked' | 'done') {
    if (!card || status === card.status) {
      return
    }

    await native(card.status === 'suggested'
      ? { operation: 'accept', status: status === 'done' ? 'to_do' : status }
      : { operation: 'patch', patch: { status } })
  }

  /**
   * Owners and the due date are not Wave A patch fields (0614 keeps them on the existing board command), so they
   * travel exactly as the existing board sends them: the whole ownership set, or a dated due, at this revision.
   */
  async function native(
    command: { operation: 'accept'; status: 'to_do' | 'in_progress' | 'blocked' } |
      { operation: 'patch'; patch: NativePatch }
  ) {
    const adapter = companyDesktopAdapter()

    if (!card || !adapter) {
      return
    }

    const base = {
      schemaVersion: 1 as const,
      requestId: newRequestId(),
      cardId: card.cardId,
      expectedCardRevision: card.revision
    }

    setBusy(true)
    setNotice(undefined)

    try {
      const response = await adapter.commandBoard(companyId, { ...base, ...command }, '1.1')

      if ('state' in response && response.state === 'conflict') {
        setConflict(true)
      } else {
        await reload()
      }
    } catch {
      setNotice({ tone: 'failure', text: copy.unavailable })
    } finally {
      setBusy(false)
    }
  }

  async function resolveKey(key: string): Promise<WaveACard | undefined> {
    const result = await client.call({ operation: 'key', shortKey: key })

    if (result.ok) {
      setRelated(current => ({ ...current, [result.value.cardId]: result.value }))

      return result.value
    }

    setNotice({ tone: 'failure', text: result.error === 'missing' ? copy.keyNotFound : errorText(copy, result.error) })

    return undefined
  }

  /** "Blocked by" writes live on the other card: read it for its revision, write there, then re-read this one. */
  async function relateFromOther(targetId: string, operation: 'block' | 'unblock') {
    if (!card) {
      return
    }

    setBusy(true)
    setNotice(undefined)
    const other = await client.call({ operation: 'card', cardId: targetId })

    if (!other.ok) {
      setBusy(false)
      fail(other.error)

      return
    }

    const result = await client.call({
      operation,
      cardId: other.value.cardId,
      expectedRevision: other.value.revision,
      targetCard: card.cardId
    })

    setBusy(false)

    if (!result.ok) {
      fail(result.error)

      return
    }

    onCardRef.current(result.value)
    await reload()
  }

  async function showBacklinks(path: string) {
    if (backlinks?.path === path) {
      setBacklinks(undefined)

      return
    }

    const result = await client.call({ operation: 'backlinks', docPath: path })

    if (result.ok) {
      setBacklinks({ path, cards: result.value })
    } else {
      fail(result.error)
    }
  }

  async function decide(approvalId: string, decision: 'approve' | 'reject') {
    if (!card) {
      return
    }

    setBusy(true)
    setNotice(undefined)
    const result = await client.call({ operation: decision, cardId: card.cardId, id: approvalId })
    setBusy(false)

    if (!result.ok) {
      fail(result.error)

      return
    }

    await reload()
  }

  const nameOf = (id: string) => related[id] ?? lookup(id)

  const relationChip = (id: string, onRemove?: () => void) => {
    const other = nameOf(id)

    return (
      <span className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-(--ak-r-sm) bg-(--ak-fill-quiet) ps-1.5 pe-0.5" key={id}>
        <button
          aria-label={copy.openTask(other?.shortKey ?? id.slice(0, 8))}
          className="flex min-w-0 items-center gap-1.5 py-0.5 text-start text-[0.75rem] text-(--ak-ink) hover:underline focus-visible:underline"
          onClick={() => onOpenCard(id)}
          type="button"
        >
          {other && <KeyChip shortKey={other.shortKey} />}
          <span className="truncate">{other?.title ?? '…'}</span>
        </button>
        {onRemove && (
          <Button aria-label={`${copy.remove}: ${other?.shortKey ?? id.slice(0, 8)}`} disabled={busy} onClick={onRemove} size="icon-xs" variant="ghost">
            <X aria-hidden />
          </Button>
        )}
      </span>
    )
  }

  const editable = Boolean(card?.canEdit)
  const triage = card?.status === 'suggested'
  const canChooseOwner = card ? companyBoardOwnerChoice(card, { memberRef: viewerMemberRef, manages: viewerManages }) : () => false
  const ownerChoices = card ? members.filter(member => card.owners.includes(member.memberRef) || canChooseOwner(member.memberRef)) : []
  const ownerEditable = editable && ownerChoices.some(member => canChooseOwner(member.memberRef))
  const dueValue = card?.due ? (card.due.kind === 'date' ? card.due.date : card.due.at.slice(0, 10)) : ''

  const chooseDue = (value: string) => void native({
    operation: 'patch',
    patch: {
      due: value
        ? { kind: 'date', date: value, timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', originalText: value }
        : null
    }
  })

  return (
    <aside
      aria-label={copy.taskDetails}
      className={TEAM_SPACE_DETAIL_PANE_CLASS}
      data-wave-a-inspector={cardId}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onClose()
        }
      }}
      {...ATUM_RIGHT_CARD}
    >
      <header className="flex h-(--atum-l-header) shrink-0 items-center gap-2 border-b border-(--atum-panel-line) px-5">
        {card && <KeyChip shortKey={card.shortKey} />}
        <h2 className="min-w-0 truncate text-sm font-semibold text-(--atum-ink) outline-none" ref={heading} tabIndex={-1}>
          {copy.taskDetails}
        </h2>
        <Button className="ms-auto" onClick={onClose} size="sm" variant="text">
          {copy.close}
        </Button>
      </header>
      <div className="@container grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-5">
        {!card && !failed && !gone && <Loader className="m-auto size-6" label={copy.loading} />}
        {gone && (
          <div className="grid justify-items-start gap-2" data-wave-a-gone>
            <p className="text-sm text-(--ak-ink-3)" role="status">{copy.taskGone}</p>
          </div>
        )}
        {!card && failed && !gone && (
          <div className="grid justify-items-start gap-2">
            <p className="text-sm text-(--ak-ink-3)">{copy.unavailable}</p>
            <Button onClick={() => void reload()} size="sm" variant="secondary">{copy.retry}</Button>
          </div>
        )}
        {conflict && (
          <NoticeBand data-wave-a-conflict role="alert" tone="notice">
            <span className="flex flex-wrap items-center gap-2">
              {copy.conflict}
              <Button onClick={() => void reload()} size="sm" variant="textStrong">{copy.reloadTask}</Button>
            </span>
          </NoticeBand>
        )}
        {notice && <NoticeBand data-wave-a-notice role="alert" tone={notice.tone}>{notice.text}</NoticeBand>}
        {card && (
          <>
            <div className="grid gap-2">
              <p className="text-lg leading-6 font-semibold break-words text-(--atum-ink)" data-wave-a-title>{card.title}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`${chip} bg-(--ak-fill-quiet) text-(--ak-ink-2)`} data-wave-a-status={card.status}>
                  {copy.statuses[card.status]}
                </span>
                <BallChip agents={agents} ball={card.ball} copy={copy} members={members} viewerMemberRef={viewerMemberRef} />
                {card.snoozedUntil && Date.parse(card.snoozedUntil) > Date.now() && (
                  <span className={`${chip} text-(--ak-ink-3)`} data-wave-a-snoozed>
                    <Clock aria-hidden className="size-3.5" />
                    {copy.snoozedUntil(new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
                      .format(Date.parse(card.snoozedUntil)))}
                  </span>
                )}
              </div>
              {card.description && (
                <p className="text-[0.8125rem] leading-5 whitespace-pre-wrap text-(--ak-ink-2)">{card.description}</p>
              )}
            </div>

            <Section title={copy.properties}>
              {editable && card.status !== 'cancelled' && (
                <Row label={copy.status}>
                  <select
                    aria-label={copy.status}
                    className="desktop-input-chrome h-7 min-w-32 rounded-md px-2 text-xs"
                    data-wave-a-status-select
                    disabled={busy}
                    onChange={event => void move(event.target.value as 'to_do' | 'in_progress' | 'blocked' | 'done')}
                    value={card.status}
                  >
                    {card.status === 'suggested' && <option disabled value="suggested">{copy.statuses.suggested}</option>}
                    {(card.status === 'suggested' ? ['to_do', 'in_progress', 'blocked'] as const : ['to_do', 'in_progress', 'blocked', 'done'] as const)
                      .map(status => <option key={status} value={status}>{copy.statuses[status]}</option>)}
                  </select>
                </Row>
              )}
              <Row label={copy.priority}>
                {editable ? (
                  <select
                    aria-label={copy.priority}
                    className="desktop-input-chrome h-7 min-w-32 rounded-md px-2 text-xs"
                    data-wave-a-priority-select
                    disabled={busy}
                    onChange={event => {
                      const priority = event.target.value as WaveAPatch['priority'] & string
                      void patch({ priority }, { priority })
                    }}
                    value={card.priority === 'normal' ? 'medium' : card.priority}
                  >
                    {WAVE_A_PRIORITIES.map(priority => (
                      <option key={priority} value={priority}>{copy.priorities[priority]}</option>
                    ))}
                  </select>
                ) : (
                  <PriorityMark copy={copy} priority={card.priority} withLabel />
                )}
              </Row>
              <Row label={copy.labels}>
                {card.labels.map(label => (
                  <span className={`${chip} bg-(--ak-fill-quiet) pe-0.5 text-(--ak-ink-2)`} key={label}>
                    {label}
                    {editable && (
                      <button
                        aria-label={copy.removeLabel(label)}
                        className="grid size-4 place-items-center rounded-full hover:bg-(--ak-fill-hover) focus-visible:bg-(--ak-fill-hover)"
                        disabled={busy}
                        onClick={() => {
                          const labels = card.labels.filter(item => item !== label)
                          void patch({ labels }, { labels })
                        }}
                        type="button"
                      >
                        <X aria-hidden className="size-3" />
                      </button>
                    )}
                  </span>
                ))}
                {editable && card.labels.length < WAVE_A_LIMITS.labels && (
                  <form
                    className="flex min-w-0 items-center"
                    onSubmit={(event: FormEvent) => {
                      event.preventDefault()
                      const label = labelDraft.trim()

                      if (label && !card.labels.includes(label)) {
                        const labels = [...card.labels, label]
                        void patch({ labels }, { labels })
                      }

                      setLabelDraft('')
                    }}
                  >
                    <Input
                      aria-label={copy.addLabel}
                      className="h-6 w-28 max-w-full min-w-0 text-xs"
                      disabled={busy}
                      maxLength={WAVE_A_LIMITS.labelCharacters}
                      onChange={event => setLabelDraft(event.target.value)}
                      placeholder={copy.addLabel}
                      value={labelDraft}
                    />
                  </form>
                )}
              </Row>
              <Row label={copy.owners}>
                {ownerEditable ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        aria-label={`${copy.chooseOwners}: ${card.owners.map(owner => members.find(member => member.memberRef === owner)?.displayName)
                          .filter(Boolean).join(', ') || copy.unassigned}`}
                        className="h-7 min-w-32 justify-start px-2 font-normal"
                        data-wave-a-owners={card.owners.length}
                        disabled={busy}
                        size="sm"
                        variant="outline"
                      >
                        <OwnerFaces card={card} copy={copy} members={members} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-52">
                      {ownerChoices.map(member => (
                        <DropdownMenuCheckboxItem
                          checked={card.owners.includes(member.memberRef)}
                          disabled={busy || !canChooseOwner(member.memberRef)}
                          key={member.memberRef}
                          onCheckedChange={() => {
                            if (!busy && canChooseOwner(member.memberRef)) {
                              // Same command as the existing board (company-board.tsx:900); 0324 decides participants.
                              void native({ operation: 'patch', patch: toggleCompanyBoardOwner(card, member.memberRef) })
                            }
                          }}
                          onSelect={event => event.preventDefault()}
                        >
                          <AtumAssistantAvatar className="size-5 text-[0.5rem] leading-none" id={member.memberRef} name={member.displayName} />
                          <span className="truncate text-sm text-(--atum-ink)">{member.displayName}</span>
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <OwnerFaces card={card} copy={copy} members={members} />
                )}
              </Row>
              {editable ? (
                <Row label={copy.due}>
                  <input
                    aria-label={copy.due}
                    className="atum-input h-7 min-w-32 text-xs"
                    data-wave-a-due-input
                    disabled={busy}
                    onChange={event => chooseDue(event.target.value)}
                    type="date"
                    value={dueValue}
                  />
                  {card.due && (
                    <Button disabled={busy} onClick={() => chooseDue('')} size="micro" variant="text">{copy.clearDue}</Button>
                  )}
                </Row>
              ) : card.due && (
                <Row label={copy.due}>
                  <DueChip card={card} locale={locale} />
                </Row>
              )}
              {card.executorBot && (
                <Row label={copy.executor}>
                  <span className="truncate text-[0.75rem] text-(--ak-ink)">{agentName(agents, card.executorBot, copy)}</span>
                </Row>
              )}
              <Row label={copy.parent}>
                {card.parentCard
                  ? relationChip(card.parentCard, editable ? () => void patch({ parentCard: null }) : undefined)
                  : editable && (
                    <KeyField
                      busy={busy}
                      label={`${copy.parent}: ${copy.setByKey}`}
                      onSubmit={key => void resolveKey(key).then(other => other && patch({ parentCard: other.cardId }))}
                      prefix={keyPrefix}
                    />
                  )}
              </Row>
              {card.children.length > 0 && (
                <Row label={copy.children}>{card.children.map(id => relationChip(id))}</Row>
              )}
              {(triage || card.duplicateOfCard) && (
                <Row label={copy.duplicateOf}>
                  {card.duplicateOfCard
                    ? relationChip(card.duplicateOfCard, editable && triage ? () => void patch({ duplicateOfCard: null }) : undefined)
                    : editable && (
                      <KeyField
                        busy={busy}
                        label={`${copy.duplicateOf}: ${copy.setByKey}`}
                        onSubmit={key => void resolveKey(key).then(other => other && patch({ duplicateOfCard: other.cardId }))}
                        prefix={keyPrefix}
                      />
                    )}
                </Row>
              )}
            </Section>

            {editable && (
              <div className="flex flex-wrap items-center gap-2" data-wave-a-actions>
                {triage && (
                  <>
                    <Button disabled={busy} onClick={() => void patch({ snoozedUntil: nextMorning(1) })} size="sm" variant="outline">
                      <Clock aria-hidden />
                      {copy.snoozeTomorrow}
                    </Button>
                    <Button disabled={busy} onClick={() => void patch({ snoozedUntil: nextMonday() })} size="sm" variant="outline">
                      {copy.snoozeNextWeek}
                    </Button>
                    {card.snoozedUntil && (
                      <Button disabled={busy} onClick={() => void patch({ snoozedUntil: null })} size="sm" variant="text">
                        {copy.unsnooze}
                      </Button>
                    )}
                  </>
                )}
                {card.status === 'cancelled' ? (
                  <Button disabled={busy} onClick={() => void patch({ status: 'to_do' })} size="sm" variant="secondary">
                    {copy.restoreTask}
                  </Button>
                ) : card.status !== 'done' && (
                  <Button disabled={busy} onClick={() => void patch({ status: 'cancelled' })} size="sm" variant="textDestructive">
                    {copy.cancelTask}
                  </Button>
                )}
              </div>
            )}

            <Section title={copy.relations}>
              <Row label={copy.blocks}>
                {card.blocks.map(id => relationChip(id, editable
                  ? () => void run({ operation: 'unblock', cardId: card.cardId, expectedRevision: card.revision, targetCard: id })
                  : undefined))}
                {editable && (
                  <KeyField
                    busy={busy}
                    label={copy.addBlocks}
                    onSubmit={key => void resolveKey(key).then(other => other && run({
                      operation: 'block', cardId: card.cardId, expectedRevision: card.revision, targetCard: other.cardId
                    }))}
                    prefix={keyPrefix}
                  />
                )}
              </Row>
              <Row label={copy.blockedBy}>
                {card.blockedBy.map(id => relationChip(id, editable ? () => void relateFromOther(id, 'unblock') : undefined))}
                {editable && (
                  <KeyField
                    busy={busy}
                    label={copy.addBlockedBy}
                    onSubmit={key => void resolveKey(key).then(other => other && relateFromOther(other.cardId, 'block'))}
                    prefix={keyPrefix}
                  />
                )}
              </Row>
            </Section>

            <Section title={copy.documents}>
              {card.documents.length === 0 && <p className="text-[0.75rem] text-(--ak-ink-3)">{copy.noDocuments}</p>}
              <ul className="grid gap-1">
                {card.documents.map(doc => (
                  <li className="grid gap-1" data-wave-a-doc={doc.path} key={`${doc.path}:${doc.kind}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <FileText aria-hidden className="size-4 shrink-0 text-(--ak-ink-3)" />
                      <span
                        className="min-w-0 flex-1 basis-[calc(100%-1.5rem)] truncate font-mono text-[0.6875rem] text-(--ak-ink) @[18rem]:basis-0"
                        title={doc.path}
                      >
                        {doc.path}
                      </span>
                      <span className={`${chip} bg-(--ak-fill-quiet) text-(--ak-ink-3)`}>{copy.docKinds[doc.kind]}</span>
                      <Button
                        aria-expanded={backlinks?.path === doc.path}
                        onClick={() => void showBacklinks(doc.path)}
                        size="micro"
                        variant="text"
                      >
                        {copy.showBacklinks}
                      </Button>
                      {editable && (
                        <Button
                          aria-label={`${copy.unlinkDoc}: ${doc.path}`}
                          disabled={busy}
                          onClick={() => void run({
                            operation: 'unlink_doc', cardId: card.cardId, expectedRevision: card.revision, docPath: doc.path, linkKind: doc.kind
                          })}
                          size="icon-xs"
                          variant="ghost"
                        >
                          <X aria-hidden />
                        </Button>
                      )}
                    </div>
                    {backlinks?.path === doc.path && (
                      <div aria-label={copy.backlinksFor(doc.path)} className="ms-5 grid gap-1" data-wave-a-backlinks role="group">
                        {backlinks.cards.filter(item => item.id !== card.cardId).length === 0
                          ? <p className="text-[0.6875rem] text-(--ak-ink-3)">{copy.noBacklinks}</p>
                          : backlinks.cards.filter(item => item.id !== card.cardId).map(item => (
                            <button
                              className="flex min-w-0 items-center gap-1.5 text-start text-[0.75rem] text-(--ak-ink) hover:underline focus-visible:underline"
                              key={`${item.id}:${item.kind}`}
                              onClick={() => onOpenCard(item.id)}
                              type="button"
                            >
                              <KeyChip shortKey={item.shortKey} />
                              <span className="truncate">{item.title}</span>
                              <span className="text-[0.6875rem] text-(--ak-ink-3)">· {copy.docKinds[item.kind]}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {editable && (
                <form
                  className="flex min-w-0 flex-wrap items-center gap-1.5"
                  onSubmit={event => {
                    event.preventDefault()
                    const docPath = docDraft.trim()

                    if (!WAVE_A_DOC_ROOTS.some(root => docPath.startsWith(root)) || docPath.length < 9) {
                      setNotice({ tone: 'failure', text: copy.invalid })

                      return
                    }

                    void run({ operation: 'link_doc', cardId: card.cardId, expectedRevision: card.revision, docPath, linkKind: docKind })
                      .then(ok => ok && setDocDraft(''))
                  }}
                >
                  <Input
                    aria-label={copy.docPath}
                    className="h-7 min-w-40 flex-1 font-mono text-xs"
                    maxLength={WAVE_A_LIMITS.docPath}
                    onChange={event => setDocDraft(event.target.value)}
                    placeholder={copy.docPathHint}
                    value={docDraft}
                  />
                  <select
                    aria-label={copy.docKind}
                    className="desktop-input-chrome h-7 rounded-md px-2 text-xs"
                    onChange={event => setDocKind(event.target.value as WaveADocKind)}
                    value={docKind}
                  >
                    {WAVE_A_DOC_KINDS.map(kind => <option key={kind} value={kind}>{copy.docKinds[kind]}</option>)}
                  </select>
                  <Button disabled={busy || !docDraft.trim()} size="sm" type="submit" variant="secondary">{copy.linkDoc}</Button>
                </form>
              )}
            </Section>

            {editable && card.status !== 'suggested' && card.status !== 'done' && card.status !== 'cancelled' && (
              <DelegationPanel
                agents={agents}
                busy={busy}
                card={card}
                client={client}
                copy={copy}
                onAssigned={() => void reload()}
                onError={fail}
                onRequested={() => void reload()}
              />
            )}

            <Section title={copy.approvals}>
              {card.approvals.length === 0
                ? <p className="text-[0.75rem] text-(--ak-ink-3)">{copy.noApprovals}</p>
                : (
                  <div className="grid gap-2">
                    {card.approvals.map(approval => (
                      <ApprovalItem
                        approval={approval}
                        busy={busy}
                        copy={copy}
                        key={approval.id}
                        onDecide={decision => void decide(approval.id, decision)}
                      />
                    ))}
                  </div>
                )}
            </Section>
          </>
        )}
      </div>
    </aside>
  )
}

function DelegationPanel({ agents, busy, card, client, copy, onAssigned, onError, onRequested }: {
  agents: WaveAAgent[]
  busy: boolean
  card: WaveACard
  client: WaveAClient
  copy: WaveABoardCopy
  onAssigned(): void
  onError(error: WaveAError): void
  onRequested(): void
}) {
  const [options, setOptions] = useState<WaveAExecutionOptions>()
  const [loading, setLoading] = useState(false)
  const [agentId, setAgentId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [summary, setSummary] = useState('')
  const [working, setWorking] = useState(false)
  const [assigned, setAssigned] = useState(false)

  async function load() {
    setLoading(true)
    const result = await client.call({ operation: 'execution_options', cardId: card.cardId })
    setLoading(false)

    if (!result.ok) {
      onError(result.error)

      return
    }

    setOptions(result.value)
    setAgentId(result.value.agentIds[0] ?? '')
    setCategoryId(result.value.categories[0]?.category ?? '')
  }

  const category = options?.categories.find(item => item.category === categoryId)
  const kind = requiredApprovalKind(card, category)

  const granted = kind
    ? card.approvals.find(approval => approval.kind === kind && approval.state === 'approved' &&
      approval.payload?.agentId === agentId && approval.payload?.category === categoryId &&
      Date.parse(approval.expiresAt) > Date.now())
    : undefined

  const pending = kind
    ? card.approvals.find(approval => approval.kind === kind && approval.state === 'pending' &&
      approval.payload?.agentId === agentId && approval.payload?.category === categoryId)
    : undefined

  async function assign() {
    setWorking(true)

    const result = await client.call({
      operation: 'assign',
      cardId: card.cardId,
      dispatchId: newRequestId(),
      cardRevision: card.revision,
      agentId,
      category: categoryId,
      ...(granted && kind && granted.payload
        ? { action: { approvalId: granted.id, approvalKind: kind, actionPayload: granted.payload as { agentId: string; category: string } } }
        : {})
    })

    setWorking(false)

    if (!result.ok) {
      onError(result.error)

      return
    }

    setAssigned(true)
    onAssigned()
  }

  async function request() {
    if (!kind) {
      return
    }

    setWorking(true)

    const result = await client.call({
      operation: 'request',
      cardId: card.cardId,
      expectedRevision: card.revision,
      kind,
      summary: summary.trim(),
      payload: { agentId, category: categoryId }
    })

    setWorking(false)

    if (!result.ok) {
      onError(result.error)

      return
    }

    setSummary('')
    onRequested()
  }

  const disabled = busy || working

  return (
    <Section title={copy.delegation}>
      {!options && (
        <Button className="justify-self-start" disabled={loading || disabled} onClick={() => void load()} size="sm" variant="secondary">
          {copy.delegate}
        </Button>
      )}
      {options && options.agentIds.length === 0 && <p className="text-[0.75rem] text-(--ak-ink-3)">{copy.noBots}</p>}
      {options && options.agentIds.length > 0 && (
        <div className="grid gap-2" data-wave-a-delegation>
          <Row label={copy.chooseBot}>
            <select
              aria-label={copy.chooseBot}
              className="desktop-input-chrome h-7 min-w-0 flex-1 rounded-md px-2 text-xs"
              onChange={event => setAgentId(event.target.value)}
              value={agentId}
            >
              {options.agentIds.map(id => <option key={id} value={id}>{agentName(agents, id, copy)}</option>)}
            </select>
          </Row>
          {options.categories.length > 0 && (
            <Row label={copy.chooseCategory}>
              <select
                aria-label={copy.chooseCategory}
                className="desktop-input-chrome h-7 min-w-0 flex-1 rounded-md px-2 text-xs"
                onChange={event => setCategoryId(event.target.value)}
                value={categoryId}
              >
                {options.categories.map(item => <option key={item.category} value={item.category}>{item.label}</option>)}
              </select>
            </Row>
          )}
          {kind && !granted && (
            <div className="grid gap-2 rounded-(--ak-r-md) bg-(--ak-fill-quiet) p-2.5" data-wave-a-needs-approval={kind}>
              <p className="text-[0.75rem] text-(--ak-ink-2)">{copy.needsApproval} <strong>{copy.approvalKinds[kind]}</strong></p>
              {!pending && (
                <form
                  className="flex min-w-0 flex-wrap items-center gap-1.5"
                  onSubmit={event => {
                    event.preventDefault()
                    void request()
                  }}
                >
                  <Input
                    aria-label={copy.approvalSummary}
                    className="h-7 min-w-40 flex-1 text-xs"
                    maxLength={WAVE_A_LIMITS.summary}
                    onChange={event => setSummary(event.target.value)}
                    placeholder={copy.approvalSummary}
                    value={summary}
                  />
                  <Button disabled={disabled || !summary.trim() || !agentId || !categoryId} size="sm" type="submit" variant="secondary">
                    {copy.requestApproval}
                  </Button>
                </form>
              )}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button
              disabled={disabled || !agentId || !categoryId || Boolean(kind && !granted)}
              onClick={() => void assign()}
              size="sm"
            >
              {copy.assign}
            </Button>
            {assigned && <span className="text-[0.75rem] text-(--ak-ink-3)" role="status">{copy.assigned}</span>}
          </div>
        </div>
      )}
    </Section>
  )
}
