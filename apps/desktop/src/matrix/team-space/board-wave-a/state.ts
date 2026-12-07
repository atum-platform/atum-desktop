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
  const generation = useRef(0)
  const pageRef = useRef(page)
  pageRef.current = page
  const filterKey = JSON.stringify(prefs.filters)

  const query = useMemo(
    () => ({ lens: prefs.lens, groupBy: prefs.groupBy, sort: prefs.sort, filters: JSON.parse(filterKey) as WaveAFilters }),
    [filterKey, prefs.groupBy, prefs.lens, prefs.sort]
  )

  useEffect(() => {
    if (!bridged) {
      return
    }

    const request = ++generation.current
    const token = nextWaveAFetchToken()
    setRefreshing(true)
    setLoadMoreError(undefined)

    void client.call({ operation: 'list', ...query, limit: WAVE_A_LIMITS.defaultPageCards }).then(result => {
      if (generation.current !== request) {
        return
      }

      setRefreshing(false)

      if (result.ok) {
        stampWaveACards(result.value.groups.flatMap(group => group.cards), token)
        rememberWaveAAvailability(scope, 'on')
        setPage(result.value)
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
        setPage(undefined)
        setStatus('denied')

        return
      }

      setStatus(current => (current === 'ready' ? 'ready' : 'failed'))
    })

    return () => {
      generation.current += 1
    }
  }, [attempt, bridged, client, query, scope])

  const loadMore = useCallback(async (group: string) => {
    const cursor = page?.groups.find(item => item.group === group)?.nextCursor

    if (!cursor || loadingMore.has(group)) {
      return
    }

    const request = generation.current
    const token = nextWaveAFetchToken()
    setLoadingMore(current => new Set(current).add(group))
    setLoadMoreError(undefined)

    const result = await client.call({
      operation: 'list',
      ...query,
      limit: WAVE_A_LIMITS.defaultPageCards,
      cursors: { [group]: cursor }
    })

    setLoadingMore(current => {
      const next = new Set(current)
      next.delete(group)

      return next
    })

    if (generation.current !== request) {
      return
    }

    if (!result.ok) {
      setLoadMoreError(result.error)

      return
    }

    const fresh = result.value.groups.find(item => item.group === group)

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

        return {
          ...item,
          count: fresh.count,
          cards: [...item.cards, ...fresh.cards.filter(card => !seen.has(card.cardId))],
          nextCursor: fresh.nextCursor
        }
      })
    })
  }, [client, loadingMore, page, query])

  const replaceCard = useCallback((card: WaveACard) => {
    const member = cardInView(card, query, viewerMemberRef)
    const present = Boolean(pageRef.current?.groups.some(group => group.cards.some(item => item.cardId === card.cardId)))

    setPage(current => {
      if (!current) {
        return current
      }

      const before = current.groups.find(group => group.cards.some(item => item.cardId === card.cardId))

      if (!before) {
        return current
      }

      if (member === false) {
        return withoutCard(current, card.cardId)
      }

      const target = cardGroup(card, query.groupBy)

      if (before.group === target) {
        return {
          ...current,
          groups: current.groups.map(group => group === before
            ? { ...group, cards: group.cards.map(item => (item.cardId === card.cardId ? card : item)) }
            : group)
        }
      }

      return {
        ...current,
        groups: current.groups.map(group => {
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
    if (member === undefined && present) {
      setAttempt(value => value + 1)
    }
  }, [query, viewerMemberRef])

  const removeCard = useCallback((cardId: string) => {
    setPage(current => current && withoutCard(current, cardId))
  }, [])

  return {
    status: status === 'probing' && known === 'off' ? 'off' : status,
    page,
    loadingMore,
    refreshing,
    loadMoreError,
    refresh: () => setAttempt(value => value + 1),
    loadMore,
    replaceCard,
    removeCard
  }
}
