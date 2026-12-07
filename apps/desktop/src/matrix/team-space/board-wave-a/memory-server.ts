import type {
  WaveAApproval,
  WaveACard,
  WaveACommand,
  WaveAError,
  WaveAExecutionOptions,
  WaveAResult,
  WaveASavedView
} from '../../../../shared/matrix-team-space-board-wave-a'

import type { WaveAClient } from './client'

/*
 * An in-memory Wave A route for tests and the design playground (never imported by product code).
 */

export const COMPANY = '00000000-0000-4000-8000-00000000c0de'
export const BOT = '00000000-0000-4000-8000-0000000000b0'

export function id(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
}

export function waveCard(n: number, over: Partial<WaveACard> = {}): WaveACard {
  return {
    cardId: id(n),
    shortKey: `TSK-${n}`,
    revision: 1,
    title: `Task ${n}`,
    description: null,
    status: 'to_do',
    stateGroup: 'backlog',
    priority: 'none',
    labels: [],
    owners: [],
    primaryOwner: null,
    participants: [],
    due: null,
    projectId: null,
    channelId: null,
    snoozedUntil: null,
    executorBot: null,
    acceptanceCriteria: null,
    executionCategory: null,
    requiresApproval: false,
    ball: { kind: 'unassigned', reason: 'needs_action', actor: null },
    parentCard: null,
    duplicateOfCard: null,
    children: [],
    blocks: [],
    blockedBy: [],
    approvals: [],
    documents: [],
    canEdit: true,
    updatedAt: '2026-12-07T00:00:00Z',
    ...over
  }
}

export function approval(n: number, over: Partial<WaveAApproval> = {}): WaveAApproval {
  return {
    id: id(900 + n),
    kind: 'external_send',
    summary: 'Email the launch list',
    payloadDigest: 'ab'.repeat(32),
    payload: { agentId: BOT, category: 'outreach', recipients: 12 },
    state: 'pending',
    requiredTier: 'owner_admin',
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    decidedAt: null,
    canDecide: true,
    ...over
  }
}

const STATE_GROUPS = ['triage', 'backlog', 'started', 'blocked', 'completed', 'cancelled']
const PRIORITY_GROUPS = ['none', 'low', 'medium', 'high', 'urgent']

const STATUS_GROUP: Record<WaveACard['status'], WaveACard['stateGroup']> = {
  suggested: 'triage', to_do: 'backlog', in_progress: 'started', blocked: 'blocked', done: 'completed', cancelled: 'cancelled'
}

type Answer = WaveAResult<unknown>

/**
 * An in-memory Shell for the Wave A route: grouped reads with per-group cursors, revisioned writes (409 on a stale
 * revision), relations, documents, saved views and approvals. `fail(op, error)` makes the next call of that
 * operation fail once; `off()` makes every call answer the flag-off 404.
 */
