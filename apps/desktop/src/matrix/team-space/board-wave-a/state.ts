import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  WAVE_A_LIMITS,
  type WaveACard,
  type WaveADisplayProperty,
  type WaveAError,
  type WaveAFilters,
  type WaveAGroupBy,
  type WaveALens,
  type WaveAListPage,
  type WaveASort,
  type WaveAViewDefinition
} from '../../../../shared/matrix-team-space-board-wave-a'
import { patchCompanySpacePreferences } from '../../company-space-store'

import {
  $waveAAvailability,
  nextWaveAFetchToken,
  rememberWaveAAvailability,
  stampWaveACards,
  type WaveAClient
} from './client'

/** How the person is looking at the board right now, per company scope (kept for the session). */
export interface WaveABoardPrefs {
  lens: WaveALens
  layout: 'board' | 'list'
  groupBy: WaveAGroupBy
  sort: WaveASort
  filters: WaveAFilters
  display: WaveADisplayProperty[]
  /** The saved view last applied, so Update and Delete act on it. */
  viewId: string | null
  collapsed: string[]
}

export const WAVE_A_DEFAULT_DISPLAY: WaveADisplayProperty[] = ['short_key', 'priority', 'labels', 'owners', 'due', 'ball']

export function defaultWaveABoardPrefs(): WaveABoardPrefs {
  return {
    lens: 'board',
    layout: 'list',
    groupBy: 'state_group',
    sort: 'rank',
    filters: {},
    display: [...WAVE_A_DEFAULT_DISPLAY],
    viewId: null,
    collapsed: ['cancelled']
  }
}

export const $waveABoardPrefs = atom<Readonly<Record<string, WaveABoardPrefs>>>({})

export function useWaveABoardPrefs(scope: string): [WaveABoardPrefs, (patch: Partial<WaveABoardPrefs>) => void] {
  const all = useStore($waveABoardPrefs)
  const prefs = all[scope] ?? defaultWaveABoardPrefs()

  const patch = useCallback((next: Partial<WaveABoardPrefs>) => {
    const current = $waveABoardPrefs.get()
    $waveABoardPrefs.set({ ...current, [scope]: { ...(current[scope] ?? defaultWaveABoardPrefs()), ...next } })
  }, [scope])

  return [prefs, patch]
}

export function prefsDefinition(prefs: WaveABoardPrefs): WaveAViewDefinition {
  return {
    layout: prefs.layout,
    group_by: prefs.groupBy,
    sort: prefs.sort,
    filters: prefs.filters,
    display_properties: prefs.display.slice(0, 8)
  }
}

export function definitionPrefs(definition: WaveAViewDefinition): Partial<WaveABoardPrefs> {
  return {
    layout: definition.layout,
    groupBy: definition.group_by,
    sort: definition.sort,
    filters: definition.filters,
    display: definition.display_properties
  }
}

/** Which group a card belongs in under the current grouping (an older `normal` reads as medium). */
export function cardGroup(card: WaveACard, groupBy: WaveAGroupBy): string {
  if (groupBy === 'priority') {
    return card.priority === 'normal' ? 'medium' : card.priority
  }

  return card.stateGroup
}

const WAITING_REASONS = new Set(['approval_needed', 'waiting_funding', 'blocked_dependency'])
const NEEDS_ME_REASONS = new Set(['needs_action', 'review_needed', 'blocked_dependency'])

/**
 * Whether a card the Shell just returned still belongs in the grouped read on screen, mirroring the read's
 * lens and filter predicates (0614 `company_board_wave_a_read`). `undefined` means this side cannot tell
 * (a lens that depends on who the viewer is, without a viewer ref): the caller re-reads the list instead.
 */
