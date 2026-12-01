import { useCallback, useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { CalendarCheck, ChevronDown, Clock, Copy, Hash, Messages, Pencil, Send, Trash2 } from '@/lib/icons'

import {
  MATRIX_SCHEDULED_POST_BODY_MAX,
  matrixScheduleChoices,
  type MatrixScheduledPost,
  type MatrixScheduledPostsBridge,
  parseMatrixScheduledPost
} from '../../../shared/matrix-team-space-scheduled'
import { focusDialogField, MatrixDialogHeader } from '../dialog-header'

import type { CompanyActivityRoomLabel } from './activity'
import { type ScheduledPostsCopy, useScheduledPostsCopy } from './scheduled-posts-copy'

function pad(value: number): string {
  return value.toString().padStart(2, '0')
}

function dateValue(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

function timeValue(at: Date): string {
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`
}

/** Mattermost's custom time: a date and a time in the person's own timezone, never in the past. */
export function ScheduleTimeDialog({ copy, initial, now = () => new Date(), onClose, onSubmit, title }: {
  copy: ScheduledPostsCopy
  initial?: number
  now?: () => Date
  onClose(): void
  onSubmit(at: number): Promise<void>
  title: string
}) {
  const start = new Date(initial ?? matrixScheduleChoices(now())[0]!.at.getTime())
  const [date, setDate] = useState(dateValue(start))
  const [time, setTime] = useState(timeValue(start))
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string>()

  const submit = () => {
    const [year, month, day] = date.split('-').map(Number)
    const [hours, minutes] = time.split(':').map(Number)
    const at = new Date(year!, (month ?? 1) - 1, day, hours, minutes, 0, 0).getTime()

    if (!Number.isFinite(at) || at <= now().getTime()) {
      setProblem(copy.pastTime)

      return
    }

    setPending(true)
    setProblem(undefined)
    void onSubmit(at).then(onClose, () => setProblem(copy.failed)).finally(() => setPending(false))
  }

  return (
    <Dialog onOpenChange={value => !value && !pending && onClose()} open>
      <DialogContent aria-describedby={undefined} className="atum-sheet max-w-sm" data-team-space-schedule-dialog
        onOpenAutoFocus={focusDialogField} showCloseButton={false}>
        <MatrixDialogHeader title={title} />
        <form className="grid grid-cols-2 gap-(--ak-s2)" id="team-space-schedule-time" onSubmit={event => {
          event.preventDefault()
          submit()
        }}>
          <label className="grid gap-(--ak-s1) [font:var(--ak-t-caption)] text-(--ak-ink-3)">
            {copy.date}
            <Input aria-label={copy.date} className="atum-input" disabled={pending} min={dateValue(now())}
              onChange={event => setDate(event.target.value)} required type="date" value={date} />
          </label>
          <label className="grid gap-(--ak-s1) [font:var(--ak-t-caption)] text-(--ak-ink-3)">
            {copy.time}
            <Input aria-label={copy.time} className="atum-input" disabled={pending}
              onChange={event => setTime(event.target.value)} required type="time" value={time} />
          </label>
        </form>
        {problem && <NoticeBand className="mt-3" role="alert" tone="failure">{problem}</NoticeBand>}
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} type="button" variant="ghost">{copy.cancel}</Button>
          <Button disabled={pending || !date || !time} form="team-space-schedule-time" type="submit">{copy.scheduleAction}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Slack's and Mattermost's split Send: the arrow beside it offers 9:00 tomorrow or Monday and a custom
 * time. Only drawn where the platform serves scheduled posts.
 */
export function ScheduleSendMenu({ disabled = false, now = () => new Date(), onSchedule }: {
  disabled?: boolean
  now?: () => Date
  onSchedule(at: number): Promise<void>
}) {
  const copy = useScheduledPostsCopy()
  const { locale } = useI18n()
  const [custom, setCustom] = useState(false)
  const [failed, setFailed] = useState(false)
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })
  const schedule = (at: number) => {
    setFailed(false)
    void onSchedule(at).catch(() => setFailed(true))
  }

  return (
    <>
      <DropdownMenu>
        <Tip label={copy.scheduleMessage}>
          <DropdownMenuTrigger asChild>
            <button aria-label={copy.scheduleMessage} className="ak-iconbtn ak-iconbtn--sm" data-team-space-schedule-send
              disabled={disabled} type="button">
              <ChevronDown aria-hidden className="ak-icon ak-icon--sm" />
            </button>
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="min-w-56" side="top">
          <DropdownMenuLabel>{copy.scheduleMessage}</DropdownMenuLabel>
          {matrixScheduleChoices(now()).map(choice => (
            <DropdownMenuItem key={choice.kind} onSelect={() => schedule(choice.at.getTime())}>
              <Clock aria-hidden />{copy.choice(choice.kind, time.format(choice.at))}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCustom(true)}>
            <CalendarCheck aria-hidden />{copy.customTime}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {failed && <span className="sr-only" role="alert">{copy.failed}</span>}
      {custom && <ScheduleTimeDialog copy={copy} now={now} onClose={() => setCustom(false)} onSubmit={onSchedule} title={copy.customTitle} />}
    </>
  )
}

type Pending = { kind: 'delete' | 'send' | 'reschedule' | 'edit'; post: MatrixScheduledPost }

/**
 * Mattermost's Scheduled tab: each post with where and when it goes, and Edit, Reschedule, Copy text,
 * Send now and Delete. A post whose room the current directory no longer admits is not shown.
 */
export function ScheduledPostsList({ bridge, companyId, onCount, refresh = 0, rooms }: {
  bridge: MatrixScheduledPostsBridge
  companyId: string
  onCount?(count: number, failed: number): void
  /** Bumped by the caller when it scheduled something, to read the list again. */
  refresh?: number
  rooms: readonly CompanyActivityRoomLabel[]
}) {
  const copy = useScheduledPostsCopy()
  const { locale } = useI18n()
  const [posts, setPosts] = useState<MatrixScheduledPost[]>()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const [draft, setDraft] = useState('')
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.roomId, room])), [rooms])
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale])

  const load = useCallback(async () => {
    const result = await bridge.list({ companyId })

    if (!result.ok) {throw new Error(result.error)}

    return result.value.map(post => parseMatrixScheduledPost(post, companyId)).filter(post => post !== null)
  }, [bridge, companyId])

  useEffect(() => {
    let live = true

    void load().then(value => live && setPosts(value), () => live && setFailed(true))

    return () => {live = false}
  }, [load, refresh])

  const shown = (posts ?? []).filter(post => roomsById.has(post.roomId)).sort((left, right) => left.scheduledAt - right.scheduledAt)

  useEffect(() => {
    onCount?.(shown.length, shown.filter(post => post.error).length)
  }, [onCount, shown.length, shown.filter(post => post.error).length]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (operation: () => Promise<{ ok: boolean; error?: string }>) => {
    setFailed(false)
    const result = await operation()

    if (!result.ok) {throw new Error(result.error ?? 'scheduled_post_failed')}
    setPosts(await load())
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-team-space-scheduled-posts>
      {failed && <NoticeBand className="mx-(--ak-s5) mt-(--ak-s4)" role="alert">{copy.failed}</NoticeBand>}
      {shown.some(post => post.error) && (
        <NoticeBand className="mx-(--ak-s5) mt-(--ak-s4)" data-team-space-scheduled-error role="alert" tone="failure">
          {copy.error(shown.find(post => post.error)!.error!)}
        </NoticeBand>
      )}
      {posts && shown.length === 0 && <EmptyState className="m-auto p-8" description={copy.emptyBody} title={copy.emptyTitle} />}
      {shown.length > 0 && (
        <ul role="list">
          {shown.map(post => {
            const room = roomsById.get(post.roomId)!
            const editing = pending?.kind === 'edit' && pending.post.id === post.id

            return (
              <li className="group grid gap-(--ak-s1) px-(--ak-s5) py-(--ak-s4) hover:bg-(--ak-fill-hover)" data-scheduled-post={post.id}
                key={post.id}>
                <span className="flex min-w-0 items-center gap-1.5 [font:var(--ak-t-caption)] text-(--ak-ink-3)">
                  {room.kind === 'channel' ? <Hash aria-hidden className="ak-icon ak-icon--sm shrink-0" />
                    : <Messages aria-hidden className="ak-icon ak-icon--sm shrink-0" />}
                  <span className="truncate">{room.name}</span>
                  <span aria-hidden>·</span>
                  <span className={post.error ? 'text-destructive' : undefined}>
                    {post.error ? copy.error(post.error) : copy.sendOn(date.format(post.scheduledAt))}
                  </span>
                </span>
                {editing ? (
                  <form className="grid gap-(--ak-s2)" onSubmit={event => {
                    event.preventDefault()
                    const body = draft.trim()

                    if (!body) {return}
                    void act(() => bridge.update({ companyId, id: post.id, body }))
                      .then(() => setPending(undefined), () => setFailed(true))
                  }}>
                    <Textarea aria-label={copy.editPost} maxLength={MATRIX_SCHEDULED_POST_BODY_MAX} onChange={event => setDraft(event.target.value)}
                      value={draft} />
                    <div className="flex justify-end gap-(--ak-s1)">
                      <Button onClick={() => setPending(undefined)} size="sm" type="button" variant="ghost">{copy.cancel}</Button>
                      <Button disabled={!draft.trim()} size="sm" type="submit">{copy.save}</Button>
                    </div>
                  </form>
                ) : (
                  <span className="line-clamp-3 whitespace-pre-wrap break-words [font:var(--ak-t-chat)] text-(--ak-ink)">{post.body}</span>
                )}
                {!editing && (
                  <span className="flex gap-(--ak-s1) opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" data-scheduled-post-actions>
                    {!post.error && (
                      <Tip label={copy.editPost}>
                        <Button aria-label={copy.editPost} onClick={() => {
                          setDraft(post.body)
                          setPending({ kind: 'edit', post })
                        }} size="icon-sm" variant="ghost"><Pencil aria-hidden /></Button>
                      </Tip>
                    )}
                    {!post.error && (
                      <Tip label={copy.reschedule}>
                        <Button aria-label={copy.reschedule} onClick={() => setPending({ kind: 'reschedule', post })} size="icon-sm"
                          variant="ghost"><Clock aria-hidden /></Button>
                      </Tip>
                    )}
                    <Tip label={copy.copyText}>
                      <Button aria-label={copy.copyText} onClick={() => void navigator.clipboard?.writeText(post.body).catch(() => {})}
                        size="icon-sm" variant="ghost"><Copy aria-hidden /></Button>
                    </Tip>
                    {!post.error && (
                      <Tip label={copy.sendNow}>
                        <Button aria-label={copy.sendNow} onClick={() => setPending({ kind: 'send', post })} size="icon-sm"
                          variant="ghost"><Send aria-hidden /></Button>
                      </Tip>
                    )}
                    <Tip label={copy.deleteScheduled}>
                      <Button aria-label={copy.deleteScheduled} onClick={() => setPending({ kind: 'delete', post })} size="icon-sm"
                        variant="ghost"><Trash2 aria-hidden /></Button>
                    </Tip>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <ConfirmDialog confirmLabel={copy.delete} description={copy.deleteScheduledBody} destructive dismissOnConfirm
        onClose={() => setPending(undefined)}
        onConfirm={() => pending ? act(() => bridge.cancel({ companyId, id: pending.post.id })) : undefined}
        open={pending?.kind === 'delete'} title={copy.deleteScheduledTitle} />
      <ConfirmDialog confirmLabel={copy.sendNow}
        description={pending?.kind === 'send' ? copy.sendNowBody(roomsById.get(pending.post.roomId)?.name ?? '') : undefined}
        dismissOnConfirm onClose={() => setPending(undefined)}
        onConfirm={() => pending ? act(() => bridge.sendNow({ companyId, id: pending.post.id })) : undefined}
        open={pending?.kind === 'send'} title={copy.sendNowTitle} />
      {pending?.kind === 'reschedule' && (
        <ScheduleTimeDialog copy={copy} initial={pending.post.scheduledAt} onClose={() => setPending(undefined)}
          onSubmit={at => act(() => bridge.update({ companyId, id: pending.post.id, scheduledAt: at }))} title={copy.reschedule} />
      )}
    </div>
  )
}