export function waveAMemoryServer(seed: {
  cards: WaveACard[]
  views?: WaveASavedView[]
  options?: WaveAExecutionOptions
  keyPrefix?: string
}) {
  const cards = new Map(seed.cards.map(card => [card.cardId, structuredClone(card)]))
  const views = new Map((seed.views ?? []).map(view => [view.id, structuredClone(view)]))
  const backlinks = new Map<string, Array<{ id: string; kind: WaveACard['documents'][number]['kind'] }>>()
  const failures: Array<{ operation: string; error: WaveAError }> = []
  let disabled = false
  let viewSerial = 500

  for (const card of cards.values()) {
    for (const doc of card.documents) {
      backlinks.set(doc.path, [...(backlinks.get(doc.path) ?? []), { id: card.cardId, kind: doc.kind }])
    }
  }

  const ok = (value: unknown): Answer => ({ ok: true, value })
  const err = (error: WaveAError): Answer => ({ ok: false, error })

  const bump = (card: WaveACard) => {
    card.revision += 1
    card.stateGroup = STATUS_GROUP[card.status]

    return structuredClone(card)
  }

  const handle = (command: WaveACommand): Answer => {
    if (disabled) {
      return err('missing')
    }

    const failure = failures.findIndex(item => item.operation === command.operation)

    if (failure >= 0) {
      return err(failures.splice(failure, 1)[0]!.error)
    }

    switch (command.operation) {
      case 'list': {
        const groupBy = command.groupBy ?? 'state_group'
        const limit = command.limit ?? 25
        const lens = command.lens ?? 'board'

        const visible = [...cards.values()].filter(card => {
          if (command.filters?.priority && card.priority !== command.filters.priority) {return false}

          if (command.filters?.label && !card.labels.includes(command.filters.label)) {return false}

          switch (lens) {
            case 'triage': return card.status === 'suggested' && (!card.snoozedUntil || Date.parse(card.snoozedUntil) <= Date.now())

            case 'running': return card.ball?.reason === 'bot_running'

            case 'needs_me': return card.ball?.reason === 'needs_action' || card.approvals.some(item => item.state === 'pending')

            case 'waiting': return card.ball?.reason === 'approval_needed'

            default: return true
          }
        })

        return ok({
          boardId: id(1000),
          revision: 1,
          keyPrefix: seed.keyPrefix ?? 'TSK',
          groups: (groupBy === 'priority' ? PRIORITY_GROUPS : STATE_GROUPS).map(group => {
            const members = visible.filter(card => (groupBy === 'priority' ? card.priority : card.stateGroup) === group)
            const cursor = command.cursors?.[group]
            const start = cursor ? Number(cursor.split('/')[0]) : 0
            const page = members.slice(start, start + limit)
            const next = start + limit < members.length ? `${start + limit}/${page.at(-1)!.cardId}` : null

            return { group, count: members.length, cards: structuredClone(page), nextCursor: next }
          })
        })
      }

      case 'card': {
        const card = cards.get(command.cardId)

        return card ? ok(structuredClone(card)) : err('missing')
      }

      case 'key': {
        const card = [...cards.values()].find(item => item.shortKey === command.shortKey)

        return card ? ok(structuredClone(card)) : err('missing')
      }

      case 'patch': {
        const card = cards.get(command.cardId)

        if (!card) {return err('missing')}

        if (card.revision !== command.expectedRevision) {return err('conflict')}

        Object.assign(card, Object.fromEntries(Object.entries(command.patch).filter(([key]) => key !== 'sortRank')))

        return ok(bump(card))
      }

      case 'block':
      case 'unblock': {
        const card = cards.get(command.cardId)
        const target = cards.get(command.targetCard)

        if (!card || !target) {return err('missing')}

        if (card.revision !== command.expectedRevision) {return err('conflict')}

        if (command.operation === 'block') {
          card.blocks = [...new Set([...card.blocks, target.cardId])]
          target.blockedBy = [...new Set([...target.blockedBy, card.cardId])]
        } else {
          card.blocks = card.blocks.filter(item => item !== target.cardId)
          target.blockedBy = target.blockedBy.filter(item => item !== card.cardId)
        }

        return ok(bump(card))
      }

      case 'link_doc':
      case 'unlink_doc': {
        const card = cards.get(command.cardId)

        if (!card) {return err('missing')}

        if (card.revision !== command.expectedRevision) {return err('conflict')}

        const others = (backlinks.get(command.docPath) ?? []).filter(item => !(item.id === card.cardId && item.kind === command.linkKind))

        if (command.operation === 'link_doc') {
          card.documents = [...card.documents, { path: command.docPath, kind: command.linkKind }]
          backlinks.set(command.docPath, [...others, { id: card.cardId, kind: command.linkKind }])
        } else {
          card.documents = card.documents.filter(doc => !(doc.path === command.docPath && doc.kind === command.linkKind))
          backlinks.set(command.docPath, others)
        }

        return ok(bump(card))
      }

      case 'backlinks':
        return ok((backlinks.get(command.docPath) ?? []).map(item => {
          const card = cards.get(item.id)!

          return { id: card.cardId, shortKey: card.shortKey, title: card.title, kind: item.kind }
        }))

      case 'views':
        return ok([...views.values()].map(view => structuredClone(view)))
      case 'create_view': {
        const view: WaveASavedView = {
          id: id(viewSerial++), scope: command.scope, channel: command.channelId ?? null, name: command.name,
          definition: command.definition, revision: 1
        }

        views.set(view.id, view)

        return ok(structuredClone(view))
      }

      case 'update_view': {
        const view = views.get(command.id)

        if (!view) {return err('missing')}

        if (view.revision !== command.expectedRevision) {return err('conflict')}

        Object.assign(view, { name: command.name, definition: command.definition, revision: view.revision + 1 })

        return ok(structuredClone(view))
      }

      case 'delete_view': {
        const view = views.get(command.id)

        if (!view) {return err('missing')}

        if (view.revision !== command.expectedRevision) {return err('conflict')}

        views.delete(view.id)

        return ok(view.id)
      }

      case 'execution_options':
        return ok(seed.options ?? { agentIds: [], categories: [] })

      case 'assign':
        return ok({ dispatchId: command.dispatchId, state: 'queued' })
      case 'request': {
        const card = cards.get(command.cardId)!

        const made = approval(card.approvals.length + 1, {
          kind: command.kind, summary: command.summary, payload: command.payload, state: 'pending'
        })

        card.approvals = [made, ...card.approvals]

        return ok({ id: made.id, state: 'pending', payloadDigest: made.payloadDigest, expiresAt: made.expiresAt })
      }

      case 'approve':
      case 'reject': {
        const card = cards.get(command.cardId)!
        const item = card.approvals.find(entry => entry.id === command.id)

        if (!item) {return err('missing')}

        if (Date.parse(item.expiresAt) <= Date.now()) {return err('expired')}

        item.state = command.operation === 'approve' ? 'approved' : 'rejected'
        item.decidedAt = new Date().toISOString()

        return ok({ id: item.id, state: item.state, payloadDigest: item.payloadDigest, expiresAt: item.expiresAt })
      }

      default:
        return err('invalid')
    }
  }

  const calls: WaveACommand[] = []

  const call = async (command: WaveACommand) => {
    calls.push(command)

    return handle(command)
  }

  return {
    client: { call } as unknown as WaveAClient,
    call,
    calls,
    cards,
    views,
    fail(operation: WaveACommand['operation'], error: WaveAError) {
      failures.push({ operation, error })
    },
    off() {
      disabled = true
    },
    /** Another person's write: bumps the card's revision behind the open inspector. */
    touch(cardId: string, change: Partial<WaveACard> = {}) {
      const card = cards.get(cardId)!
      Object.assign(card, change)
      bump(card)
    },
    commands(operation: WaveACommand['operation']) {
      return calls.filter(command => command.operation === operation)
    }
  }
}