export function cardInView(
  card: WaveACard,
  query: { lens: WaveALens; filters: WaveAFilters },
  viewerMemberRef?: string,
  now = Date.now()
): boolean | undefined {
  const { filters } = query

  if ((filters.priority && card.priority !== filters.priority) ||
    (filters.label && !card.labels.includes(filters.label)) ||
    (filters.executorBot && card.executorBot !== filters.executorBot) ||
    (filters.channelId && card.channelId !== filters.channelId) ||
    (filters.projectId && card.projectId !== filters.projectId)) {
    return false
  }

  const reason = card.ball?.reason
  const actor = card.ball?.actor ?? null

  switch (query.lens) {
    case 'board':
      return true

    case 'triage':
      return card.status === 'suggested' && (!card.snoozedUntil || Date.parse(card.snoozedUntil) <= now)

    case 'running':
      return reason === 'bot_running'

    case 'waiting':
      if (reason !== undefined && WAITING_REASONS.has(reason)) {
        return true
      }

      if (reason !== 'needs_action' && reason !== 'review_needed') {
        return false
      }

      return viewerMemberRef ? actor !== viewerMemberRef : undefined
    case 'needs_me': {
      const approvalForMe = !['suggested', 'done', 'cancelled'].includes(card.status) &&
        card.approvals.some(approval => approval.state === 'pending' && approval.canDecide)

      if (approvalForMe) {
        return true
      }

      if (reason === undefined || !NEEDS_ME_REASONS.has(reason)) {
        return false
      }

      return viewerMemberRef ? actor === viewerMemberRef : undefined
    }

    default:
      return undefined
  }
}

/** The page with `cardId` gone from whichever group held it, that group's count one lower. */
function withoutCard(page: WaveAListPage, cardId: string): WaveAListPage {
  const holder = page.groups.find(group => group.cards.some(item => item.cardId === cardId))

  return holder
    ? {
        ...page,
        groups: page.groups.map(group => group === holder
          ? { ...group, count: Math.max(0, group.count - 1), cards: group.cards.filter(item => item.cardId !== cardId) }
          : group)
      }
    : page
}

/**
 * Cards per group a grouped read asks for, largest first. A page whose answer passes the 32 MiB read cap
 * (`too_large`: several groups of cards with long approval histories) is asked again at the next size down.
 */
export const WAVE_A_PAGE_STEPS = [WAVE_A_LIMITS.defaultPageCards, 10, 5, 2, 1] as const

function smallerPage(limit: number): number | undefined {
  return WAVE_A_PAGE_STEPS.find(step => step < limit)
}

/**
 * `denied` means the Shell refused this person the board while it was open: nothing it showed may stay.
 * `failed` keeps whatever was already on screen and offers a retry.
 */
export type WaveABoardStatus = 'probing' | 'off' | 'ready' | 'failed' | 'denied'

export interface WaveABoardState {
  status: WaveABoardStatus
  page: WaveAListPage | undefined
  loadingMore: ReadonlySet<string>
  refreshing: boolean
  loadMoreError: WaveAError | undefined
  /** Counts the person's Refresh/Retry presses, so an open task re-reads itself too (it may be off the list). */
  refreshTick: number
  refresh(): void
  loadMore(group: string): Promise<void>
  /** Puts a fresher card in its group, or takes it off the page when it no longer matches the lens/filters. */
  replaceCard(card: WaveACard): void
  /** Takes a card the Shell no longer shows (deleted, or no longer visible) off the page. */
  removeCard(cardId: string): void
}

export interface WaveABoardSource {
  client: WaveAClient
  /** The workspace's account+company scope: what the remembered availability is keyed by. */
  scope: string
  /** False when the preload has no Wave A bridge: the old board shows from the first frame, with no probe. */
  bridged: boolean
  viewerMemberRef?: string
}

/**
 * One grouped read per lens/grouping/sort/filter, then per-group pages on demand. A `missing` answer to the
 * grouped read means the Wave A route is off for this company (or never was): the caller shows the existing
 * board. A `denied` answer clears the page. Any other failure keeps what is on screen and offers a retry.
 */
