import { z } from 'zod'

import { storeListingLink } from './discovery-links'
import type {
  MatrixStoreInstall,
  MatrixStoreItem,
  MatrixStoreKind,
  MatrixStoreOffer,
  MatrixStoreOwnership
} from './matrix-store'
import { localizedStoreCopy as localized, storeItem } from './matrix-store-contract'

/**
 * The deliberately small, read-only Store view an agent may receive. It is a
 * projection of the canonical Matrix catalog, not an acquisition API.
 *
 * Store is a Discover rail destination in the desktop rather than a URL route.
 * The Matrix Markdown host opens an exact listing through the existing Discover UI.
 */
export interface AtumStoreDiscoveryDestination {
  surface: 'discover'
  shelf: 'agents' | 'skills' | 'pets'
  itemId: string
}

export interface AtumStoreDiscoveryItem {
  itemId: string
  kind: MatrixStoreKind
  title: string
  summary: string
  description: string
  needs: string[]
  offer: MatrixStoreOffer | null
  ownership?: MatrixStoreOwnership
  install?: MatrixStoreInstall
  deliverable?: boolean
  destination: AtumStoreDiscoveryDestination
  listingLink: string
}

export interface AtumStoreDiscoveryRequest {
  /** Matches localized title, summary, and description case-insensitively. */
  query?: string
  /** One kind narrows both browsing and exact inspection. */
  kind?: MatrixStoreKind
  /** An exact catalog ID for inspection. */
  itemId?: string
  /** Bounded page size. Defaults to 10. */
  limit?: number
}

export interface AtumStoreDiscoverySuccess {
  outcome: 'ok'
  items: AtumStoreDiscoveryItem[]
  totalMatches: number
  hasMore: boolean
}

export interface AtumStoreDiscoveryFailure {
  outcome: 'error'
  code: 'invalid_request' | 'invalid_catalog' | 'catalog_unavailable'
  message: string
}

export type AtumStoreDiscoveryResult = AtumStoreDiscoverySuccess | AtumStoreDiscoveryFailure

const MAX_QUERY_LENGTH = 200
const DEFAULT_LIMIT = 10
const MAX_LIMIT = 20

const StoreItemSchema = z.custom<MatrixStoreItem>(value => {
  try { storeItem(value); return true } catch { return false }
})

const StoreCatalogSchema = z.object({
  state: z.enum(['loading', 'ready', 'stale', 'unavailable']),
  items: z.array(StoreItemSchema)
})

const AtumStoreDiscoveryRequestSchema = z
  .object(
    {
      query: z
        .string({ error: `query must be a string of at most ${MAX_QUERY_LENGTH} characters.` })
        .max(MAX_QUERY_LENGTH, `query must be a string of at most ${MAX_QUERY_LENGTH} characters.`)
        .optional(),
      kind: z.enum(['skill', 'agent', 'pet'], { error: 'kind must be skill, agent, or pet.' }).optional(),
      itemId: z
        .string({ error: 'itemId must be a non-empty exact Store item ID.' })
        .refine(v => Boolean(v.trim()), 'itemId must be a non-empty exact Store item ID.')
        .optional(),
      limit: z
        .int({ error: `limit must be an integer from 1 through ${MAX_LIMIT}.` })
        .min(1, `limit must be an integer from 1 through ${MAX_LIMIT}.`)
        .max(MAX_LIMIT, `limit must be an integer from 1 through ${MAX_LIMIT}.`)
        .optional()
    },
    { error: 'Store discovery input must be an object.' }
  )
  .transform((data): AtumStoreDiscoveryRequest & { limit: number } => ({
    ...(data.query === undefined ? {} : { query: data.query }),
    ...(data.kind === undefined ? {} : { kind: data.kind }),
    ...(data.itemId === undefined ? {} : { itemId: data.itemId }),
    limit: data.limit ?? DEFAULT_LIMIT
  }))

function error(code: AtumStoreDiscoveryFailure['code'], message: string): AtumStoreDiscoveryFailure {
  return { outcome: 'error', code, message }
}

