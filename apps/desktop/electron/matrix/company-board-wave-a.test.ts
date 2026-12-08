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

  it('keeps a 404 with an oversized HTML body as missing, so the old board still takes over', async () => {
    const html = `<!doctype html><html><body>${'Not found. '.repeat(500)}</body></html>`
    expect(html.length).toBeGreaterThan(5_000)

    // With a declared length (the bounded reader refuses it up front) and without one (it refuses mid-stream).
    for (const headers of [{ 'content-type': 'text/html', 'content-length': String(html.length) }, { 'content-type': 'text/html' }]) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { status: 404, headers })))
      const off = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list' }).catch(error => error)
      expect(teamSpaceBoardWaveAFailure(off)).toEqual({ ok: false, error: 'missing' })
    }
  })

  it('reads a conforming page above 2 MiB (five cards with large approval payloads)', async () => {
    const approvals = Array.from({ length: 30 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      kind: 'workspace_tools', summary: 'Run the tools', payloadDigest: 'a'.repeat(64),
      payload: { agentId: cardId, category: 'research', note: 'x'.repeat(15_000) },
      state: 'pending', requiredTier: 'owner_admin', expiresAt: '2026-12-07T02:00:00Z', decidedAt: null, canDecide: true
    }))

    const cards = Array.from({ length: 5 }, (_, index) => card({
      cardId: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`, shortKey: `TSK-${index + 1}`, approvals
    }))

    const body = JSON.stringify({ boardId, revision: 9, keyPrefix: 'TSK', groups: [{ group: 'backlog', count: 5, cards, nextCursor: null }] })
    expect(body.length).toBeGreaterThan(2_300_000)
    expect(body.length).toBeGreaterThan(2 * 1024 * 1024)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })))

    const raw = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list' })
    const result = await handleTeamSpaceBoardWaveA({ companyId, command: { operation: 'list' } }, context(() => raw))

    expect(result).toMatchObject({ ok: true, value: { groups: [{ group: 'backlog', count: 5 }] } })
  })
})

describe('Teamspace Wave A transport: answers above the 32 MiB read cap', () => {
  const MiB = 1024 * 1024

  function streamOf(chunks: number): ReadableStream<Uint8Array> {
    const chunk = new TextEncoder().encode(' '.repeat(MiB))
    let sent = 0

    return new ReadableStream({
      pull(controller) {
        if (sent++ < chunks) {
          controller.enqueue(chunk)
        } else {
          controller.close()
        }
      }
    })
  }

  it('says too_large (not plain unavailable) for a page past the cap, declared or streamed', async () => {
    const json = { 'content-type': 'application/json' }

    // Declared up front: refused before the body is read.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(streamOf(1), { status: 200, headers: { ...json, 'content-length': String(33 * MiB) } })))
    const declared = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list', limit: 25 }).catch(error => error)
    expect(declared).toBeInstanceOf(MatrixCompanyNativeError)
    expect(teamSpaceBoardWaveAFailure(declared)).toEqual({ ok: false, error: 'too_large' })

    // No length: refused once the stream passes 32 MiB.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(streamOf(33), { status: 200, headers: json })))
    const streamed = await requestTeamSpaceBoardWaveA(native, companyId, { operation: 'list', limit: 25 }).catch(error => error)
    expect(teamSpaceBoardWaveAFailure(streamed)).toEqual({ ok: false, error: 'too_large' })

    // Through the IPC handler, the renderer sees the typed code.
    const result = await handleTeamSpaceBoardWaveA(
      { companyId, command: { operation: 'list', limit: 25 } },
      context(() => { throw streamed })
    )

    expect(result).toEqual({ ok: false, error: 'too_large' })
  })

  it('keeps an ordinary 503 and an unreadable 200 as unavailable', () => {
    expect(teamSpaceBoardWaveAFailure(new MatrixCompanyNativeError('unavailable'))).toEqual({ ok: false, error: 'unavailable' })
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
