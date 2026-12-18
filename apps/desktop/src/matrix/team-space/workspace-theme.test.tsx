import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import fixtures from '../../../electron/matrix/__fixtures__/team-space/company-workspace-theme-v1.json'
import type { MatrixCompanyBridge, MatrixCompanyRequest, MatrixCompanyResult } from '../../../shared/matrix-company'
import type { CompanyTheme } from '../../../shared/matrix-company-team-space'

import { CompanyThemeSettings } from './company-theme-settings'
import { activateTeamSpaceCacheAccount } from './directory-store'
import { COMPANY_ID, platform, renderTeamSpace, resetTeamSpace, TestResizeObserver } from './test-support'
import { extractLogoSwatches, logoSwatches, useWorkspaceTheme, type WorkspaceThemeControl, workspaceThemeStyle } from './workspace-theme'

vi.mock('./workspace-theme', async original => ({ ...await original<object>(), logoSwatches: vi.fn() }))
vi.stubGlobal('ResizeObserver', TestResizeObserver)

const A = '06580000-0000-4000-8000-00000000000a'
const B = '06580000-0000-4000-8000-00000000000b'
const derived = fixtures.derived.theme as CompanyTheme
const answer = (companyId: string, theme: object): MatrixCompanyResult => ({ ok: true, value: { companyId, theme } as never })

beforeEach(() => resetTeamSpace())

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  document.documentElement.classList.remove('dark')
})

/** One flat image: `count` pixels of `rgba`, the rest transparent. */
function pixels(fill: Array<[number, number, number, number, number]>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(64 * 64 * 4)
  let at = 0

  for (const [count, r, g, b, a] of fill) {
    for (let i = 0; i < count; i++, at += 4) {data.set([r, g, b, a], at)}
  }

  return data
}

describe('logo color extraction', () => {
  it('ranks vivid colors by weighted presence, at most four, every value finite and bounded', () => {
    const swatches = extractLogoSwatches(pixels([[1500, 0, 90, 200, 255], [900, 220, 40, 40, 255], [400, 30, 160, 60, 255],
      [200, 240, 180, 0, 255], [100, 140, 40, 200, 255], [996, 255, 255, 255, 255]]))

    expect(swatches.length).toBe(4)
    expect(swatches[0]!.h).toBeGreaterThan(240)
    expect(swatches[0]!.h).toBeLessThan(270)
    expect(swatches[1]!.h).toBeLessThan(40)

    for (const { l, c, h } of swatches) {
      expect([l, c, h].every(Number.isFinite)).toBe(true)
      expect(l >= 0 && l <= 1 && c >= 0 && c <= 0.4 && h >= 0 && h <= 360).toBe(true)
    }
  })

  it('returns no seed for grey, near-white, near-black and translucent logos', () => {
    expect(extractLogoSwatches(pixels([[4096, 128, 128, 128, 255]]))).toEqual([])
    expect(extractLogoSwatches(pixels([[2000, 252, 250, 255, 255], [2096, 8, 6, 10, 255]]))).toEqual([])
    expect(extractLogoSwatches(pixels([[4096, 0, 90, 200, 100]]))).toEqual([])
    // Under 3 % of the opaque pixels carry color: neutral.
    expect(extractLogoSwatches(pixels([[100, 0, 90, 200, 255], [3996, 0, 0, 0, 255]]))).toEqual([])
    expect(extractLogoSwatches(pixels([[200, 0, 90, 200, 255], [3896, 0, 0, 0, 255]]))).toHaveLength(1)
  })
})

describe('Team Space root tokens', () => {
  it('sets the derived light or dark tokens and nothing for neutral or off', () => {
    expect(workspaceThemeStyle(derived, false)).toMatchObject({ '--atum-accent': '#00436e', '--atum-roster-bg': '#f3f9ff',
      '--atum-row-selected': '#e1f1ff', '--ak-focus': '#0090e3', '--dt-primary-foreground': '#ffffff' })
    expect(workspaceThemeStyle(derived, true)).toMatchObject({ '--atum-accent': '#86c8ff', '--atum-roster-bg': '#141b22' })
    expect(workspaceThemeStyle(fixtures.neutral.theme as CompanyTheme, false)).toBeUndefined()
    expect(workspaceThemeStyle(fixtures.off.theme as CompanyTheme, true)).toBeUndefined()
  })
})

function Probe({ bridge, accountKey, companyId }: { bridge: MatrixCompanyBridge; accountKey: string; companyId?: string }) {
  const { theme } = useWorkspaceTheme(bridge, accountKey, companyId)

  return <div data-state={theme?.state ?? 'none'} data-testid="probe" />
}

function deferredBridge() {
  const waiting: Array<{ input: MatrixCompanyRequest; resolve(result: MatrixCompanyResult): void }> = []
  const request = vi.fn((input: MatrixCompanyRequest) => new Promise<MatrixCompanyResult>(resolve => waiting.push({ input, resolve })))

  return { bridge: { pending: vi.fn(), request } as unknown as MatrixCompanyBridge, waiting }
}

const state = () => screen.getByTestId('probe').dataset.state

