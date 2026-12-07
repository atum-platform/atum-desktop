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

import { $waveAAvailability, rememberWaveAAvailability, type WaveAClient } from './client'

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
  selectedCardId: string | null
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
    selectedCardId: null,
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

export type WaveABoardStatus = 'probing' | 'off' | 'ready' | 'failed'

export interface WaveABoardState {
  status: WaveABoardStatus
  page: WaveAListPage | undefined
  loadingMore: ReadonlySet<string>
  refreshing: boolean
  loadMoreError: WaveAError | undefined
  refresh(): void
  loadMore(group: string): Promise<void>
  replaceCard(card: WaveACard): void
}

/**
 * One grouped read per lens/grouping/sort/filter, then per-group pages on demand. A `missing` answer to the
 * grouped read means the Wave A route is off for this company (or never was): the caller shows the existing
 * board. Any other failure keeps whatever was already on screen and offers a retry.
 */
export function useWaveABoard(
  client: WaveAClient,
  companyId: string,
  prefs: Pick<WaveABoardPrefs, 'lens' | 'groupBy' | 'sort' | 'filters'>
): WaveABoardState {
  const known = useStore($waveAAvailability)[companyId]
  const [page, setPage] = useState<WaveAListPage>()
  const [status, setStatus] = useState<WaveABoardStatus>(known === 'off' ? 'off' : 'probing')
  const [loadingMore, setLoadingMore] = useState<ReadonlySet<string>>(new Set())
  const [loadMoreError, setLoadMoreError] = useState<WaveAError>()
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const generation = useRef(0)
  const filterKey = JSON.stringify(prefs.filters)

  const query = useMemo(
    () => ({ lens: prefs.lens, groupBy: prefs.groupBy, sort: prefs.sort, filters: JSON.parse(filterKey) as WaveAFilters }),
    [filterKey, prefs.groupBy, prefs.lens, prefs.sort]
  )

  useEffect(() => {
    const request = ++generation.current
    setRefreshing(true)
    setLoadMoreError(undefined)

    void client.call({ operation: 'list', ...query, limit: WAVE_A_LIMITS.defaultPageCards }).then(result => {
      if (generation.current !== request) {
        return
      }

      setRefreshing(false)

      if (result.ok) {
        rememberWaveAAvailability(companyId, 'on')
        setPage(result.value)
        setStatus('ready')

        return
      }

      if (result.error === 'missing') {
        rememberWaveAAvailability(companyId, 'off')
        setPage(undefined)
        setStatus('off')

        return
      }

      setStatus(current => (current === 'ready' ? 'ready' : 'failed'))
    })

    return () => {
      generation.current += 1
    }
  }, [attempt, client, companyId, query])

  const loadMore = useCallback(async (group: string) => {
    const cursor = page?.groups.find(item => item.group === group)?.nextCursor

    if (!cursor || loadingMore.has(group)) {
      return
    }

    const request = generation.current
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
    setPage(current => {
      if (!current) {
        return current
      }

      const target = cardGroup(card, prefs.groupBy)
      const before = current.groups.find(group => group.cards.some(item => item.cardId === card.cardId))

      if (!before) {
        return current
      }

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
  }, [prefs.groupBy])

  return {
    status: status === 'probing' && known === 'off' ? 'off' : status,
    page,
    loadingMore,
    refreshing,
    loadMoreError,
    refresh: () => setAttempt(value => value + 1),
    loadMore,
    replaceCard
  }
}
