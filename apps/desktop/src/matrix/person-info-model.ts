import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import type {
  MatrixRoomSharedItem,
  MatrixRoomSharedPage,
  MatrixRoomSharedSection
} from '../../shared/matrix-room-shared'

import { personalChatActions } from './roster-model'

/**
 * Which side panel a chat's header toggle opens. A chat with people (a one-to-one chat with a
 * person, or a personal group) gets the conversation info panel: who they are, what was shared,
 * what you can do to the chat. Assistant, agent, app, Team Space and typed rooms are not personal
 * chats here and keep the workbench.
 */
export type MatrixConversationInfo = { kind: 'person'; userId?: string } | { kind: 'group' }

export function matrixConversationInfo(
  room: MatrixRoom | undefined,
  snapshot: MatrixSnapshot
): MatrixConversationInfo | null {
  if (!room) {
    return null
  }

  const actions = personalChatActions(room, snapshot)

  if (actions.end === 'delete') {
    return { kind: 'person', ...(actions.person ? { userId: actions.person } : {}) }
  }

  return actions.end === 'leave' ? { kind: 'group' } : null
}

/**
 * The Team Spaces you share with a person, as the rooms this device has synced say it: a company
 * channel or conversation both of you are joined to. Display only; the platform owns membership.
 */
export function matrixSharedCompanies(snapshot: MatrixSnapshot, userId: string | undefined): string[] {
  if (!userId) {
    return []
  }

  const companies = new Set<string>()

  for (const room of snapshot.rooms) {
    const companyId = room.companyChannel?.companyId ?? room.companyConversation?.companyId

    if (
      companyId &&
      room.membership === 'join' &&
      room.participants?.some(member => member.userId === userId && member.membership === 'join')
    ) {
      companies.add(companyId)
    }
  }

  return [...companies]
}

/**
 * What would make a section's first page stale: the newest loaded message that could have added
 * to it (an attachment for photos and files, a message with a web address for links). The panel
 * reads again only when this changes, never on every message.
 */
export function matrixSharedRevision(messages: readonly MatrixMessage[], section: MatrixRoomSharedSection): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!

    if (message.pending || message.failed || message.redacted) {
      continue
    }

    if (section === 'links' ? !message.attachment && /https?:\/\//iu.test(message.body) : message.attachment) {
      return message.id
    }
  }

  return ''
}

function sharedPage(value: unknown, section: MatrixRoomSharedSection): MatrixRoomSharedPage {
  const page = value as Partial<MatrixRoomSharedPage> | null

  if (
    !page ||
    page.section !== section ||
    !Array.isArray(page.items) ||
    (page.source !== 'server' && page.source !== 'device') ||
    !Number.isSafeInteger(page.unreadable) ||
    (page.next !== undefined && typeof page.next !== 'string')
  ) {
    throw new Error('matrix_room_shared_unavailable')
  }

  return page as MatrixRoomSharedPage
}

export interface MatrixRoomSharedState {
  items: MatrixRoomSharedItem[]
  state: 'loading' | 'ready' | 'failed'
  more: boolean
  loadingMore: boolean
  /** `device`: an encrypted chat, read and decrypted on this Mac. */
  source?: MatrixRoomSharedPage['source']
  unreadable: number
  loadMore(): void
  retry(): void
}

interface SharedValue {
  key: string
  items: MatrixRoomSharedItem[]
  state: 'loading' | 'ready' | 'failed'
  next?: string
  source?: MatrixRoomSharedPage['source']
  unreadable: number
  /** The newest page's share of `unreadable`, replaced when that page is read again. */
  headUnreadable: number
  loadingMore: boolean
}

/**
 * Loaded pages with a fresh read of the newest page laid over them. The fresh page is the truth for
 * the stretch it covers (new items appear, a deleted one goes); items older than anything it
 * returned stay, and so does the deepest cursor already reached, so "See all" keeps its place.
 * A fresh page that reached the room's start covers everything.
 */
export function matrixRoomSharedRefreshed(
  previous: Pick<SharedValue, 'items' | 'next' | 'unreadable' | 'headUnreadable'>,
  fresh: MatrixRoomSharedPage
): Pick<SharedValue, 'items' | 'next' | 'unreadable' | 'headUnreadable'> {
  if (!fresh.next) {
    return { items: fresh.items, unreadable: fresh.unreadable, headUnreadable: fresh.unreadable }
  }

  const ids = new Set(fresh.items.map(item => item.id))
  const oldest = fresh.items.length ? Math.min(...fresh.items.map(item => item.at)) : Number.POSITIVE_INFINITY
  const older = previous.items.filter(item => !ids.has(item.id) && item.at < oldest)

  return {
    items: [...fresh.items, ...older],
    ...(previous.next ? { next: previous.next } : {}),
    unreadable: Math.max(0, previous.unreadable - previous.headUnreadable) + fresh.unreadable,
    headUnreadable: fresh.unreadable
  }
}