describe('theme cache scope and races', () => {
  it('retires a pending logo match and previous reads across sign-out and same-account sign-in', async () => {
    const { bridge, waiting } = deferredBridge()
    activateTeamSpaceCacheAccount('session')
    const view = renderHook(() => useWorkspaceTheme(bridge, 'session', A))
    await act(async () => waiting[0]!.resolve(answer(A, derived)))
    const { refresh, write } = view.result.current
    void refresh()
    view.unmount()
    activateTeamSpaceCacheAccount(null)
    activateTeamSpaceCacheAccount('session')
    const next = renderHook(() => useWorkspaceTheme(bridge, 'session', A))
    expect(next.result.current.theme).toBeUndefined()
    await act(async () => waiting[1]!.resolve(answer(A, derived)))
    next.rerender()
    expect(next.result.current.theme).toBeUndefined()
    const outcome = write({ action: 'set', swatches: [], selection: 0 })
    expect(waiting).toHaveLength(3)
    await expect(outcome).resolves.toBe('failed')
  })

  it('does not roll a successful reset back when an older refresh arrives last', async () => {
    const { bridge, waiting } = deferredBridge()
    const { result } = renderHook(() => useWorkspaceTheme(bridge, 'reset', A))
    await act(async () => waiting[0]!.resolve(answer(A, derived)))
    void result.current.refresh()
    const reset = result.current.write({ action: 'reset' })
    await act(async () => waiting[2]!.resolve(answer(A, { ...fixtures.off.theme, avatarRevision: 1 })))
    await expect(reset).resolves.toBe('saved')
    await act(async () => waiting[1]!.resolve(answer(A, derived)))
    expect(result.current.theme?.state).toBe('off')
  })

  it('refuses a match that finished decoding after the selected company changed', async () => {
    const { bridge, waiting } = deferredBridge()
    const view = renderHook(id => useWorkspaceTheme(bridge, 'decode', id), { initialProps: A })
    await act(async () => waiting[0]!.resolve(answer(A, derived)))
    const match = view.result.current.write
    view.rerender(B)
    const outcome = match({ action: 'set', swatches: [], selection: 0 })
    expect(waiting).toHaveLength(2)
    await expect(outcome).resolves.toBe('failed')
  })

  it('never paints B with A’s late answer after Company A → Personal → Company B', async () => {
    const { bridge, waiting } = deferredBridge()
    const view = render(<Probe accountKey="acct-1" bridge={bridge} companyId={A} />)
    view.rerender(<Probe accountKey="acct-1" bridge={bridge} />)
    view.rerender(<Probe accountKey="acct-1" bridge={bridge} companyId={B} />)
    await waitFor(() => expect(waiting).toHaveLength(2))

    await act(async () => waiting[1]!.resolve(answer(B, fixtures.neutral.theme)))
    await act(async () => waiting[0]!.resolve(answer(A, derived)))
    expect(state()).toBe('neutral')
  })

  it('drops every token on an account switch, and a late answer from the old account stays dropped', async () => {
    const { bridge, waiting } = deferredBridge()
    const view = render(<Probe accountKey="acct-1" bridge={bridge} companyId={A} />)
    await act(async () => waiting[0]!.resolve(answer(A, derived)))
    expect(state()).toBe('derived')

    view.rerender(<Probe accountKey="acct-1" bridge={bridge} companyId={B} />)
    view.rerender(<Probe accountKey="acct-2" bridge={bridge} companyId={A} />)
    expect(state()).toBe('none')
    await act(async () => waiting[1]!.resolve(answer(B, derived)))
    view.rerender(<Probe accountKey="acct-2" bridge={bridge} companyId={B} />)
    expect(state()).toBe('none')
  })

  it('degrades to neutral on an older server (404) and on a malformed answer', async () => {
    for (const result of [{ ok: false, error: 'missing' }, answer(A, { ...derived, tokens: null })] as MatrixCompanyResult[]) {
      const bridge = { request: vi.fn(async () => result) } as unknown as MatrixCompanyBridge
      render(<Probe accountKey="acct-3" bridge={bridge} companyId={A} />)
      await waitFor(() => expect(bridge.request).toHaveBeenCalled())
      expect(state()).toBe('none')
      cleanup()
    }
  })
})

