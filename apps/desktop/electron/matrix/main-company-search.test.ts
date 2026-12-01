import { describe, expect, it, vi } from 'vitest'

import type { MatrixCompanyChannelDirectory } from '../../shared/matrix-company'
import type { CompanyConversationDirectory15Response } from '../../shared/matrix-company-team-space'

import {
  handleMatrixCompanySearch,
  handleMatrixCompanySearchOpen,
  type MatrixCompanySearchContext
} from './main-company-search'

const companyId = '00000000-0000-4000-8000-4423c334534f'
const channelId = '00000000-0000-4000-8000-a6350151b493'
const roomId = '!company-search:test'
const conversationId = '00000000-0000-4000-8000-8c031eadb7f3'

function directory(channels = 1): MatrixCompanyChannelDirectory {
  return {
    schemaVersion: 1,
    channels: channels ? [{
      schemaVersion: 1,
      channel: { id: channelId, companyId, displayName: 'general', visibility: 'company', state: 'active',
        projectId: null, authorityGeneration: 3, channelGeneration: 2 },
      memberPrincipals: ['00000000-0000-4000-8000-01670d853f95'],
      room: { state: 'ready', roomId }
    }] : []
  }
}

function searchValue(query = 'launch') {
  return {
    schemaVersion: 1,
    companyId,
    query,
    coverage: { eligibleRooms: 1, searchedRooms: 1, truncated: false },
    results: [{ channelId, roomId, channelName: 'general', eventId: '$message', sender: '@avery:test',
      snippet: 'Exact launch needle', at: 100 }]
  }
}

function fixture(): MatrixCompanySearchContext {
  const ui = { mainFrame: { url: 'atum-matrix://ui/matrix.html' } }

  return {
    event: { sender: ui, senderFrame: ui.mainFrame }, ui, uiUrl: ui.mainFrame.url,
    enabled: true, closing: false, available: vi.fn(() => true),
    channels: vi.fn(async () => directory()),
    sdk: vi.fn(async command => command.kind === 'companyMessageSearch' ? searchValue(command.query) : null)
  }
}

