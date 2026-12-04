import { useEffect, useMemo, useRef, useState } from 'react'

import { AtumSegmented } from '@/components/ui/atum-segmented'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useI18n } from '@/i18n'
import { Activity, AtSign, Hash, Messages } from '@/lib/icons'

import type { MatrixCompanyActivityItem, MatrixCompanyMentionsPage } from '../../../shared/matrix-company-activity'
import { MatrixMemberAvatar } from '../member-avatar'

import { useActivityCopy } from './activity-copy'

export interface CompanyActivityRoomLabel {
  roomId: string
  kind: 'channel' | 'conversation'
  name: string
}

export interface CompanyActivityViewProps {
  companyId: string
  items: readonly MatrixCompanyActivityItem[]
  rooms: readonly CompanyActivityRoomLabel[]
  onOpen(item: MatrixCompanyActivityItem): Promise<void>
  /** Mattermost's Recent mentions reach back through the whole history: one older server page per call. */
  onLoadOlderMentions?: (from?: string) => Promise<MatrixCompanyMentionsPage>
  pageSize?: number
  /** Messages deleted this session (bounded): an older row read before its deletion drops out. */
  redactedEventIds?: readonly string[]
}

/** How many empty server pages (mentions in other companies only) one click reads through. */
const OLDER_MENTION_PAGES_PER_CLICK = 3

/** Synced activity first, then older server mentions it does not already hold; newest first. */
export function mergeCompanyActivity(
  items: readonly MatrixCompanyActivityItem[],
  older: readonly MatrixCompanyActivityItem[]
): MatrixCompanyActivityItem[] {
  const merged = new Map<string, MatrixCompanyActivityItem>()

  for (const item of [...items, ...older]) {
    const key = `${item.roomId}\0${item.eventId}`

    if (!merged.has(key)) {
      merged.set(key, item)
    }
  }

  return [...merged.values()].sort((left, right) => right.sentAt - left.sentAt ||
    left.eventId.localeCompare(right.eventId) || left.roomId.localeCompare(right.roomId))
}

export function authorizedCompanyActivity(
  items: readonly MatrixCompanyActivityItem[],
  companyId: string,
  rooms: readonly CompanyActivityRoomLabel[]
): MatrixCompanyActivityItem[] {
  const allowed = new Set(rooms.map(room => room.roomId))

  return items.filter(item => item.companyId === companyId && allowed.has(item.roomId))
}

const activityAriaBody = (body: string) => body.length > 140 ? `${body.slice(0, 139)}…` : body