export function useWaveABoard(
  source: WaveABoardSource,
  prefs: Pick<WaveABoardPrefs, 'lens' | 'groupBy' | 'sort' | 'filters'>
): WaveABoardState {
  const { bridged, client, scope, viewerMemberRef } = source
  const known = useStore($waveAAvailability)[scope]
  const [page, setPage] = useState<WaveAListPage>()
  const [status, setStatus] = useState<WaveABoardStatus>(!bridged || known === 'off' ? 'off' : 'probing')
  const [loadingMore, setLoadingMore] = useState<ReadonlySet<string>>(new Set())
  const [loadMoreError, setLoadMoreError] = useState<WaveAError>()
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [refreshTick, setRefreshTick] = useState(0)
  const generation = useRef(0)
  const pageRef = useRef(page)
  pageRef.current = page
  const filterKey = JSON.stringify(prefs.filters)

  // Every grouped read (first page or a later one) takes the next number. A card taken off the page (gone, or
  // edited out of the lens) records the newest number issued so far: an answer to a read issued at or before
  // it predates the removal, so that card may not come back from it (a delayed Refresh after the inspector's 404).
  const listSeq = useRef(0)
  const removedAt = useRef(new Map<string, { at: number; group?: string }>())

  const query = useMemo(
    () => ({ lens: prefs.lens, groupBy: prefs.groupBy, sort: prefs.sort, filters: JSON.parse(filterKey) as WaveAFilters }),
    [filterKey, prefs.groupBy, prefs.lens, prefs.sort]
  )

  // The page size that last fitted, kept for Refresh, Retry and Load more on this view; a new view starts over.
  const viewKey = `${scope}\u0000${JSON.stringify(query)}`
  const pageSize = useRef({ viewKey, limit: WAVE_A_LIMITS.defaultPageCards as number })

  if (pageSize.current.viewKey !== viewKey) {
    pageSize.current = { viewKey, limit: WAVE_A_LIMITS.defaultPageCards }
    removedAt.current.clear()
  }

  /** One grouped read that steps the page size down while the answer is too large to read. */
  const readList = useCallback(async (cursors?: Readonly<Record<string, string>>) => {
    const size = pageSize.current

    while (true) {
      const seq = ++listSeq.current
      const token = nextWaveAFetchToken()

      const result = await client.call({ operation: 'list', ...query, limit: size.limit, ...(cursors ? { cursors } : {}) })

      if (!result.ok && result.error === 'too_large') {
        const next = smallerPage(size.limit)

        if (next !== undefined && pageSize.current === size) {
          size.limit = next

          continue
        }

        return { seq, token, result: { ok: false as const, error: 'unavailable' as const } }
      }

      return { seq, token, result }
    }
  }, [client, query])

  /** Leaves out cards removed after this read was issued (with their counts), and forgets older removals. */
  const settle = useCallback((value: WaveAListPage, seq: number, whole: boolean): WaveAListPage => {
    let settled = value

    for (const [cardId, removed] of removedAt.current) {
      if (seq <= removed.at) {
        const had = settled.groups.some(group => group.cards.some(item => item.cardId === cardId))

        if (had) {
          settled = withoutCard(settled, cardId)
        } else if (!whole && removed.group) {
          // A delayed Load more page predates a page-1 removal in the same group: keep the decremented total.
          settled = {
            ...settled,
            groups: settled.groups.map(group =>
              group.group === removed.group ? { ...group, count: Math.max(0, group.count - 1) } : group
            )
          }
        }
      } else if (whole) {
        // A read issued after the removal is the Shell's truth for this card from here on.
        removedAt.current.delete(cardId)
      }
    }

    return settled
  }, [])

  const clearDeniedBoard = useCallback(() => {
    // Invalidate outstanding pages and clear this request's selection before showing the refusal.
    generation.current += 1
    patchCompanySpacePreferences(scope, { selectedCardId: null })
    setPage(undefined)
    setStatus('denied')
    setRefreshing(false)
    setLoadingMore(new Set())
    setLoadMoreError(undefined)
  }, [scope])

  useEffect(() => {
    if (!bridged) {
      return
    }

    const request = ++generation.current
    setRefreshing(true)
    setLoadMoreError(undefined)

    void readList().then(({ result, seq, token }) => {
      if (generation.current !== request) {
        return
      }

      setRefreshing(false)

      if (result.ok) {
        stampWaveACards(result.value.groups.flatMap(group => group.cards), token)
        rememberWaveAAvailability(scope, 'on')
        setPage(settle(result.value, seq, true))
        setStatus('ready')

        return
      }

      if (result.error === 'missing') {
        rememberWaveAAvailability(scope, 'off')
        setPage(undefined)
        setStatus('off')

        return
      }

      if (result.error === 'denied') {
        clearDeniedBoard()

        return
      }

      setStatus(current => (current === 'ready' ? 'ready' : 'failed'))
    })

    return () => {
      generation.current += 1
    }
  }, [attempt, bridged, clearDeniedBoard, readList, scope, settle])

  const loadMore = useCallback(async (group: string) => {
    const cursor = page?.groups.find(item => item.group === group)?.nextCursor

    if (!cursor || loadingMore.has(group)) {
      return
    }

    const request = generation.current
    setLoadingMore(current => new Set(current).add(group))
    setLoadMoreError(undefined)

    const { result, seq, token } = await readList({ [group]: cursor })

    setLoadingMore(current => {
      const next = new Set(current)
      next.delete(group)

      return next
    })

    if (generation.current !== request) {
      return
    }

    if (!result.ok) {
      if (result.error === 'denied') {
        clearDeniedBoard()
      } else {
        setLoadMoreError(result.error)
      }

      return
    }

    const fresh = settle(result.value, seq, false).groups.find(item => item.group === group)

    if (!fresh) {
      return
    }

    stampWaveACards(fresh.cards, token)

    setPage(current => current && {
      ...current,
      groups: current.groups.map(item => {
        if (item.group !== group) {
          return item
        }

        const seen = new Set(item.cards.map(card => card.cardId))
        const cards = [...item.cards, ...fresh.cards.filter(card => !seen.has(card.cardId))]

        return {
          ...item,
          count: Math.max(cards.length, fresh.count),
          cards,
          nextCursor: fresh.nextCursor
        }
      })
    })
  }, [clearDeniedBoard, loadingMore, page, readList, settle])

  const replaceCard = useCallback((card: WaveACard) => {
    const member = cardInView(card, query, viewerMemberRef)
    const current = pageRef.current
    const present = Boolean(current?.groups.some(group => group.cards.some(item => item.cardId === card.cardId)))

    if (!present) {
      // Not on the loaded page, yet belongs (or may belong) in this view: re-read from Shell so exact
      // sort position, pagination, and group counts stay truthful (including unsnooze after a Refresh).
      if (member !== false && current) {
        removedAt.current.delete(card.cardId)
        setAttempt(value => value + 1)
      }

      return
    }

    if (member === false) {
      const group = current?.groups.find(item => item.cards.some(entry => entry.cardId === card.cardId))?.group
      removedAt.current.set(card.cardId, { at: listSeq.current, group })
    }

    setPage(page => {
      if (!page) {
        return page
      }

      const before = page.groups.find(group => group.cards.some(item => item.cardId === card.cardId))

      if (!before) {
        return page
      }

      if (member === false) {
        return withoutCard(page, card.cardId)
      }

      const target = cardGroup(card, query.groupBy)

      if (before.group === target) {
        return {
          ...page,
          groups: page.groups.map(group => group === before
            ? { ...group, cards: group.cards.map(item => (item.cardId === card.cardId ? card : item)) }
            : group)
        }
      }

      return {
        ...page,
        groups: page.groups.map(group => {
          if (group === before) {
            return { ...group, count: Math.max(0, group.count - 1), cards: group.cards.filter(item => item.cardId !== card.cardId) }
          }

          if (group.group === target) {
            return { ...group, count: group.count + 1, cards: [card, ...group.cards] }
          }

          return group
        })
      }
    })

    // A lens this side cannot decide (it depends on the viewer): the Shell's own read settles membership.
    if (member === undefined) {
      setAttempt(value => value + 1)
    }
  }, [query, viewerMemberRef])

  const removeCard = useCallback((cardId: string) => {
    const group = pageRef.current?.groups.find(item => item.cards.some(entry => entry.cardId === cardId))?.group
    removedAt.current.set(cardId, { at: listSeq.current, group })
    setPage(current => current && withoutCard(current, cardId))
  }, [])

  const refresh = useCallback(() => {
    setAttempt(value => value + 1)
    setRefreshTick(value => value + 1)
  }, [])

  return {
    status: status === 'probing' && known === 'off' ? 'off' : status,
    page,
    loadingMore,
    refreshing,
    loadMoreError,
    refreshTick,
    refresh,
    loadMore,
    replaceCard,
    removeCard
  }
}