describe('company message search IPC', () => {
  it('derives room filters from current platform authority and rechecks after Matrix search', async () => {
    const context = fixture()
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, context))
      .resolves.toEqual({ ok: true, value: searchValue() })
    expect(context.channels).toHaveBeenCalledTimes(2)
    expect(context.sdk).toHaveBeenCalledWith({
      kind: 'companyMessageSearch', companyId, query: 'launch', limit: 25,
      rooms: [{ channelId, roomId, channelName: 'general', state: 'active',
        authorityGeneration: 3, channelGeneration: 2 }]
    })
  })

  it('drops the whole result if authority changes during search', async () => {
    const context = fixture()
    vi.mocked(context.channels).mockResolvedValueOnce(directory()).mockResolvedValueOnce(directory(0))
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, context))
      .resolves.toEqual({ ok: false, error: 'cancelled' })
  })

  it('resolves a public from:@handle in main and gives only its Matrix user to the trusted SDK', async () => {
    const context = fixture()
    context.resolveHandle = vi.fn(async () => '@avery:test')

    await expect(handleMatrixCompanySearch({ companyId, query: 'launch from:@avery', limit: 25,
      tab: 'messages', fileType: 'all' }, context)).resolves.toMatchObject({ ok: true })
    expect(context.resolveHandle).toHaveBeenCalledExactlyOnceWith('avery')
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'companyMessageSearch', query: 'launch from:@avery', senderUserIds: ['@avery:test']
    }))
  })

  it('reauthorizes the channel before opening the exact SDK event', async () => {
    const context = fixture()
    await expect(handleMatrixCompanySearchOpen({ companyId, channelId, roomId, eventId: '$message' }, context))
      .resolves.toEqual({ ok: true })
    expect(context.channels).toHaveBeenCalledTimes(2)
    expect(context.sdk).toHaveBeenNthCalledWith(1, {
      kind: 'companyMessageOpen', companyId, channelId, roomId, eventId: '$message'
    })
    expect(context.sdk).toHaveBeenNthCalledWith(2, {
      kind: 'companyMessageSelect', companyId, channelId, roomId
    })
    const channelOrder = vi.mocked(context.channels).mock.invocationCallOrder
    const sdkOrder = vi.mocked(context.sdk).mock.invocationCallOrder
    expect(channelOrder[0]).toBeLessThan(sdkOrder[0]!)
    expect(sdkOrder[0]).toBeLessThan(channelOrder[1]!)
    expect(channelOrder[1]).toBeLessThan(sdkOrder[1]!)
  })

  it('authorizes company DMs from the existing conversation directory', async () => {
    const context = fixture()
    vi.mocked(context.channels).mockResolvedValue(directory(0))
    context.conversations = vi.fn(async (): Promise<CompanyConversationDirectory15Response> => ({ schemaVersion: 6, conversations: [{
      id: conversationId, companyId, kind: 'dm', state: 'active', participantSetDigest: 'a'.repeat(64),
      authorityGeneration: 4, conversationGeneration: 2, hidden: false,
      participants: [
        { memberRef: '00000000-0000-4000-8000-6b8e755910f9', admissionEpoch: 1, handle: 'avery', displayName: 'Avery' },
        { memberRef: '00000000-0000-4000-8000-16b7785de2e4', admissionEpoch: 1, handle: 'me', displayName: 'Me' }
      ],
      room: { state: 'ready', roomId }
    }] }))
    context.sdk = vi.fn(async command => command.kind === 'companyMessageSearch' ? {
      ...searchValue(command.query),
      results: [{ ...searchValue(command.query).results[0], channelId: conversationId, channelName: 'Avery, Me' }]
    } : null)

    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, context))
      .resolves.toMatchObject({ ok: true })
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({ rooms: [expect.objectContaining({
      targetType: 'conversation', channelId: conversationId, roomId, channelName: 'Avery, Me'
    })] }))

    await expect(handleMatrixCompanySearchOpen({ companyId, channelId: conversationId, roomId,
      eventId: '$message' }, context)).resolves.toEqual({ ok: true })
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({ kind: 'companyMessageOpen',
      targetType: 'conversation' }))
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({ kind: 'companyMessageSelect',
      targetType: 'conversation' }))
  })

  it('does not select when platform authority disappears during exact-event validation', async () => {
    const context = fixture()
    vi.mocked(context.channels).mockResolvedValueOnce(directory()).mockResolvedValueOnce(directory(0))

    await expect(handleMatrixCompanySearchOpen({ companyId, channelId, roomId, eventId: '$message' }, context))
      .resolves.toEqual({ ok: false, error: 'denied' })
    expect(context.sdk).toHaveBeenCalledExactlyOnceWith({
      kind: 'companyMessageOpen', companyId, channelId, roomId, eventId: '$message'
    })
  })

  it('rejects renderer authority and wrong callers before either backend', async () => {
    const context = fixture()
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25, rooms: [roomId] }, context))
      .resolves.toEqual({ ok: false, error: 'invalid' })
    expect(context.channels).not.toHaveBeenCalled()
    context.event.senderFrame = {}
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, context))
      .rejects.toThrow('matrix_ipc_denied')
    expect(context.sdk).not.toHaveBeenCalled()
  })
})

