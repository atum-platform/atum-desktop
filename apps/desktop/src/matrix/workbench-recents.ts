import { z } from 'zod'

import type { ConsumerBrowserTab } from '@/app/atum/consumer-browser'

import type { MatrixDocumentPreview, MatrixSnapshot } from '../../shared/matrix'

export const MATRIX_WORKBENCH_RECENT_LIMIT = 20

const STORAGE_KEY = 'atum:matrix-workbench-recents:v1'

export interface MatrixWorkbenchRecentScope {
  accountId: string
  roomId: string
}

export type MatrixWorkbenchRecent =
  | {
      kind: 'browser'
      openedAt: number
      title: string
      url: string
    }
  | {
      kind: 'document'
      openedAt: number
      revision?: string
      title: string
    }

interface PersistedScope extends MatrixWorkbenchRecentScope {
  entries: MatrixWorkbenchRecent[]
}

interface PersistedRecents {
  activeAccountId?: string
  scopes: PersistedScope[]
  version: 1
}

function emptyState(): PersistedRecents {
  return { scopes: [], version: 1 }
}

function cleanText(value: unknown, maximum: number): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const text = value.replace(/\s+/gu, ' ').trim()

  return text ? text.slice(0, maximum) : null
}

/** A recent website keeps its useful path, but never credentials, a query, or a fragment. */
export function redactWorkbenchRecentUrl(value: string): string | null {
  try {
    const url = new URL(value)

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return null
    }

    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''

    return url.href
  } catch {
    return null
  }
}

const OpenedAtSchema = z.int().min(0)
const CleanTitleSchema = z.string().transform((value, ctx) => {
  const cleaned = cleanText(value, 160)

  if (!cleaned) {
    ctx.addIssue({ code: 'custom', message: 'empty_title' })

    return z.NEVER
  }

  return cleaned
})

const RecentSchema = z.union([
  z.object({
    kind: z.literal('browser'),
    openedAt: OpenedAtSchema,
    title: CleanTitleSchema,
    url: z.string().transform((value, ctx) => {
      const redacted = redactWorkbenchRecentUrl(value)

      if (!redacted) {
        ctx.addIssue({ code: 'custom', message: 'invalid_url' })

        return z.NEVER
      }

      return redacted
    })
  }),
  z.object({
    kind: z.literal('document'),
    openedAt: OpenedAtSchema,
    title: CleanTitleSchema,
    revision: z.string().transform((value, ctx) => {
      const cleaned = cleanText(value, 256)

      if (!cleaned) {
        ctx.addIssue({ code: 'custom', message: 'empty_revision' })

        return z.NEVER
      }

      return cleaned
    }).optional()
  }).transform((row): MatrixWorkbenchRecent => ({
    kind: 'document',
    openedAt: row.openedAt,
    title: row.title,
    ...(row.revision ? { revision: row.revision } : {})
  }))
])

const PersistedScopeRawSchema = z.object({
  accountId: z.string(),
  roomId: z.string(),
  entries: z.array(z.unknown())
})

const PersistedStateRawSchema = z.object({
  version: z.literal(1),
  activeAccountId: z.unknown().optional(),
  scopes: z.array(z.unknown())
})

function parseRecent(value: unknown): MatrixWorkbenchRecent | null {
  const parsed = RecentSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

function parseState(value: string | null): PersistedRecents {
  if (!value) {
    return emptyState()
  }

  try {
    const parsed = PersistedStateRawSchema.safeParse(JSON.parse(value))

    if (!parsed.success) {
      return emptyState()
    }

    const scopes: PersistedScope[] = []

    for (const candidate of parsed.data.scopes.slice(0, 100)) {
      const scopeRow = PersistedScopeRawSchema.safeParse(candidate)

      if (!scopeRow.success) {
        continue
      }

      const accountId = cleanText(scopeRow.data.accountId, 512)
      const roomId = cleanText(scopeRow.data.roomId, 512)

      if (!accountId || !roomId) {
        continue
      }

      scopes.push({
        accountId,
        roomId,
        entries: scopeRow.data.entries
          .map(parseRecent)
          .filter((entry): entry is MatrixWorkbenchRecent => Boolean(entry))
          .slice(0, MATRIX_WORKBENCH_RECENT_LIMIT)
      })
    }

    const activeAccountId = cleanText(parsed.data.activeAccountId, 512) ?? undefined

    return { activeAccountId, scopes, version: 1 }
  } catch {
    return emptyState()
  }
}

function readState(storage: Pick<Storage, 'getItem'>): PersistedRecents {
  try {
    return parseState(storage.getItem(STORAGE_KEY))
  } catch {
    return emptyState()
  }
}

function writeState(storage: Pick<Storage, 'setItem'>, state: PersistedRecents): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Recents are a convenience. A full or unavailable store must not block a tab.
  }
}

export function matrixWorkbenchRecentStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function matrixWorkbenchRecentScope(
  snapshot: Pick<MatrixSnapshot, 'identity' | 'roomId'>
): MatrixWorkbenchRecentScope | null {
  return snapshot.identity?.userId && snapshot.roomId
    ? { accountId: snapshot.identity.userId, roomId: snapshot.roomId }
    : null
}

export function readMatrixWorkbenchRecents(
  storage: Pick<Storage, 'getItem'> | null,
  scope: MatrixWorkbenchRecentScope | null
): MatrixWorkbenchRecent[] {
  if (!storage || !scope) {
    return []
  }

  return (
    readState(storage).scopes.find(
      candidate => candidate.accountId === scope.accountId && candidate.roomId === scope.roomId
    )?.entries ?? []
  )
}

function recentIdentity(entry: MatrixWorkbenchRecent): string {
  return entry.kind === 'browser'
    ? `browser:${entry.url}`
    : `document:${entry.revision ?? ''}:${entry.title}`
}

export function recordMatrixWorkbenchRecent(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  scope: MatrixWorkbenchRecentScope | null,
  candidate: MatrixWorkbenchRecent | null
): MatrixWorkbenchRecent[] {
  if (!storage || !scope || !candidate) {
    return readMatrixWorkbenchRecents(storage, scope)
  }

  const entry = parseRecent(candidate)

  if (!entry) {
    return readMatrixWorkbenchRecents(storage, scope)
  }

  const state = readState(storage)

  const index = state.scopes.findIndex(
    saved => saved.accountId === scope.accountId && saved.roomId === scope.roomId
  )

  const previous = index >= 0 ? state.scopes[index]!.entries : []
  const identity = recentIdentity(entry)

  const entries = [entry, ...previous.filter(saved => recentIdentity(saved) !== identity)].slice(
    0,
    MATRIX_WORKBENCH_RECENT_LIMIT
  )

  const savedScope = { ...scope, entries }

  const scopes = index >= 0
    ? state.scopes.map((saved, savedIndex) => (savedIndex === index ? savedScope : saved))
    : [...state.scopes, savedScope]

  writeState(storage, { ...state, scopes })

  return entries
}

/**
 * The first workbench opened after a real account hand-off deletes the outgoing
 * account's local recents before loading the new account. Room changes retain their
 * own fenced lists.
 */
export function activateMatrixWorkbenchRecentAccount(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  accountId: string
): void {
  if (!storage || !accountId) {
    return
  }

  const state = readState(storage)

  const scopes = state.activeAccountId && state.activeAccountId !== accountId
    ? state.scopes.filter(scope => scope.accountId !== state.activeAccountId)
    : state.scopes

  writeState(storage, { ...state, activeAccountId: accountId, scopes })
}

export function clearMatrixWorkbenchRecents(storage: Pick<Storage, 'removeItem'> | null): void {
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Signing out must continue even when optional renderer storage is unavailable.
  }
}

export function matrixWorkbenchRecentFromBrowser(
  tab: ConsumerBrowserTab,
  openedAt = Date.now()
): MatrixWorkbenchRecent | null {
  if (tab.status !== 'ready') {
    return null
  }

  const url = redactWorkbenchRecentUrl(tab.url)

  if (!url) {
    return null
  }

  let fallback = url

  try {
    fallback = new URL(url).hostname.replace(/^www\./u, '')
  } catch {
    // The redactor already parsed this URL; retain its safe serialized value.
  }

  let title = cleanText(tab.title, 160) ?? fallback

  try {
    const original = new URL(tab.url)

    const sensitiveParts = [original.username, original.password, original.search.slice(1), original.hash.slice(1)]
      .filter(Boolean)
      .flatMap(part => {
        try {
          return [part, decodeURIComponent(part)]
        } catch {
          return [part]
        }
      })

    if (sensitiveParts.some(part => title.includes(part))) {
      title = fallback
    }
  } catch {
    title = fallback
  }

  return parseRecent({ kind: 'browser', openedAt, title, url })
}

export function matrixWorkbenchRecentFromDocument(
  preview: MatrixDocumentPreview,
  revision?: string,
  openedAt = Date.now()
): MatrixWorkbenchRecent | null {
  return parseRecent({ kind: 'document', openedAt, revision, title: preview.name })
}