/** A company-local inbox over the SDK's bounded joined-room activity projection. */
export function CompanyActivityView({ companyId, items, onLoadOlderMentions, onOpen, pageSize = 25, redactedEventIds, rooms }: CompanyActivityViewProps) {
  const { locale } = useI18n()
  const copy = useActivityCopy()
  const [filter, setFilter] = useState<'all' | 'mentions'>('all')
  const [visible, setVisible] = useState(pageSize)
  const [opening, setOpening] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [older, setOlder] = useState<MatrixCompanyActivityItem[]>([])
  // `undefined`: not asked yet; a string: where the next older page starts; `null`: nothing older.
  const [olderFrom, setOlderFrom] = useState<string | null | undefined>(undefined)
  const [olderState, setOlderState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.roomId, room])), [rooms])
  const roomKey = rooms.map(room => room.roomId).join('\n')
  const redactedKey = redactedEventIds?.join('\n') ?? ''
  // Admission generation: it moves on every change of the admitted rooms, and never back. A page read under one
  // generation is dropped if any change happened before it landed, even one that later returned to the same rooms in
  // the same order (review round 5); comparing the room list itself would let that page through.
  const admissionRef = useRef({ roomKey, generation: 0, redacted: new Set(redactedEventIds ?? []) })
  admissionRef.current = {
    roomKey,
    generation: admissionRef.current.generation + (admissionRef.current.roomKey === roomKey ? 0 : 1),
    redacted: new Set(redactedEventIds ?? [])
  }

  // Older rows are a copy read from the server. A deletion since then removes the row's words here too, and a room
  // that left the directory takes its older rows with it: they never come back on re-admission from this copy.
  useEffect(() => {
    const admitted = new Set(roomKey ? roomKey.split('\n') : [])
    const deleted = new Set(redactedKey ? redactedKey.split('\n') : [])

    setOlder(current => {
      const kept = current.filter(item => admitted.has(item.roomId) && !deleted.has(item.eventId))

      return kept.length === current.length ? current : kept
    })
  }, [redactedKey, roomKey])
  // Older entries are the server's view when their page was read (redacted ones were left out then);
  // opening one shows the message as it is now. The directory recheck below applies to both.
  // Deletions are checked on render too, so a page that landed after the deletion never shows its words.
  const deletedNow = new Set(redactedEventIds ?? [])
  const authorized = authorizedCompanyActivity(
    mergeCompanyActivity(items, older.filter(item => !deletedNow.has(item.eventId))), companyId, rooms)
  const filtered = filter === 'mentions' ? authorized.filter(item => item.kind === 'mention') : authorized
  const shown = filtered.slice(0, visible)

  const date = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale]
  )

  const changeFilter = (next: 'all' | 'mentions') => {
    setFilter(next)
    setVisible(pageSize)
  }

  return (
    <section aria-labelledby="company-activity-title" className="flex min-h-0 flex-1 flex-col"
      data-matrix-company-activity>
      <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-(--ak-s2) border-b border-(--ak-line) px-(--ak-s5) py-(--ak-s2)">
        <div className="flex min-w-0 items-center gap-(--ak-s2)">
          <Activity aria-hidden className="size-4 shrink-0 text-(--ak-ink-3)" />
          <h2 className="truncate [font:var(--ak-t-headline)] text-(--ak-ink)"
            id="company-activity-title">
            {copy.title}
          </h2>
        </div>
        <AtumSegmented
          label={copy.filterLabel}
          onChange={changeFilter}
          options={[
            { id: 'all', label: copy.all },
            { id: 'mentions', label: copy.mentions }
          ]}
          value={filter}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed && <p className="px-(--ak-s5) pt-(--ak-s4) [font:var(--ak-t-body)] text-(--ak-danger)" role="alert">{copy.failed}</p>}
        {shown.length === 0 && (
          <EmptyState
            className="m-auto p-8"
            description={filter === 'mentions' ? copy.emptyMentionsBody : copy.emptyAllBody}
            title={filter === 'mentions' ? copy.emptyMentionsTitle : copy.emptyAllTitle}
          />
        )}
        {shown.length > 0 && (
          <ul className="divide-y divide-(--ak-line)" role="list">
            {shown.map(item => {
              const room = roomsById.get(item.roomId)!
              const key = `${item.roomId}\0${item.eventId}`

              return (
                <li className="group/activity hover:bg-(--ak-fill-hover)" key={key}>
                  <button
                    aria-label={`${copy.open(room.name)}: ${activityAriaBody(item.body)}`}
                    className="flex w-full min-w-0 gap-(--ak-s3) px-(--ak-s5) py-(--ak-s4) text-start focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-(--ak-focus)"
                    disabled={Boolean(opening)}
                    onClick={() => {
                      setOpening(key)
                      setFailed(false)
                      void onOpen(item).catch(() => setFailed(true)).finally(() => setOpening(undefined))
                    }}
                    type="button"
                  >
                    <MatrixMemberAvatar className="mt-(--ak-s1) size-8 text-xs"
                      id={item.senderId} name={item.senderName ?? copy.someone} presence={false} />
                    <span className="grid min-w-0 flex-1 gap-(--ak-s1)">
                      <span className="flex min-w-0 items-center gap-1.5 [font:var(--ak-t-caption)] text-(--ak-ink-3)">
                      {room.kind === 'channel'
                        ? <Hash aria-hidden className="size-4 shrink-0" />
                        : <Messages aria-hidden className="size-4 shrink-0" />}
                      <span className="truncate">{room.name}</span>
                      <span aria-hidden>·</span>
                      {item.kind === 'mention'
                        ? <AtSign aria-hidden className="size-4 shrink-0" />
                        : <Messages aria-hidden className="size-4 shrink-0" />}
                      <span>{item.kind === 'mention' ? copy.mention : copy.threadReply}</span>
                      {item.unread && (
                        <>
                          <span aria-hidden className="ms-auto size-2 shrink-0 rounded-full bg-(--ak-ink)" />
                          <span className="sr-only">{copy.unread}</span>
                        </>
                      )}
                      </span>
                      <span className="line-clamp-2 whitespace-pre-wrap break-words [font:var(--ak-t-chat)] text-(--ak-ink)">
                        {item.body}
                      </span>
                      <span className="[font:var(--ak-t-caption)] text-(--ak-ink-3)">
                        {item.senderName ?? copy.someone} · {date.format(item.sentAt)}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {visible < filtered.length ? (
          <div className="grid place-items-center p-(--ak-s4)">
            <Button onClick={() => setVisible(count => count + pageSize)} size="sm" variant="secondary">
              {copy.loadMore}
            </Button>
          </div>
        ) : filter === 'mentions' && onLoadOlderMentions && olderFrom !== null && (
          <div className="grid place-items-center gap-(--ak-s2) p-(--ak-s4)">
            {olderState === 'failed' && (
              <p className="[font:var(--ak-t-body)] text-(--ak-danger)" role="alert">{copy.olderFailed}</p>
            )}
            <Button
              data-company-activity-load-older
              disabled={olderState === 'loading'}
              onClick={() => {
                setOlderState('loading')
                const askedUnder = admissionRef.current.generation
                void (async () => {
                  let from: string | null | undefined = olderFrom
                  const found: MatrixCompanyActivityItem[] = []
                  const known = new Set([...items, ...older].map(item => `${item.roomId}\0${item.eventId}`))

                  // Only a mention of this company that is not already listed counts as something found.
                  for (let page = 0; page < OLDER_MENTION_PAGES_PER_CLICK && from !== null && !found.length; page++) {
                    const result: MatrixCompanyMentionsPage = await onLoadOlderMentions(from ?? undefined)
                    found.push(...result.items.filter(item =>
                      item.companyId === companyId && !known.has(`${item.roomId}\0${item.eventId}`)))
                    from = result.next ?? null
                  }

                  // The server's read flag is only how things stood when the page was read; a receipt
                  // from another device would never reach this copy. Older rows are history, as in
                  // Mattermost's Recent mentions: no unread dot. A row still in the live tail keeps its
                  // live state (`mergeCompanyActivity` prefers it).
                  // Admission changed while the pages were read (a room left, a reconnect): this answer belongs to the
                  // earlier admission and is dropped whole; asking again reads under the current one.
                  if (admissionRef.current.generation !== askedUnder) {
                    setOlderState('idle')

                    return
                  }

                  const admittedNow = new Set(roomsById.keys())
                  const deleted = admissionRef.current.redacted
                  const landed = found.filter(item => admittedNow.has(item.roomId) && !deleted.has(item.eventId))
                  setOlder(current => [...current, ...landed.map(item => ({ ...item, unread: false }))])
                  setOlderFrom(from)
                  setVisible(count => count + pageSize)
                  setOlderState('idle')
                })().catch(() => setOlderState('failed'))
              }}
              size="sm"
              variant="secondary"
            >
              {copy.loadOlderMentions}
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
