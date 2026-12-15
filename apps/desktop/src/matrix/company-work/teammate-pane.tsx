import { useCallback, useEffect, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { type CompanyWorkCopy, companyWorkFormat } from '../company-work-copy'

import { CompanyWorkDiffView } from './diff-view'
import {
  accessLabel,
  actorName,
  canAct,
  entryStateForError,
  entryStateText,
  formatElapsed,
  hostCardText,
  replyErrorText,
  threadDetailErrorText,
  threadListErrorText,
  threadStatusLabel
} from './model'
import { WorkCard, WorkNotice, WorkState } from './parts'
import { CompanyWorkRequestCard } from './request-card'
import {
  type CompanyWorkReplyResult,
  type CompanyWorkRoster,
  type CompanyWorkTeammateErrorCode,
  type CompanyWorkTeammateHost,
  type CompanyWorkTeammateSource,
  type CompanyWorkTeammateSummary,
  type CompanyWorkThreadDetail,
  type CompanyWorkThreadRow,
  teammateErrorCode
} from './teammate'

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; value: T }
  | { kind: 'error'; code: CompanyWorkTeammateErrorCode | null }

const NO_ROSTER: CompanyWorkRoster = { names: null }

/**
 * Team Space › Work for a project member: the company Mac's host card, the project's threads, one
 * thread's transcript with bounded turn diffs, Reply, Stop on the active run and the request card.
 * Every state comes from the locked copy; refusals stay distinct (empty, not on this project,
 * unavailable, offline, denied).
 */
export function CompanyWorkTeammatePane({
  copy,
  manages,
  source
}: {
  copy: CompanyWorkCopy
  manages: boolean
  source: CompanyWorkTeammateSource
}) {
  const [summary, setSummary] = useState<Load<CompanyWorkTeammateSummary>>({ kind: 'loading' })
  const [roster, setRoster] = useState<CompanyWorkRoster>(NO_ROSTER)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    setSummary({ kind: 'loading' })
    source.summary().then(
      value => current && setSummary({ kind: 'ready', value }),
      error => current && setSummary({ kind: 'error', code: teammateErrorCode(error) })
    )
    // A roster read failure keeps names unknown (Unknown member), never departed (Former member).
    source.roster().then(
      value => current && setRoster(value),
      () => current && setRoster(NO_ROSTER)
    )

    return () => {
      current = false
    }
  }, [attempt, source])

  const retry = { label: copy.retryAction, onSelect: () => setAttempt(value => value + 1) }

  if (summary.kind === 'loading') {
    return <WorkState data-company-work-entry="loading" state={{ title: copy.entryLoading, body: '' }} />
  }

  if (summary.kind === 'error') {
    const state = entryStateForError(summary.code)

    return <WorkState action={retry} data-company-work-entry={state} state={entryStateText(copy, state, manages)} />
  }

  const value = summary.value

  if (!value.workEnabled) {
    return <WorkState data-company-work-entry="work_off" state={entryStateText(copy, 'work_off', manages)} />
  }

  if (value.projectAccess === 'none_for_you') {
    return (
      <div className="grid gap-2" data-company-work-entry="not_member">
        <div className="flex justify-center pt-4"><Badge variant="muted">{copy.projectNotMemberBadge}</Badge></div>
        <WorkState state={entryStateText(copy, 'not_member', manages)} />
      </div>
    )
  }

  if (!value.host) {
    return <WorkState data-company-work-entry="no_host" state={entryStateText(copy, 'no_host', manages)} />
  }

  return <ProjectWork copy={copy} host={value.host} roster={roster} source={source} summary={value} />
}

function HostCard({ copy, host, summary }: { copy: CompanyWorkCopy; host: CompanyWorkTeammateHost; summary: CompanyWorkTeammateSummary }) {
  const text = hostCardText(copy, host.state, host.lastSeen)

  return (
    <WorkCard data-company-work-host-card={host.state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-(--atum-ink)">{copy.hostCardSectionTitle}</h3>
        <Badge variant={host.state === 'ready' ? 'default' : 'muted'}>{text.status}</Badge>
      </div>
      {host.projectName && host.hostName && (
        <p className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.entryHostListedSubtitle(copy, host.projectName, host.hostName)}</p>
      )}
      <p className="text-sm text-(--atum-ink-muted)">{text.body}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {host.projectName && (<><dt className="text-(--atum-ink-muted)">{copy.hostCardProjectLabel}</dt><dd>{host.projectName}</dd></>)}
        {host.custodianName && (<><dt className="text-(--atum-ink-muted)">{copy.hostCardCustodianLabel}</dt><dd>{host.custodianName}</dd></>)}
        <dt className="text-(--atum-ink-muted)">{copy.hostCardYourAccessLabel}</dt>
        <dd>{accessLabel(copy, summary)}</dd>
      </dl>
      {host.lastSeen && host.state !== 'offline' && (
        <p className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.hostCardLastSeenLabel(copy, host.lastSeen)}</p>
      )}
      <p className="text-xs text-(--atum-ink-muted)" data-company-work-custody-disclosure>{copy.hostCardTeammateDisclosure}</p>
    </WorkCard>
  )
}