export function parseAtumStoreDiscoveryRequest(
  value: unknown
): (AtumStoreDiscoveryRequest & { limit: number }) | AtumStoreDiscoveryFailure {
  if (value === undefined) {
    return { limit: DEFAULT_LIMIT }
  }

  const parsed = AtumStoreDiscoveryRequestSchema.safeParse(value)

  return parsed.success
    ? parsed.data
    : error('invalid_request', parsed.error.issues[0]?.message ?? 'Store discovery input must be an object.')
}

/** Matches the Storefront's search treatment of Vietnamese text. */
function normalized(value: string, locale: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase(locale)
    .replace(/đ/gu, 'd')
    .trim()
    .replace(/\s+/gu, ' ')
}

function shelfFor(kind: MatrixStoreKind): AtumStoreDiscoveryDestination['shelf'] {
  return kind === 'agent' ? 'agents' : kind === 'skill' ? 'skills' : 'pets'
}

function project(item: MatrixStoreItem, locale: string): AtumStoreDiscoveryItem {
  return {
    itemId: item.itemId,
    kind: item.kind,
    title: localized(item.title, locale),
    summary: localized(item.summary, locale),
    description: localized(item.description, locale),
    needs: [...item.needs],
    offer: item.offer === null ? null : { ...item.offer },
    ...(item.ownership === undefined
      ? {}
      : {
          ownership:
            item.ownership.state === 'owned'
              ? { ...item.ownership, assistantIds: [...item.ownership.assistantIds] }
              : { ...item.ownership, assistantIds: [] }
        }),
    ...(item.install === undefined ? {} : { install: { ...item.install } }),
    ...(item.deliverable === undefined ? {} : { deliverable: item.deliverable }),
    destination: { surface: 'discover', shelf: shelfFor(item.kind), itemId: item.itemId },
    listingLink: storeListingLink(item.itemId)
  }
}

/**
 * Projects one bounded page from a public Store snapshot. This function never
 * spends, installs, or changes the catalog; callers must route acquisition
 * through the existing consented Store flow.
 */
export function queryStoreCatalog(
  items: readonly MatrixStoreItem[],
  input: unknown = undefined,
  locale = 'en'
): AtumStoreDiscoveryResult {
  const parsed = parseAtumStoreDiscoveryRequest(input)
  if ('outcome' in parsed) {
    return parsed
  }
  if (!z.array(StoreItemSchema).safeParse(items).success) {
    return error('invalid_catalog', 'Store catalog is malformed.')
  }

  const query = normalized(parsed.query ?? '', locale)
  const matches = items
    .filter(item => {
      if (parsed.itemId !== undefined && item.itemId !== parsed.itemId) {
        return false
      }
      if (parsed.kind !== undefined && item.kind !== parsed.kind) {
        return false
      }
      if (!query) {
        return true
      }

      const searchableText = normalized(
        [item.title, item.summary, item.description].flatMap(copy => Object.values(copy)).join(' '),
        locale
      )

      return searchableText.includes(query)
    })
    .sort((left, right) => left.sortOrder - right.sortOrder || left.itemId.localeCompare(right.itemId))

  return {
    outcome: 'ok',
    items: matches.slice(0, parsed.limit).map(item => project(item, locale)),
    totalMatches: matches.length,
    hasMore: matches.length > parsed.limit
  }
}

/**
 * Same projection when the caller holds the complete Store snapshot. A loading
 * or unavailable snapshot is reported honestly rather than as an empty Store.
 */
export function discoverAtumStore(
  catalog: unknown,
  input: unknown = undefined,
  locale = 'en'
): AtumStoreDiscoveryResult {
  const parsedCatalog = StoreCatalogSchema.safeParse(catalog)
  if (!parsedCatalog.success) {
    return error('invalid_catalog', 'Store catalog is malformed.')
  }
  if (parsedCatalog.data.state !== 'ready' && parsedCatalog.data.state !== 'stale') {
    return error('catalog_unavailable', 'Store catalog is not available right now.')
  }

  return queryStoreCatalog(parsedCatalog.data.items, input, locale)
}
