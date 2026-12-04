import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Hash, Messages, Pencil, PencilLine, Send, Trash2 } from '@/lib/icons'

import {
  matrixDraftKey,
  type MatrixDraftRecord,
  type MatrixDraftsSnapshot
} from '../../../shared/matrix-drafts'
import type { MatrixScheduledPostsBridge } from '../../../shared/matrix-team-space-scheduled'

import type { CompanyActivityRoomLabel } from './activity'
import { useDraftsCopy } from './drafts-copy'
import { scheduleAttempts } from './scheduled-attempt'
import { invalidateScheduledPosts } from './scheduled-availability'
import { ScheduledPostsList, ScheduleSendMenu } from './scheduled-posts'
import { useScheduledPostsCopy } from './scheduled-posts-copy'

export interface CompanyDraftsViewProps {
  drafts: MatrixDraftsSnapshot
  onOpen(draft: MatrixDraftRecord): Promise<void>
  rooms: readonly CompanyActivityRoomLabel[]
  /**
   * Mattermost's "Delete draft": the account-data record is cleared on every device. 'pending': the deletion is queued
   * on this device (offline) and the draft is still there for now.
   */
  onDelete?(draft: MatrixDraftRecord): Promise<'saved' | 'pending' | void>
  /** Mattermost's "Send now": the draft goes to its room or thread, then leaves the list. */
  onSendNow?(draft: MatrixDraftRecord): Promise<void>
  /** Scheduled posts, where the platform serves them: the Scheduled tab and each draft's Schedule. */
  scheduled?: { bridge: MatrixScheduledPostsBridge; companyId: string; accountKey?: string }
}

/** Reapply the current platform directory before any draft text reaches the screen. */
export function authorizedCompanyDrafts(
  drafts: readonly MatrixDraftRecord[],
  rooms: readonly CompanyActivityRoomLabel[]
): MatrixDraftRecord[] {
  const allowed = new Set(rooms.map(room => room.roomId))

  return drafts.filter(draft => allowed.has(draft.room_id))
}