describe('Team Space Wave 2 search on the Shell (wire 1.13)', () => {
  const other = '!not-admitted:test'

  const served = (over: Partial<Record<'messageSearch' | 'fileSearch', boolean>> = {}) => ({
    messageSearch: true, fileSearch: true, scheduledPosts: false, channelModeration: false, ...over
  })

  function shell(answer: (route: { method: string; path: string; body?: unknown; matrix?: boolean }) => unknown, caps = served()) {
    const context = fixture()
    const call = vi.fn(async (_companyId: string, route: { method: string; path: string; body?: unknown; matrix?: boolean }) => answer(route))
    context.wave2 = { capabilities: vi.fn(async () => caps), invalidate: vi.fn(), call, ownUserId: () => '@me:test' }
    context.sdk = vi.fn(async command => command.kind === 'companySearchHits'
      ? command.hits.map(hit => ({ channelId, roomId: hit.roomId, channelName: 'general',
        eventId: 'eventId' in hit ? hit.eventId : '$file-event', sender: '@avery:test', snippet: 'Exact launch needle', at: 100 }))
      : searchValue(command.kind === 'companyMessageSearch' ? command.query : ''))

    return { context, call }
  }

  it('searches the full history there, keeps only directory rooms, and lets the SDK re-read each hit', async () => {
    const { call, context } = shell(() => ({ schemaVersion: 1, partial: false, nextCursor: 'abc_DEF-1', items: [
      { targetId: channelId, kind: 'channel', displayName: 'general', roomId, eventId: '$message', sender: '@avery:test', sentAtMs: 100, body: 'launch v2' },
      { targetId: channelId, kind: 'channel', displayName: 'secret', roomId: other, eventId: '$hidden', sender: '@avery:test', sentAtMs: 100, body: 'launch' }
    ] }))

    const result = await handleMatrixCompanySearch({ companyId, query: 'launch from:me', limit: 25 }, context)

    expect(call).toHaveBeenCalledWith(companyId, expect.objectContaining({
      method: 'POST', path: `/companies/${companyId}/search`, matrix: true,
      body: expect.objectContaining({ query: 'launch from:@me:test', limit: 25 })
    }))
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'companySearchHits', tab: 'messages', hits: [{ roomId, eventId: '$message', body: 'launch v2' }]
    }))
    expect(result).toMatchObject({ ok: true, value: { nextBatch: 'atum~abc_DEF-1', coverage: { source: 'server' },
      results: [{ roomId, eventId: '$message' }] } })
    expect(context.sdk).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'companyMessageSearch' }))
  })

  it('continues a Shell page on the Shell, and restarts when the capability went away meanwhile', async () => {
    const { call, context } = shell(() => ({ schemaVersion: 1, partial: false, nextCursor: null, items: [] }))

    await handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25, nextBatch: 'atum~abc' }, context)
    expect(call).toHaveBeenCalledWith(companyId, expect.objectContaining({ body: expect.objectContaining({ cursor: 'abc' }) }))

    const gone = shell(() => null, served({ messageSearch: false }))
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25, nextBatch: 'atum~abc' }, gone.context))
      .resolves.toEqual({ ok: false, error: 'cancelled' })
  })

  it('keeps Matrix /search when the Shell does not advertise it, or answers 503 on the first page', async () => {
    const off = shell(() => null, served({ messageSearch: false }))
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, off.context))
      .resolves.toEqual({ ok: true, value: searchValue() })
    expect(off.call).not.toHaveBeenCalled()

    const { MatrixCompanyNativeError } = await import('../../shared/matrix-company-ai')
    const disabled = shell(() => { throw new MatrixCompanyNativeError('unavailable') })
    await expect(handleMatrixCompanySearch({ companyId, query: 'launch', limit: 25 }, disabled.context))
      .resolves.toEqual({ ok: true, value: searchValue() })
    expect(disabled.context.wave2!.invalidate).toHaveBeenCalled()
  })

  it('maps file hits onto directory rooms: v1 by its message, v2 by its channel audience', async () => {
    const fileId = '00000000-0000-4000-8000-00000000f11e'

    const { call, context } = shell(() => ({ schemaVersion: 1, nextCursor: null, items: [
      { file: { v: 1, file_id: fileId }, roomId, eventId: '$v1' },
      { file: { v: 2, file_id: fileId, audience: { kind: 'channel', channel_id: channelId } }, viewerAdmissionEpoch: 1, audienceGeneration: 1 },
      { file: { v: 2, file_id: fileId, audience: { kind: 'conversation', conversation_id: conversationId } }, viewerAdmissionEpoch: 1, audienceGeneration: 1 },
      { file: { v: 1, file_id: fileId }, roomId: other, eventId: '$elsewhere' }
    ] }))

    await expect(handleMatrixCompanySearch({ companyId, query: 'budget in:#general', limit: 25, tab: 'files' }, context))
      .resolves.toMatchObject({ ok: true })

    expect(call).toHaveBeenCalledWith(companyId, expect.objectContaining({
      method: 'GET', path: `/companies/${companyId}/files/search?q=budget&limit=25`
    }))
    expect(context.sdk).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'companySearchHits', tab: 'files', hits: [{ roomId, eventId: '$v1' }, { roomId, fileId }]
    }))
  })
})
