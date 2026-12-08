import { describe, expect, it } from 'vitest'

import { parseWaveAAnswer, WaveACommandSchema, WaveAMalformedError } from './matrix-team-space-board-wave-a'

const cardId = '00000000-0000-4000-8000-0000000000a1'
const viewId = '00000000-0000-4000-8000-0000000000f1'
const digest = 'a'.repeat(64)

const card = {
  cardId, shortKey: 'TSK-7', revision: 4, title: 'Review launch copy', status: 'in_progress', stateGroup: 'started',
  priority: 'normal', labels: [], owners: ['member-1'], publicationScope: { kind: 'company' }, canEdit: true,
  approvals: [{
    id: viewId, kind: 'external_send', summary: 'Email the press list', payloadDigest: digest,
    payload: { agentId: cardId, category: 'outreach', recipients: 12 }, state: 'pending', requiredTier: 'owner_admin',
    expiresAt: '2026-12-07T01:15:00Z', decidedAt: null, canDecide: true
  }],
  documents: [{ path: '/Shared/launch/brief.md', kind: 'source' }]
}

describe('Wave A answers', () => {
  it('reads a card, keeping an older normal priority and the exact approval payload', () => {
    const parsed = parseWaveAAnswer('card', { card })

    expect(parsed.priority).toBe('normal')
    expect(parsed.approvals[0]).toMatchObject({ kind: 'external_send', payload: { recipients: 12 }, canDecide: true })
    expect(parsed.documents).toEqual([{ path: '/Shared/launch/brief.md', kind: 'source' }])
    expect(parsed.blocks).toEqual([])
  })

  it('hides a payload the viewer may not see as null, never a guess', () => {
    const parsed = parseWaveAAnswer('card', { card: { ...card, approvals: [{ ...card.approvals[0], payload: null, canDecide: false }] } })

    expect(parsed.approvals[0]!.payload).toBeNull()
  })

  it('reads views, decisions, options and deletes', () => {
    const definition = { layout: 'board', group_by: 'priority', sort: 'due', filters: { label: 'launch' }, display_properties: ['short_key'] }

    expect(parseWaveAAnswer('views', { views: [{ id: viewId, scope: 'personal', channel: null, name: 'Mine', definition, revision: 2 }] }))
      .toEqual([{ id: viewId, scope: 'personal', channel: null, name: 'Mine', definition, revision: 2 }])
    expect(parseWaveAAnswer('approve', { id: viewId, state: 'approved', payloadDigest: digest, expiresAt: '2026-12-07T01:15:00Z' }).state)
      .toBe('approved')
    expect(parseWaveAAnswer('execution_options', { agentIds: [cardId], categories: [{ category: 'research', label: 'Research' }] }))
      .toEqual({ agentIds: [cardId], categories: [{ category: 'research', label: 'Research', autoComplete: false, spendsMoney: false, externalSend: false }] })
    expect(parseWaveAAnswer('delete_view', { deleted: viewId })).toBe(viewId)
  })

  it('refuses malformed shapes', () => {
    expect(() => parseWaveAAnswer('list', { groups: 'all' })).toThrow(WaveAMalformedError)
    expect(() => parseWaveAAnswer('card', { card: { ...card, blocks: ['not-a-card'] } })).toThrow(WaveAMalformedError)
    expect(() => parseWaveAAnswer('views', { views: [{ id: viewId, scope: 'world', name: 'x', definition: {}, revision: 1 }] }))
      .toThrow(WaveAMalformedError)
  })
})

describe('Wave A commands', () => {
  it('accepts only the five writable priorities and canonical company GBrain paths', () => {
    expect(WaveACommandSchema.safeParse({ operation: 'patch', cardId, expectedRevision: 1, patch: { priority: 'urgent' } }).success).toBe(true)
    expect(WaveACommandSchema.safeParse({ operation: 'patch', cardId, expectedRevision: 1, patch: { priority: 'normal' } }).success).toBe(false)

    for (const docPath of ['/Shared/a/b.md', '/Leadership/plan.md', '/OwnerAdmin/x.md', `/Channels/${cardId}/notes.md`]) {
      expect(WaveACommandSchema.safeParse({ operation: 'backlinks', docPath }).success).toBe(true)
    }

    for (const docPath of ['/Private/x.md', '/Shared/../OwnerAdmin/x.md', 'Shared/x.md']) {
      expect(WaveACommandSchema.safeParse({ operation: 'backlinks', docPath }).success).toBe(false)
    }
  })

  it('pins an assignment that needs approval to its approval id, kind and exact payload', () => {
    expect(WaveACommandSchema.safeParse({
      operation: 'assign', cardId, dispatchId: viewId, cardRevision: 4, agentId: cardId, category: 'outreach',
      action: { approvalId: viewId, approvalKind: 'external_send', actionPayload: { agentId: cardId, category: 'outreach' } }
    }).success).toBe(true)
    expect(WaveACommandSchema.safeParse({
      operation: 'assign', cardId, dispatchId: viewId, cardRevision: 4, agentId: cardId, category: 'outreach',
      action: { approvalId: viewId, approvalKind: 'anything', actionPayload: {} }
    }).success).toBe(false)
  })
})