/** The pages last shown, so returning to a chat shows its panel whole while the page is read again.
 * In memory only, for this account ({@link forgetMatrixRoomShared}). */
const KEPT_PAGES = 48
const keptPages = new Map<string, SharedValue>()

function keepPage(value: SharedValue, limit: number) {
  keptPages.delete(value.key)
  keptPages.set(value.key, { ...value, items: value.items.slice(0, limit), loadingMore: false })

  if (keptPages.size > KEPT_PAGES) {
    keptPages.delete(keptPages.keys().next().value!)
  }
}

/** Forgets every kept page: they belong to the account that is leaving. */
export function forgetMatrixRoomShared() {
  keptPages.clear()
  thumbnails.clear()
  cachedChars = 0
  // The request identity check in readThumbnail also fences completions still in flight.
  thumbnailReads.clear()
}

/** Run before publishing to React. An outgoing account's effect cleanup is too late for the
 * next account's first render, and a departure may happen while the panel is closed. */
export function reconcileMatrixRoomShared(previous: MatrixSnapshot, next: MatrixSnapshot) {
  if (!next.identity || next.state === 'signed_out' || previous.identity?.userId !== next.identity.userId ||
      previous.identity.deviceId !== next.identity.deviceId || !next.rooms.length) {
    forgetMatrixRoomShared()

    return
  }

  if (previous.rooms === next.rooms && previous.departedRoomIds === next.departedRoomIds &&
      previous.redactedEventIds === next.redactedEventIds) { return }

  if (!keptPages.size && !thumbnails.size && !thumbnailReads.size) { return }

  const joined = new Set(next.rooms.filter(room => room.membership === 'join').map(room => room.id))

  for (const id of next.departedRoomIds ?? []) { joined.delete(id) }
  const redacted = new Set(next.redactedEventIds)

  for (const [key, page] of keptPages) {
    if (!joined.has(key.split('\u0000')[0]!) || page.items.some(item => redacted.has(item.eventId))) {
      keptPages.delete(key)
    }
  }

  for (const key of [...thumbnails.keys(), ...thumbnailReads.keys()]) {
    const [roomId, eventId] = key.split('\u0000')

    if (!joined.has(roomId!) || redacted.has(eventId!)) {
      forget(key)
      thumbnailReads.delete(key)
    }
  }
}

function loadingPage(key: string): SharedValue {
  return { key, items: [], state: 'loading', unreadable: 0, headUnreadable: 0, loadingMore: false }
}

/**
 * One section of what a chat has shared, newest first: a bounded first read when the panel (or
 * "See all") opens, then one more bounded read per `loadMore`. When `revision` moves (something new
 * arrived in the open chat), the newest page is read again and merged into what is already loaded,
 * without a loading flash and without losing older pages. A chat opened before starts from what it last
 * showed until its first read replaces it. A read for another chat or section
 * never lands in this one (generation guard).
 */