function ProjectWork({
  copy,
  host,
  roster,
  source,
  summary
}: {
  copy: CompanyWorkCopy
  host: CompanyWorkTeammateHost
  roster: CompanyWorkRoster
  source: CompanyWorkTeammateSource
  summary: CompanyWorkTeammateSummary
}) {
  const [threads, setThreads] = useState<Load<readonly CompanyWorkThreadRow[]>>({ kind: 'loading' })
  const [refreshing, setRefreshing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const serial = useRef(0)

  const loadThreads = useCallback((refresh: boolean) => {
    const run = ++serial.current

    if (refresh) {
      setRefreshing(true)
    } else {
      setThreads({ kind: 'loading' })
    }

    source.threads().then(
      rows => {
        if (serial.current === run) {
          setThreads({ kind: 'ready', value: rows })
          setRefreshing(false)
        }
      },
      error => {
        if (serial.current === run) {
          setThreads({ kind: 'error', code: teammateErrorCode(error) })
          setRefreshing(false)
        }
      }
    )
  }, [source])

  useEffect(() => {
    loadThreads(false)
  }, [loadThreads])

  const hostUsable = host.state === 'ready'
  const offline = host.state === 'offline'

  return (
    <div className="grid gap-3 p-4" data-company-work-project>
      <HostCard copy={copy} host={host} summary={summary} />

      <div className="grid min-h-0 gap-3 md:grid-cols-[minmax(14rem,18rem)_1fr]">
        <section aria-label={copy.threadListTitle} className="grid content-start gap-2" data-company-work-thread-list>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-(--atum-ink)">{copy.threadListTitle}</h3>
              {hostUsable && threads.kind === 'ready' && <Badge variant="default">{copy.threadListLiveBadge}</Badge>}
            </div>
            <Button disabled={refreshing} onClick={() => loadThreads(true)} size="xs" variant="ghost">
              {refreshing ? copy.refreshingLabel : copy.refreshAction}
            </Button>
          </div>
          {host.projectName && (
            <div className="grid gap-0.5">
              <Badge variant="outline">{companyWorkFormat.projectBadge(copy, host.projectName)}</Badge>
              <p className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.projectOnProjectHint(copy, host.projectName)}</p>
            </div>
          )}
          <p className="text-xs text-(--atum-ink-muted)">{copy.threadHeaderHostOriginHint}</p>
          {refreshing && <WorkNotice>{copy.threadListRefreshing}</WorkNotice>}
          {offline
            ? <WorkState data-company-work-threads="offline" state={threadListErrorText(copy, 'offline')} />
            : threads.kind === 'loading'
              ? <WorkNotice>{copy.threadListLoading}</WorkNotice>
              : threads.kind === 'error'
                ? (
                  <WorkState
                    action={{ label: copy.retryAction, onSelect: () => loadThreads(false) }}
                    data-company-work-threads="error"
                    state={threadListErrorText(copy, threads.code)}
                  />
                )
                : threads.value.length === 0
                  ? <WorkState data-company-work-threads="empty" state={{ title: copy.threadListEmptyTitle, body: copy.threadListEmptyBody }} />
                  : (
                    <>
                      <p className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.threadListCount(copy, threads.value.length)}</p>
                      <ul className="grid gap-1">
                        {threads.value.map(row => (
                          <li key={row.id}>
                            <button
                              aria-current={selected === row.id || undefined}
                              className={cn(
                                'grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-(--chrome-action-hover)',
                                selected === row.id && 'bg-(--chrome-action-hover)'
                              )}
                              data-company-work-thread-row={row.id}
                              onClick={() => setSelected(row.id)}
                              type="button"
                            >
                              <span className="truncate text-sm text-(--atum-ink)">{row.title}</span>
                              <span className="flex items-center gap-2 text-xs text-(--atum-ink-muted)">
                                <Badge size="xs" variant={row.state === 'failed' ? 'destructive' : row.state === 'running' ? 'default' : 'muted'}>
                                  {threadStatusLabel(copy, row.state)}
                                </Badge>
                                {row.elapsedMs > 0 && companyWorkFormat.threadWorkedFor(copy, formatElapsed(row.elapsedMs))}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
        </section>

        {selected && !offline && (
          <ThreadDetail
            authorityActs={canAct(summary.callerAuthority) && hostUsable}
            copy={copy}
            key={selected}
            roster={roster}
            source={source}
            summary={summary}
            threadId={selected}
          />
        )}
      </div>
    </div>
  )
}

function ThreadDetail({
  authorityActs,
  copy,
  roster,
  source,
  summary,
  threadId
}: {
  authorityActs: boolean
  copy: CompanyWorkCopy
  roster: CompanyWorkRoster
  source: CompanyWorkTeammateSource
  summary: CompanyWorkTeammateSummary
  threadId: string
}) {
  const [detail, setDetail] = useState<Load<CompanyWorkThreadDetail>>({ kind: 'loading' })
  const [refreshing, setRefreshing] = useState(false)
  const [replaced, setReplaced] = useState(false)
  const [stopOpen, setStopOpen] = useState(false)
  const [stopNotice, setStopNotice] = useState<string | null>(null)
  const serial = useRef(0)

  const load = useCallback((refresh: boolean) => {
    const run = ++serial.current

    if (refresh) {
      setRefreshing(true)
    }

    source.thread(threadId).then(
      value => {
        if (serial.current === run) {
          setDetail({ kind: 'ready', value })
          setRefreshing(false)
        }
      },
      error => {
        if (serial.current !== run) {
          return
        }

        const code = teammateErrorCode(error)
        setRefreshing(false)

        // The view or the person's access moved under us: reload once from the company Mac and say so.
        if (code === 'view_changed' || code === 'cursor_stale') {
          setReplaced(true)
          void source.thread(threadId).then(
            value => serial.current === run && setDetail({ kind: 'ready', value }),
            retryError => serial.current === run && setDetail({ kind: 'error', code: teammateErrorCode(retryError) })
          )

          return
        }

        setDetail({ kind: 'error', code })
      }
    )
  }, [source, threadId])

  useEffect(() => {
    load(false)
    const unsubscribe = source.subscribe?.(threadId, () => load(true))

    return () => {
      serial.current += 1
      unsubscribe?.()
    }
  }, [load, source, threadId])

  if (detail.kind === 'loading') {
    return <WorkNotice>{copy.threadDetailLoading}</WorkNotice>
  }

  if (detail.kind === 'error') {
    return (
      <WorkState
        action={{ label: copy.retryAction, onSelect: () => load(false) }}
        data-company-work-detail="error"
        state={threadDetailErrorText(copy, detail.code)}
      />
    )
  }

  const thread = detail.value
  const viewerRef = summary.viewerRef
  const membersShown = thread.items.some(item => item.type === 'message' && item.role === 'member' || item.type === 'queued_reply')
  const activeRunId = thread.activeRunId

  return (
    <section aria-label={thread.row.title} className="grid content-start gap-3" data-company-work-thread-detail={thread.row.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-sm font-semibold text-(--atum-ink)">{thread.row.title}</h3>
          <Badge size="xs" variant="muted">{threadStatusLabel(copy, thread.row.state)}</Badge>
          {thread.row.state === 'running' && <Badge size="xs">{copy.threadDetailLiveBadge}</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <Button disabled={refreshing} onClick={() => load(true)} size="xs" variant="ghost">
            {refreshing ? copy.refreshingLabel : copy.refreshAction}
          </Button>
          {authorityActs && activeRunId && (
            <Button data-company-work-stop onClick={() => setStopOpen(true)} size="sm" variant="outline">
              {copy.stopRunAction}
            </Button>
          )}
        </div>
      </div>

      {refreshing && <WorkNotice>{copy.threadDetailRefreshing}</WorkNotice>}
      {replaced && (
        <div className="grid gap-0.5" data-company-work-replaced role="status">
          <p className="text-sm font-medium text-(--atum-ink)">{copy.threadDetailReplacedTitle}</p>
          <p className="text-xs text-(--atum-ink-muted)">{copy.threadDetailReplacedBody}</p>
        </div>
      )}
      {thread.partial && <WorkNotice>{copy.threadDetailPartialBanner}</WorkNotice>}
      {membersShown && !roster.names && <WorkNotice>{copy.actorRosterUnavailableHint}</WorkNotice>}
      {stopNotice && <WorkNotice>{stopNotice}</WorkNotice>}

      <ol className="grid gap-2" data-company-work-transcript>
        {thread.items.map(item => {
          switch (item.type) {
            case 'message':
              return (
                <li className="grid gap-0.5" data-company-work-item={item.role} key={item.id}>
                  {item.role === 'member' && (
                    <span className="text-xs text-(--atum-ink-muted)" data-company-work-actor>
                      {companyWorkFormat.actorSentBy(copy, actorName(copy, item.actor, roster, viewerRef))}
                    </span>
                  )}
                  <p className="whitespace-pre-wrap text-sm text-(--atum-ink)">{item.text}</p>
                </li>
              )
            case 'queued_reply':
              return (
                <li className="grid gap-0.5 opacity-80" data-company-work-item={`queued_${item.state}`} key={item.id}>
                  <span className="flex items-center gap-2 text-xs text-(--atum-ink-muted)">
                    {item.state === 'queued' ? <Badge size="xs" variant="muted">{copy.replyQueuedBadge}</Badge> : null}
                    {companyWorkFormat.actorSentBy(copy, actorName(copy, item.actor, roster, viewerRef))}
                  </span>
                  {item.state === 'withdrawn'
                    ? (
                      <>
                        <span className="text-xs font-medium text-(--atum-ink)">{copy.replyStatusWithdrawnTitle}</span>
                        <span className="text-xs text-(--atum-ink-muted)">{copy.replyStatusWithdrawnBody}</span>
                      </>
                    )
                    : item.position !== undefined && (
                      <span className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.replyQueuedItemSubtitle(copy, item.position)}</span>
                    )}
                  <p className="whitespace-pre-wrap text-sm text-(--atum-ink-muted)">{item.text}</p>
                </li>
              )
            case 'request':
              return (
                <li key={item.id}>
                  <CompanyWorkRequestCard
                    authority={authorityActs ? summary.callerAuthority : 'read'}
                    copy={copy}
                    onDeny={requestId => source.deny(threadId, requestId)}
                    request={item}
                    roster={roster}
                    viewerRef={viewerRef}
                  />
                </li>
              )
            case 'work':
              // Tool steps carry no words of their own in v1; the turn's diff below shows what changed.
              return null
          }
        })}
      </ol>

      {thread.diffTurns.map(ordinal => (
        <CompanyWorkDiffView copy={copy} key={ordinal} load={turn => source.diff(threadId, turn)} ordinal={ordinal} />
      ))}

      <ReplyComposer
        copy={copy}
        enabled={authorityActs}
        onSent={() => load(true)}
        send={text => source.reply(threadId, text)}
      />

      <ConfirmDialog
        busyLabel={copy.stopRunStoppingAction}
        cancelLabel={copy.cancelAction}
        confirmLabel={copy.stopRunConfirmAction}
        description={copy.stopRunConfirmBody}
        destructive
        doneLabel={copy.doneAction}
        onClose={() => setStopOpen(false)}
        onConfirm={async () => {
          if (!activeRunId) {
            throw new Error(copy.stopRunChangedNotice)
          }

          try {
            const result = await source.stop(threadId, activeRunId)
            if (!result.stopped) {throw new Error(copy.stopRunError)}
          } catch (error) {
            const code = teammateErrorCode(error)

            throw new Error(code === 'run_changed' ? copy.stopRunChangedNotice : code === 'rate_limited' ? copy.errorRateLimited : copy.stopRunError)
          }

          setStopNotice(copy.stopRunSuccessToast)
          load(true)
        }}
        open={stopOpen}
        title={copy.stopRunConfirmTitle}
      />
    </section>
  )
}

function ReplyComposer({
  copy,
  enabled,
  onSent,
  send
}: {
  copy: CompanyWorkCopy
  enabled: boolean
  onSent: () => void
  send: (text: string) => Promise<CompanyWorkReplyResult>
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<{ text: string; tone: 'alert' | 'status' } | null>(null)

  if (!enabled) {
    return (
      <Textarea
        aria-label={copy.composerReadOnlyPlaceholder}
        data-company-work-composer="read_only"
        disabled
        placeholder={copy.composerReadOnlyPlaceholder}
        value=""
      />
    )
  }

  const submit = async () => {
    const body = text.trim()

    if (!body || sending) {
      return
    }

    setSending(true)
    setNotice(null)

    try {
      const result = await send(body)
      setText('')
      setNotice(result.state === 'started'
        ? { text: copy.replyStatusStarted, tone: 'status' }
        : result.state === 'queued'
          ? { text: companyWorkFormat.replyStatusQueuedPosition(copy, result.position), tone: 'status' }
          : null)
      onSent()
    } catch (error) {
      // The text stays in the composer on every refusal.
      setNotice({ text: replyErrorText(copy, teammateErrorCode(error)), tone: 'alert' })
    } finally {
      setSending(false)
    }
  }

  return (
    <form
      className="grid gap-1.5"
      data-company-work-composer="reply"
      onSubmit={event => {
        event.preventDefault()
        void submit()
      }}
    >
      <Textarea
        aria-label={copy.composerPlaceholder}
        disabled={sending}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void submit()
          }
        }}
        placeholder={copy.composerPlaceholder}
        value={text}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-(--atum-ink-muted)">{copy.composerQueueHint}</span>
        <Button disabled={sending || !text.trim()} size="sm" type="submit">
          {sending ? copy.composerSending : copy.composerSendAction}
        </Button>
      </div>
      {notice && <WorkNotice tone={notice.tone}>{notice.text}</WorkNotice>}
    </form>
  )
}
