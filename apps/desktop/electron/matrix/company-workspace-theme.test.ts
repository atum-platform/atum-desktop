import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CompanyThemeResponse, TeamSpaceRequest } from '../../shared/matrix-company-team-space'

import { parseMatrixCompanyRequest, parseMatrixCompanyResponse, requestMatrixCompany } from './company'

// Frozen Slice T wire pack from atum-platform `apps/shell/src/lib/__fixtures__/company-workspace-theme-v1.json`
// (atum-platform#1315, a0424be86; synthetic companyId hex-normalized from ...0002 to ...000a for public_guard).
const PACK_SHA256 = '592de4e66d4751e371138ee3ccda8922d3683846a1bb95ea97be25c1a35ea76c'
const packBytes = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/team-space/company-workspace-theme-v1.json'))
type Write = Extract<TeamSpaceRequest, { action: 'workspace-theme-write' }>['input']

const fixtures = JSON.parse(packBytes.toString('utf8')) as Record<'derived' | 'neutral' | 'off', CompanyThemeResponse> & {
  set: Extract<Write, { action: 'set' }>
  reset: Extract<Write, { action: 'reset' }>
  '403': { error: string }
  '409': { error: string; avatarRevision: number; themeRevision: number }
}

const companyId = fixtures.derived.companyId
const resource = 'https://api.test/matrix/v1'
const grant = { issuer: 'https://id.test/', subject: 'alice', accessToken: 'native-only', refreshToken: 'native-refresh' }
const { action: _set, ...setInput } = fixtures.set
const { action: _reset, ...resetInput } = fixtures.reset
const set = { action: 'workspace-theme-write' as const, companyId, input: { action: 'set' as const, ...setInput } }
const reset = { action: 'workspace-theme-write' as const, companyId, input: { action: 'reset' as const, ...resetInput } }
const read = { action: 'workspace-theme' as const, companyId }

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

afterEach(() => vi.unstubAllGlobals())

describe('Slice T workspace theme wire (frozen platform pack)', () => {
  it('is the pinned Platform pack', () => {
    expect(createHash('sha256').update(packBytes).digest('hex')).toBe(PACK_SHA256)
  })

  it('GETs and PUTs only the fixed theme route, sending exactly the frozen set and reset bodies', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
      reply(init?.method === 'PUT' && JSON.parse(String(init.body)).action === 'reset' ? fixtures.off : fixtures.derived))

    vi.stubGlobal('fetch', fetch)
    const signal = AbortSignal.timeout(1000)

    expect(await requestMatrixCompany(resource, grant, read, signal)).toEqual(fixtures.derived)
    expect(fetch.mock.calls[0]).toEqual([`${resource}/companies/${companyId}/theme`, expect.objectContaining({ method: 'GET', redirect: 'error', credentials: 'omit' })])
    expect(fetch.mock.calls[0]![1]).not.toHaveProperty('body')

    expect(await requestMatrixCompany(resource, grant, set, signal)).toEqual(fixtures.derived)
    expect(fetch.mock.calls[1]![1]).toMatchObject({ method: 'PUT' })
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual(fixtures.set)

    expect(await requestMatrixCompany(resource, grant, reset, signal)).toEqual(fixtures.off)
    expect(JSON.parse(String(fetch.mock.calls[2]![1]!.body))).toEqual(fixtures.reset)
  })

  it('accepts the derived, neutral and off reads exactly', () => {
    for (const value of [fixtures.derived, fixtures.neutral, fixtures.off]) {
      expect(parseMatrixCompanyResponse(value, read)).toEqual(value)
    }
  })

  it('maps 403, 409 and an older server 404 to typed refusals', async () => {
    for (const [body, status, code] of [[fixtures['403'], 403, 'denied'], [fixtures['409'], 409, 'conflict'],
      [{ error: 'matrix_404' }, 404, 'missing']] as const) {
      vi.stubGlobal('fetch', vi.fn(async () => reply(body, status)))
      await expect(requestMatrixCompany(resource, grant, set, AbortSignal.timeout(1000))).rejects.toMatchObject({ code })
    }
  })

  it('refuses client-derived tokens, CSS, URLs and out-of-range seeds before any request', () => {
    for (const input of [{ ...set.input, tokens: {} }, { ...set.input, logoUrl: 'https://x/logo.png' },
      { ...set.input, swatches: [{ l: 0.5, c: 0.5, h: 10 }] }, { ...set.input, swatches: [{ l: Number.NaN, c: 0.1, h: 10 }] },
      { ...set.input, selection: 2 }, { ...set.input, swatches: Array(5).fill({ l: 0.5, c: 0.2, h: 1 }) },
      { ...reset.input, swatches: [] }, { ...set.input, requestId: 'a b' }]) {
      expect(() => parseMatrixCompanyRequest({ ...set, input })).toThrow()
    }
  })

  it('fails closed on malformed hex, extra keys, mismatched tokens, another company or a stale write answer', () => {
    const light = fixtures.derived.theme.tokens.light
    const tokens = (patch: object) => ({ ...fixtures.derived, theme: { ...fixtures.derived.theme, tokens: { ...fixtures.derived.theme.tokens, light: { ...light, ...patch } } } })

    for (const value of [tokens({ accent: 'url(x)' }), tokens({ accent: '#12345' }), tokens({ wash: '#ffffff' }),
      { ...fixtures.derived, theme: { ...fixtures.derived.theme, seed: { l: 0.5, c: 0.2, h: 90 } } },
      { ...fixtures.derived, extra: true }, { ...fixtures.off, theme: { ...fixtures.off.theme, tokens: fixtures.derived.theme.tokens } },
      { ...fixtures.derived, theme: { ...fixtures.derived.theme, tokens: null } },
      { ...fixtures.derived, companyId: '06580000-0000-4000-8000-00000000000c' }]) {
      expect(() => parseMatrixCompanyResponse(value, read)).toThrow()
    }

    // A write answer belongs to this write: the expected logo revision and exactly the next theme revision.
    expect(parseMatrixCompanyResponse(fixtures.derived, set)).toEqual(fixtures.derived)
    expect(() => parseMatrixCompanyResponse(fixtures.neutral, set)).toThrow()
  })
})