export function useMatrixRoomShared(
  roomId: string,
  section: MatrixRoomSharedSection,
  limit: number,
  revision = '',
  keepPreview = false
): MatrixRoomSharedState {
  const [attempt, setAttempt] = useState(0)
  const key = `${roomId}\u0000${section}\u0000${limit}`
  const [value, setValue] = useState(() => loadingPage(key))
  const live = useRef(key)
  live.current = key
  // The revision the newest page was last read at, and whether a re-read is under way.
  const readAt = useRef(revision)
  const refreshing = useRef(false)

  useEffect(() => {
    let current = true

    readAt.current = revision
    refreshing.current = false
    setValue(previous => (previous.key === key && previous.state === 'loading' ? previous : loadingPage(key)))
    window.atumMatrix
      .command({ kind: 'roomShared', roomId, section, limit })
      .then(raw => {
        const page = sharedPage(raw, section)

        if (current) {
          setValue({
            key,
            items: page.items,
            state: 'ready',
            ...(page.next ? { next: page.next } : {}),
            source: page.source,
            unreadable: page.unreadable,
            headUnreadable: page.unreadable,
            loadingMore: false
          })
        }
      })
      .catch(() => {
        if (current) {
          setValue({ ...loadingPage(key), state: 'failed' })
        }
      })

    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `revision` is read, not followed: a new one re-reads the newest page below
  }, [attempt, key, limit, roomId, section])

  const ready = value.key === key && value.state === 'ready'

  // Cache only bounded previews. A "See all" cursor and its accumulated pages belong to one visit.
  useLayoutEffect(() => {
    if (!keepPreview || value.key !== key) { return }

    if (ready) { keepPage(value, limit) }
    else if (value.state === 'failed') { keptPages.delete(key) }
  }, [keepPreview, key, limit, ready, value])

  useEffect(() => {
    if (!ready || refreshing.current || readAt.current === revision) {
      return
    }

    const at = revision
    refreshing.current = true
    readAt.current = at
    window.atumMatrix
      .command({ kind: 'roomShared', roomId, section, limit })
      .then(raw => {
        const page = sharedPage(raw, section)

        setValue(previous => {
          if (previous.key !== key || live.current !== key || previous.state !== 'ready') {
            return previous
          }

          // `next` comes from the merge alone: absent there means the room's start was reached.
          const { next: _next, ...rest } = previous

          return { ...rest, ...matrixRoomSharedRefreshed(previous, page), source: page.source }
        })
      })
      // A failed re-read keeps what is shown; the next revision tries again.
      .catch(() => {})
      .finally(() => {
        if (live.current === key) {
          refreshing.current = false
          // Something newer may have arrived while this read was out: read once more.
          setValue(previous => (previous.key === key ? { ...previous } : previous))
        }
      })
  }, [key, limit, ready, revision, roomId, section, value])

  // A cached preview is presentation only. It cannot start a competing refresh before the first read settles.
  const current = value.key === key ? value : loadingPage(key)
  const scoped = keepPreview && current.state === 'loading' ? keptPages.get(key) ?? current : current

  const loadMore = useCallback(() => {
    if (value.key !== key || !value.next || value.loadingMore) {
      return
    }

    const from = value.next
    setValue(previous => (previous.key === key ? { ...previous, loadingMore: true } : previous))
    window.atumMatrix
      .command({ kind: 'roomShared', roomId, section, limit, from })
      .then(raw => {
        const page = sharedPage(raw, section)

        setValue(previous => {
          // A re-read of the newest page may have landed meanwhile; only the cursor this read
          // started from may be advanced.
          if (previous.key !== key || live.current !== key || previous.next !== from) {
            return previous.key === key ? { ...previous, loadingMore: false } : previous
          }

          const seen = new Set(previous.items.map(item => item.id))

          return {
            ...previous,
            items: [...previous.items, ...page.items.filter(item => !seen.has(item.id))],
            next: page.next,
            unreadable: previous.unreadable + page.unreadable,
            loadingMore: false
          }
        })
      })
      .catch(() => setValue(previous => (previous.key === key ? { ...previous, loadingMore: false } : previous)))
  }, [key, limit, roomId, section, value])

  return {
    items: scoped.items,
    state: scoped.state,
    more: Boolean(scoped.next),
    loadingMore: scoped.loadingMore,
    ...(scoped.source ? { source: scoped.source } : {}),
    unreadable: scoped.unreadable,
    loadMore,
    retry: () => setAttempt(count => count + 1)
  }
}

/** Pictures already read this window, by room and event: a small in-memory cache, never disk. */
const THUMBNAIL_LIMIT = 96
const THUMBNAIL_PARALLEL = 4
/** At most this many `data:` URL characters (about bytes: base64 is one byte a character) kept at once, so a room
 * of old photos whose small originals stand in for thumbnails (up to 8 MiB each) can't pile up hundreds of MiB. */
export const MATRIX_THUMBNAIL_CACHE_CHARS = 48 * 1024 * 1024
const thumbnails = new Map<string, string | null>()
const thumbnailReads = new Map<string, Promise<string | null>>()
const waiting: Array<() => void> = []
let reading = 0
let cachedChars = 0

function forget(key: string) {
  const value = thumbnails.get(key)
  cachedChars -= value?.length ?? 0
  thumbnails.delete(key)
}

