import { describe, expect, it, vi } from 'vitest'

import type {
  CompanyWorkTeammateErrorCode,
  MatrixCompanyWorkTeammateBridge
} from '../../../shared/company-work/ipc'

import {
  createCompanyWorkDesignationTargetResolver,
  createCompanyWorkTeammateSource
} from './bridge-source'
import { CompanyWorkTeammateError, teammateErrorCode } from './teammate'
import { ALICE, BOB, COMPANY, detail, PROJECT, row, summary } from './test-support'

function makeTeammateBridge(
  overrides: Partial<MatrixCompanyWorkTeammateBridge> = {}
): MatrixCompanyWorkTeammateBridge {
  return {
    summary: vi.fn(async () => ({ ok: true as const, value: summary({ viewerRef: null }) })),
    roster: vi.fn(async () => ({ ok: true as const, value: { names: { [BOB]: 'Bình' } } })),
    threads: vi.fn(async () => ({ ok: true as const, value: [row()] })),
    thread: vi.fn(async () => ({ ok: true as const, value: detail() })),
    diff: vi.fn(async () => ({
      ok: true as const,
      value: { byteLength: 10, files: [{ path: 'a.ts', additions: 1, deletions: 0 }], diffText: '+a\n' }
    })),
    reply: vi.fn(async () => ({ ok: true as const, value: { state: 'started' as const } })),
    deny: vi.fn(async () => ({ ok: true as const, value: { delivery: 'pending' as const } })),
    stop: vi.fn(async () => ({ ok: true as const, value: { stopped: true } })),
    ...overrides
  }
}

describe('company-work renderer bridge adapter (bridge-source)', () => {
  it('retries uncertain mutations with the same IDs and assigns a new ID after success', async () => {
    const bridge = makeTeammateBridge()
    let seq = 0
    const source = createCompanyWorkTeammateSource(bridge, COMPANY, { generateRequestId: () => String(++seq) })
    vi.mocked(bridge.reply).mockRejectedValueOnce(new Error('connection lost'))
    vi.mocked(bridge.stop).mockResolvedValueOnce({ ok: false, code: 'offline' })
    vi.mocked(bridge.deny).mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    for (const call of [() => source.reply('thread', 'Text'), () => source.stop('thread', 'run'), () => source.deny('thread', 'request')]) {
      await expect(call()).rejects.toBeInstanceOf(CompanyWorkTeammateError)
      await call()
    }
    await source.reply('thread', 'Text')
    expect(vi.mocked(bridge.reply).mock.calls.map(args => args[3])).toEqual(['1', '1', '4'])
    expect(vi.mocked(bridge.stop).mock.calls.map(args => args[3])).toEqual(['2', '2'])
    expect(vi.mocked(bridge.deny).mock.calls.map(args => args[3])).toEqual(['3', '3'])
  })

  it('wraps IPC teammate calls cleanly, fills fallback viewerRef, converts roster map, and passes clientRequestId', async () => {
    const bridge = makeTeammateBridge()
    let seq = 0
    const ids = [
      '11111111-1111-4111-8111-1111111111ab',
      '22222222-2222-4222-8222-2222222222ab',
      '33333333-3333-4333-8333-3333333333ab'
    ]
    const source = createCompanyWorkTeammateSource(bridge, COMPANY, {
      viewerRef: ALICE,
      generateRequestId: () => ids[seq++]!
    })

    const sum = await source.summary()
    expect(sum.viewerRef).toBe(ALICE)
    expect(bridge.summary).toHaveBeenCalledWith(COMPANY)

    const roster = await source.roster()
    expect(roster.names?.get(BOB)).toBe('Bình')

    expect(await source.threads()).toEqual([row()])
    expect(await source.thread('thr_company_01')).toEqual(detail())
    expect(await source.diff('thr_company_01', 1)).toEqual({
      byteLength: 10,
      files: [{ path: 'a.ts', additions: 1, deletions: 0 }],
      diffText: '+a\n'
    })

    expect(await source.reply('thr_company_01', 'Looks good')).toEqual({ state: 'started' })
    expect(bridge.reply).toHaveBeenCalledWith(COMPANY, 'thr_company_01', 'Looks good', ids[0])

    expect(await source.deny('thr_company_01', 'req_cw_01')).toEqual({ delivery: 'pending' })
    expect(bridge.deny).toHaveBeenCalledWith(COMPANY, 'thr_company_01', 'req_cw_01', ids[1])

    expect(await source.stop('thr_company_01', 'run_cw_01')).toEqual({ stopped: true })
    expect(bridge.stop).toHaveBeenCalledWith(COMPANY, 'thr_company_01', 'run_cw_01', ids[2])

    // G-ACP HOLD: AllowOnce and Answer never exist on the source.
    expect('allowOnce' in source).toBe(false)
    expect('answer' in source).toBe(false)
  })

  it.each<CompanyWorkTeammateErrorCode>([
    'capability_off',
    'host_unknown',
    'not_member',
    'no_project',
    'authority_denied',
    'authority_changed',
    'device_not_registered',
    'contract_unsupported',
    'offline',
    'host_unavailable',
    'unavailable',
    'not_available',
    'view_changed',
    'cursor_stale',
    'queue_full',
    'rate_limited',
    'funding_unavailable',
    'daily_limit',
    'payer_stopped',
    'run_changed',
    'already_resolved',
    'diff_forbidden',
    'body_too_large',
    'session_expired',
    'conflict'
  ])('round-trips IPC error code %s into CompanyWorkTeammateError for teammateErrorCode()', async code => {
    const bridge = makeTeammateBridge({
      summary: vi.fn(async () => ({ ok: false as const, code }))
    })
    const source = createCompanyWorkTeammateSource(bridge, COMPANY)

    let caught: unknown

    try {
      await source.summary()
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(CompanyWorkTeammateError)
    expect(teammateErrorCode(caught)).toBe(code)
  })

  it('keeps roster names null on IPC failure or refusal so UI shows Unknown member, never Former member', async () => {
    const failedBridge = makeTeammateBridge({
      roster: vi.fn(async () => ({ ok: false as const, code: 'unavailable' as const }))
    })
    expect(await createCompanyWorkTeammateSource(failedBridge, COMPANY).roster()).toEqual({ names: null })

    const throwingBridge = makeTeammateBridge({
      roster: vi.fn(async () => {
        throw new Error('ipc_disconnected')
      })
    })
    expect(await createCompanyWorkTeammateSource(throwingBridge, COMPANY).roster()).toEqual({ names: null })
  })

  it('wraps designationTarget resolver cleanly and returns undefined when bridge omits it', async () => {
    expect(createCompanyWorkDesignationTargetResolver({}, COMPANY)).toBeUndefined()

    const expected = { workProjectId: 'proj-1', workspaceDigest: 'a'.repeat(64), rootDigest: 'b'.repeat(64) }
    const designationTarget = vi.fn(async () => expected)
    const resolver = createCompanyWorkDesignationTargetResolver({ designationTarget }, COMPANY)
    expect(resolver).toBeDefined()
    expect(await resolver!(PROJECT)).toEqual(expected)
    expect(designationTarget).toHaveBeenCalledWith(COMPANY, PROJECT)

    const failing = createCompanyWorkDesignationTargetResolver(
      {
        designationTarget: vi.fn(async () => {
          throw new Error('ipc_err')
        })
      },
      COMPANY
    )
    expect(await failing!(PROJECT)).toBeNull()
  })
})
