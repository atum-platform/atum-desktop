import { afterEach, describe, expect, it, vi } from 'vitest'

import { MatrixCompanyNativeError } from '../../shared/matrix-company-ai'
import type { WaveACommand } from '../../shared/matrix-team-space-board-wave-a'

import {
  handleTeamSpaceBoardWaveA,
  requestTeamSpaceBoardWaveA,
  type TeamSpaceBoardWaveAContext,
  teamSpaceBoardWaveAFailure
} from './company-board-wave-a'

const companyId = '00000000-0000-4000-8000-00000000c0de'
const cardId = '00000000-0000-4000-8000-0000000000a1'
const boardId = '00000000-0000-4000-8000-0000000000b1'

function card(over: Record<string, unknown> = {}) {
  return {
    cardId, shortKey: 'TSK-1', revision: 3, title: 'Ship the board', description: null, status: 'to_do',
    stateGroup: 'backlog', priority: 'medium', labels: ['launch'], owners: [], primaryOwner: null, due: null,
    projectId: null, publicationScope: { kind: 'company' }, snoozedUntil: null, executorBot: null,
    acceptanceCriteria: null, executionCategory: null, requiresApproval: false,
    ball: { kind: 'unassigned', reason: 'needs_action', actor: null }, parentCard: null, duplicateOfCard: null,
    children: [], blocks: [], blockedBy: [], approvals: [], documents: [], canEdit: true, updatedAt: '2026-12-07T01:00:00Z',
    ...over
  }
}

function context(answer: (command: WaveACommand) => unknown): TeamSpaceBoardWaveAContext & { call: ReturnType<typeof vi.fn> } {
  const ui = { mainFrame: { url: 'atum-matrix://ui/matrix.html' } }

  return {
    event: { sender: ui, senderFrame: ui.mainFrame } as never,
    ui: ui as never,
    uiUrl: ui.mainFrame.url,
    enabled: true,
    closing: false,
    available: () => true,
    call: vi.fn(async (_company: string, command: WaveACommand) => answer(command))
  }
}

const native = {
  resource: 'https://shell.test/api/matrix/v1', accessToken: 'domain', signal: new AbortController().signal,
  scope: 's', assertCurrent: () => {}, journal: {} as never
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Teamspace Wave A transport', () => {
  it('posts one closed command to the company Wave A route on the domain grant', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ card: card() }), {
      status: 200, headers: { 'content-type': 'application/json' }
    }))

    vi.stubGlobal('fetch', fetchMock)

    await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'card', cardId })

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe(`https://shell.test/api/matrix/v1/companies/${companyId}/board/wave-a`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ operation: 'card', cardId })
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer domain')
  })

  it('tells an expired approval (409 with state expired) apart from a stale revision (409)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: cardId, state: 'expired' }), { status: 409 })))
    const expired = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'approve', cardId, id: cardId }).catch(error => error)
    expect(teamSpaceBoardWaveAFailure(expired)).toEqual({ ok: false, error: 'expired' })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"conflict"}', { status: 409 })))

    const stale = await requestTeamSpaceBoardWaveA(native, companyId, {
      operation: 'patch', cardId, expectedRevision: 2, patch: { priority: 'high' }
    }).catch(error => error)

    expect(teamSpaceBoardWaveAFailure(stale)).toEqual({ ok: false, error: 'conflict' })
  })

  it('maps the flag-off 404 to missing and 503 to unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    const off = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list' }).catch(error => error)
    expect(teamSpaceBoardWaveAFailure(off)).toEqual({ ok: false, error: 'missing' })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    const down = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list' }).catch(error => error)
    expect(teamSpaceBoardWaveAFailure(down)).toEqual({ ok: false, error: 'unavailable' })
  })
})

describe('Teamspace Wave A IPC', () => {
  it('refuses an open-ended or foreign command before it reaches the Shell', async () => {
    const ctx = context(() => ({ card: card() }))

    for (const command of [
      { operation: 'patch', cardId, expectedRevision: 3, patch: { priority: 'normal' } },
      { operation: 'patch', cardId, expectedRevision: 3, patch: {} },
      { operation: 'patch', cardId, expectedRevision: 3, patch: { title: 'rename' } },
      { operation: 'link_doc', cardId, expectedRevision: 3, docPath: '/Private/notes.md', linkKind: 'source' },
      { operation: 'list', lens: 'everything' },
      { operation: 'drop_table' }
    ]) {
      await expect(handleTeamSpaceBoardWaveA({ companyId, command }, ctx)).resolves.toEqual({ ok: false, error: 'invalid' })
    }

    await expect(handleTeamSpaceBoardWaveA({ companyId: 'not-a-company', command: { operation: 'views' } }, ctx))
      .resolves.toEqual({ ok: false, error: 'invalid' })
    expect(ctx.call).not.toHaveBeenCalled()
  })

  it('answers a grouped read in its plain shape with per-group cursors', async () => {
    const ctx = context(() => ({
      boardId, revision: 9, keyPrefix: 'TSK',
      groups: [
        { group: 'backlog', count: 30, cards: [card()], nextCursor: `0000/${cardId}` },
        { group: 'started', count: 0, cards: [], nextCursor: null }
      ]
    }))

    const result = await handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'list', lens: 'triage', limit: 25 } }, ctx)

    expect(result).toMatchObject({
      ok: true,
      value: { keyPrefix: 'TSK', groups: [{ group: 'backlog', count: 30, nextCursor: `0000/${cardId}` }, { group: 'started', count: 0 }] }
    })
    expect(ctx.call).toHaveBeenCalledWith(companyId, { operation: 'list', lens: 'triage', limit: 25 })
  })

  it('treats a malformed answer as unavailable, never a half card', async () => {
    const ctx = context(() => ({ card: { ...card(), status: 'teleported' } }))

    await expect(handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'card', cardId } }, ctx))
      .resolves.toEqual({ ok: false, error: 'unavailable' })
  })

  it('passes native refusals through as their own codes', async () => {
    const ctx = context(() => {
      throw new MatrixCompanyNativeError('denied')
    })

    await expect(handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'views' } }, ctx))
      .resolves.toEqual({ ok: false, error: 'denied' })
  })

  it('is closed while the company workspace is off or signed out', async () => {
    const ctx = context(() => ({ views: [] }))

    await expect(handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'views' } }, { ...ctx, enabled: false }))
      .resolves.toEqual({ ok: false, error: 'unavailable' })
    await expect(handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'views' } }, { ...ctx, available: () => false }))
      .resolves.toEqual({ ok: false, error: 'authentication' })
  })
})