describe('theme writes', () => {
  it('reconciles a lost write answer with a read and never replays the write', async () => {
    const replies: MatrixCompanyResult[] = [answer(A, derived), { ok: false, error: 'unavailable' },
      answer(A, { ...fixtures.off.theme, avatarRevision: 1 })]
    const request = vi.fn(async (_input: MatrixCompanyRequest) => replies.shift()!)
    const bridge = { request } as unknown as MatrixCompanyBridge
    const { result } = renderHook(() => useWorkspaceTheme(bridge, 'lost', A))
    await waitFor(() => expect(result.current.theme?.state).toBe('derived'))
    await act(async () => { await result.current.write({ action: 'reset' }) })
    expect(result.current.theme?.state).toBe('off')
    expect(request.mock.calls.map(([input]) => input.action)).toEqual(['workspace-theme', 'workspace-theme-write', 'workspace-theme'])
  })

  it('sends the read revisions, maps 403 to forbidden, and re-reads after a 409', async () => {
    const replies: MatrixCompanyResult[] = [answer(A, fixtures.neutral.theme), { ok: false, error: 'denied' },
      { ok: false, error: 'conflict' }, answer(A, { ...fixtures.neutral.theme, avatarRevision: 3 })]

    const request = vi.fn(async () => replies.shift()!)
    const bridge = { request } as unknown as MatrixCompanyBridge
    const { result } = renderHook(() => useWorkspaceTheme(bridge, 'acct-4', A))
    await waitFor(() => expect(result.current.theme?.avatarRevision).toBe(2))

    await expect(result.current.write({ action: 'reset' })).resolves.toBe('forbidden')
    expect(request).toHaveBeenLastCalledWith({ action: 'workspace-theme-write', companyId: A,
      input: { action: 'reset', requestId: expect.stringMatching(/^[A-Za-z0-9_-]{1,128}$/), expectedAvatarRevision: 2, expectedThemeRevision: 1 } })
    await expect(result.current.write({ action: 'set', swatches: [], selection: 0 })).resolves.toBe('conflict')
    await waitFor(() => expect(result.current.theme?.avatarRevision).toBe(3))
    expect(request).toHaveBeenLastCalledWith({ action: 'workspace-theme', companyId: A })
  })
})

function control(write: WorkspaceThemeControl['write'], theme: CompanyTheme = derived): WorkspaceThemeControl {
  return { theme, refresh: vi.fn(async () => {}), write }
}

describe('Company settings accent', () => {
  const vivid = [{ l: 0.5, c: 0.2, h: 250 }]

  it('matches the saved logo, sending only its swatches, then resets', async () => {
    vi.mocked(logoSwatches).mockResolvedValue(vivid)
    const write = vi.fn<WorkspaceThemeControl['write']>(async () => 'saved')
    render(<CompanyThemeSettings control={control(write)} logoUrl="blob:logo" />)
    expect(screen.getByText('Matched to company logo')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Match company logo' }))
    expect(await screen.findByText('Workspace accent updated.')).toBeTruthy()
    expect(write).toHaveBeenLastCalledWith({ action: 'set', swatches: vivid, selection: 0 })
    expect(logoSwatches).toHaveBeenCalledWith('blob:logo')

    fireEvent.click(screen.getByRole('button', { name: 'Reset to neutral' }))
    expect(await screen.findByText('Workspace accent reset to neutral.')).toBeTruthy()
    expect(write).toHaveBeenLastCalledWith({ action: 'reset' })
  })

  it('says so for a monochrome logo, a 403, a 409 and any other failure', async () => {
    const cases = [[[], 'saved', 'No distinct color was found in this logo. Using neutral.'],
      [vivid, 'forbidden', 'Only workspace owners and admins can change the accent.'],
      [vivid, 'conflict', 'The logo or theme changed elsewhere. Refresh and try again.'],
      [vivid, 'failed', 'The workspace accent could not be updated. Try again.']] as const

    for (const [swatches, outcome, text] of cases) {
      vi.mocked(logoSwatches).mockResolvedValue([...swatches])
      render(<CompanyThemeSettings control={control(async () => outcome, fixtures.off.theme as CompanyTheme)} logoUrl="blob:logo" />)
      expect(screen.getByText('Neutral (reset)')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Match company logo' }))
      expect(await screen.findByText(text)).toBeTruthy()
      cleanup()
    }
  })

  it('shows nothing against a server without the theme route', () => {
    const { container } = render(<CompanyThemeSettings control={{ refresh: vi.fn(), write: vi.fn() }} logoUrl="blob:logo" />)
    expect(container.innerHTML).toBe('')
  })
})

describe('Team Space workspace', () => {
  const themed = (companyId: string) => answer(companyId, derived)

  it.each(['owner', 'member'] as const)('paints only the Team Space root for a %s, in the current appearance', async viewer => {
    document.documentElement.classList.add('dark')
    const source = platform({ viewer, mutations: { 'workspace-theme': input => themed((input as { companyId: string }).companyId) } })
    renderTeamSpace(source)

    const root = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-matrix-company-workspace][data-workspace-theme="derived"]')
      expect(element).toBeTruthy()

      return element!
    })

    expect(source.calls('workspace-theme')[0]).toEqual({ action: 'workspace-theme', companyId: COMPANY_ID })
    expect(root.style.getPropertyValue('--atum-accent')).toBe('#86c8ff')
    window.document.documentElement.classList.remove('dark')
    await waitFor(() => expect(root.style.getPropertyValue('--atum-accent')).toBe('#00436e'))
    expect(document.documentElement.style.getPropertyValue('--atum-accent')).toBe('')
    expect(document.body.style.getPropertyValue('--atum-accent')).toBe('')
    // Members read the theme; only owners and admins ever see the write controls (Company settings).
    await waitFor(() => expect(Boolean(document.querySelector('[data-matrix-company-theme-settings]'))).toBe(viewer === 'owner'))
    expect(source.mutations()).toEqual([])
  })
})