function remember(key: string, value: string | null) {
  forget(key)
  const size = value?.length ?? 0

  // One picture larger than the whole budget is shown by whoever asked for it, never kept.
  if (size > MATRIX_THUMBNAIL_CACHE_CHARS) {
    return
  }

  while (thumbnails.size > 0 && (thumbnails.size >= THUMBNAIL_LIMIT || cachedChars + size > MATRIX_THUMBNAIL_CACHE_CHARS)) {
    const oldest = thumbnails.keys().next().value

    if (oldest === undefined) {
      break
    }

    forget(oldest)
  }

  thumbnails.set(key, value)
  cachedChars += size
}

/** Test seam: how many `data:` URL characters the cache holds now. */
export function matrixThumbnailCacheCharsForTest(): number {
  return cachedChars
}

async function slot<T>(run: () => Promise<T>, current: () => boolean): Promise<T | null> {
  if (reading >= THUMBNAIL_PARALLEL) {
    await new Promise<void>(resolve => waiting.push(resolve))

    // A queued request must not start under another account or after its room has gone.
    if (!current()) {
      waiting.shift()?.()

      return null
    }
  }

  reading++

  try {
    return await run()
  } finally {
    reading--
    waiting.shift()?.()
  }
}

export interface ReadThumbnailOptions {
  /** Timeline previews only: never fall back to downloading/decrypting an encrypted original. */
  thumbnailOnly?: boolean
  /** Evict any cached entry before reading (e.g. after a browser decode failure on retry). */
  bypassCache?: boolean
}

function thumbnailKey(roomId: string, eventId: string, thumbnailOnly?: boolean): string {
  return thumbnailOnly ? `${roomId}\u0000${eventId}\u0000thumb` : `${roomId}\u0000${eventId}`
}

/** Evict a cached thumbnail (for example when the browser rejects its bytes on decode). */
export function evictThumbnail(
  roomId: string,
  eventId: string,
  options: Pick<ReadThumbnailOptions, 'thumbnailOnly'> = {}
): void {
  const key = thumbnailKey(roomId, eventId, options.thumbnailOnly)
  forget(key)
  thumbnailReads.delete(key)
}

/** A photo's or video's picture by room and event, through the shared in-memory cache: a `data:` URL, or
 * null when it has none. A failed read is not remembered, so asking again retries. */
export function readThumbnail(
  roomId: string,
  eventId: string,
  options: ReadThumbnailOptions = {}
): Promise<string | null> {
  const { bypassCache = false, thumbnailOnly = false } = options
  const key = thumbnailKey(roomId, eventId, thumbnailOnly)

  if (bypassCache) {
    forget(key)
  } else if (thumbnails.has(key)) {
    return Promise.resolve(thumbnails.get(key)!)
  }

  const pending = bypassCache ? undefined : thumbnailReads.get(key)

  if (pending) {
    return pending
  }

  let request!: Promise<string | null>

  request = slot(() =>
    window.atumMatrix.command({
      kind: 'roomSharedThumbnail',
      roomId,
      eventId,
      ...(thumbnailOnly ? { thumbnailOnly: true as const } : {})
    }), () => thumbnailReads.get(key) === request
  )
    .then(value => {
      const url = typeof value === 'string' && value.startsWith('data:image/') ? value : null

      if (thumbnailReads.get(key) === request) {
        remember(key, url)
      }

      return url
    })
    .finally(() => {
      if (thumbnailReads.get(key) === request) {
        thumbnailReads.delete(key)
      }
    })

  thumbnailReads.set(key, request)

  return request
}

/** Test seam: forget every picture, as a new window would. */
export function resetMatrixRoomSharedThumbnailsForTest() {
  thumbnails.clear()
  cachedChars = 0
  thumbnailReads.clear()
  waiting.length = 0
  reading = 0
}

/** A shared photo's or video's picture: undefined while it loads, null when there is none. */
export function useMatrixRoomSharedThumbnail(roomId: string, item: MatrixRoomSharedItem): string | null | undefined {
  const key = `${roomId}\u0000${item.eventId}`

  const [value, setValue] = useState<{ key: string; url: string | null | undefined }>(() => ({
    key,
    url: item.preview ? thumbnails.get(key) : null
  }))

  useEffect(() => {
    if (!item.preview) {
      return
    }

    let current = true

    readThumbnail(roomId, item.eventId).then(
      url => current && setValue({ key, url }),
      () => current && setValue({ key, url: null })
    )

    return () => {
      current = false
    }
  }, [item.eventId, item.preview, key, roomId])

  return !item.preview ? null : value.key === key ? value.url : thumbnails.get(key)
}