/** Company-local view over the account's private, bounded Matrix draft record, and its scheduled posts. */
export function CompanyDraftsView({ drafts, onDelete, onOpen, onSendNow, rooms, scheduled }: CompanyDraftsViewProps) {
  const { locale } = useI18n()
  const copy = useDraftsCopy()
  const scheduleCopy = useScheduledPostsCopy()
  const [tab, setTab] = useState<'drafts' | 'scheduled'>('drafts')
  const [opening, setOpening] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [deleting, setDeleting] = useState<MatrixDraftRecord>()
  const [scheduledCount, setScheduledCount] = useState(0)
  const [refresh, setRefresh] = useState(0)
  // One attempt per message, kept per account across view changes and shared with the composers: a retry after a lost
  // answer resends the original request with its request ID, never a second post.
  const attempts = useMemo(() => scheduled ? scheduleAttempts(scheduled.bridge.schedule, undefined, scheduled.accountKey) : undefined,
    [scheduled?.bridge.schedule, scheduled?.accountKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.roomId, room])), [rooms])
  const rows = authorizedCompanyDrafts(drafts.records, rooms)
  const date = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale]
  )

  const run = (key: string, action: () => Promise<void>) => {
    setOpening(key)
    setFailed(false)
    void action().catch(() => setFailed(true)).finally(() => setOpening(undefined))
  }

  return (
    <section aria-labelledby="company-drafts-title" className="flex min-h-0 flex-1 flex-col" data-matrix-company-drafts>
      <header className="flex h-12 shrink-0 items-center gap-(--ak-s2) border-b border-(--ak-line) px-(--ak-s5)">
        <PencilLine aria-hidden className="ak-icon ak-icon--sm text-(--ak-ink-3)" />
        <h2 className="[font:var(--ak-t-headline)] text-(--ak-ink)" id="company-drafts-title">
          {copy.title}
        </h2>
        {scheduled && (
          <div aria-label={copy.title} className="ak-seg ak-seg--sm ms-auto" role="tablist">
            {(['drafts', 'scheduled'] as const).map(value => (
              <button aria-selected={tab === value} className={tab === value ? 'is-selected' : undefined} key={value}
                onClick={() => setTab(value)} role="tab" type="button">
                {value === 'drafts' ? scheduleCopy.draftsTab(rows.length) : scheduleCopy.scheduledTab(scheduledCount)}
              </button>
            ))}
          </div>
        )}
      </header>
      {scheduled && (
        <div className={tab === 'scheduled' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'} role="tabpanel">
          <ScheduledPostsList bridge={scheduled.bridge} companyId={scheduled.companyId} onCount={count => setScheduledCount(count)}
            onRefused={invalidateScheduledPosts}
            refresh={refresh} rooms={rooms} />
        </div>
      )}
      <div className={tab === 'drafts' ? 'min-h-0 flex-1 overflow-y-auto' : 'hidden'} role={scheduled ? 'tabpanel' : undefined}>
        {failed && (
          <NoticeBand className="mx-(--ak-s5) mt-(--ak-s4)" role="alert">
            {copy.failed}
          </NoticeBand>
        )}
        {rows.length === 0 && <EmptyState className="m-auto p-8" description={copy.emptyBody} title={copy.emptyTitle} />}
        {rows.length > 0 && (
          <ul role="list">
            {rows.map(draft => {
              const room = roomsById.get(draft.room_id)!
              const key = matrixDraftKey({ roomId: draft.room_id, threadRootId: draft.thread_root_id })

              return (
                <li className="group relative hover:bg-(--ak-fill-hover)" data-company-draft={key} key={key}>
                  <button
                    aria-label={`${copy.open(room.name)}: ${draft.text}`}
                    className="grid w-full min-w-0 gap-(--ak-s1) px-(--ak-s5) py-(--ak-s4) text-start focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-(--ak-focus)"
                    disabled={Boolean(opening)}
                    onClick={() => run(key, () => onOpen(draft))}
                    type="button"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 [font:var(--ak-t-caption)] text-(--ak-ink-3)">
                      {room.kind === 'channel' ? (
                        <Hash aria-hidden className="ak-icon ak-icon--sm shrink-0" />
                      ) : (
                        <Messages aria-hidden className="ak-icon ak-icon--sm shrink-0" />
                      )}
                      <span className="truncate">{room.name}</span>
                      <span aria-hidden>·</span>
                      <span>{draft.thread_root_id ? copy.threadDraft : copy.roomDraft}</span>
                    </span>
                    <span className="line-clamp-2 whitespace-pre-wrap break-words [font:var(--ak-t-chat)] text-(--ak-ink)">
                      {draft.text}
                    </span>
                    <span className="[font:var(--ak-t-caption)] text-(--ak-ink-3)">
                      {copy.updated(date.format(draft.updated_at))}
                    </span>
                  </button>
                  {/* Mattermost's draft actions, on hover or focus: Delete, Edit, Send now, Schedule. */}
                  <span className="absolute end-(--ak-s4) top-(--ak-s3) flex gap-(--ak-s1) rounded-(--ak-r-control) bg-(--ak-surface) opacity-0 shadow-(--ak-shadow-1) group-focus-within:opacity-100 group-hover:opacity-100"
                    data-company-draft-actions>
                    {onDelete && (
                      <Tip label={scheduleCopy.deleteDraft}>
                        <Button aria-label={scheduleCopy.deleteDraft} disabled={Boolean(opening)} onClick={() => setDeleting(draft)}
                          size="icon-sm" variant="ghost"><Trash2 aria-hidden /></Button>
                      </Tip>
                    )}
                    <Tip label={scheduleCopy.editPost}>
                      <Button aria-label={scheduleCopy.editPost} disabled={Boolean(opening)} onClick={() => run(key, () => onOpen(draft))}
                        size="icon-sm" variant="ghost"><Pencil aria-hidden /></Button>
                    </Tip>
                    {onSendNow && (
                      <Tip label={scheduleCopy.sendNow}>
                        <Button aria-label={scheduleCopy.sendNow} disabled={Boolean(opening) || !draft.text.trim()}
                          onClick={() => run(key, () => onSendNow(draft))} size="icon-sm" variant="ghost"><Send aria-hidden /></Button>
                      </Tip>
                    )}
                    {scheduled && onDelete && (
                      <ScheduleSendMenu disabled={Boolean(opening) || !draft.text.trim()} onSchedule={async at => {
                        const result = await attempts!.run({
                          companyId: scheduled.companyId,
                          roomId: draft.room_id,
                          ...(draft.thread_root_id ? { threadRootId: draft.thread_root_id } : {}),
                          body: draft.text.trim(),
                          scheduledAt: at
                        // Scheduled: it is no longer a draft (Mattermost moves it to Scheduled). The request ID is kept
                        // until the draft is confirmed gone too (not failed, not still queued on this device), so the
                        // same draft can't become a second post (review round 6).
                        }, async () => await onDelete(draft) !== 'pending')

                        if (!result.ok) {throw new Error(result.error)}
                        setRefresh(value => value + 1)
                      }} />
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <ConfirmDialog confirmLabel={scheduleCopy.delete} description={scheduleCopy.deleteDraftBody} destructive dismissOnConfirm
        onClose={() => setDeleting(undefined)} onConfirm={async () => { if (deleting && onDelete) {await onDelete(deleting)} }}
        open={Boolean(deleting)} title={scheduleCopy.deleteDraftTitle} />
    </section>
  )
}
