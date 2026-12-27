import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { matrixCompanyCopy } from '../../../shared/matrix-company-copy'
import type { MatrixCompanyMessageSearchValue } from '../../../shared/matrix-company-search'

import { CompanySearch } from './company-search'

const COMPANY = '00000000-0000-4000-8000-0000000000c1'

const answer = (query: string): MatrixCompanyMessageSearchValue => ({
  schemaVersion: 1,
  companyId: COMPANY,
  query,
  coverage: { eligibleRooms: 2, searchedRooms: 2, truncated: false, source: 'server' },
  results: [{ channelId: 'c1', roomId: '!ops:test', channelName: 'ops', eventId: '$hit', sender: '@lan:test', snippet: 'Launch plan', at: 1 }]
})

function show(props: Partial<Parameters<typeof CompanySearch>[0]> = {}) {
  const search = vi.fn(async ({ query }: { query: string }) => ({ ok: true as const, value: answer(query) }))
  const open = vi.fn(async () => ({ ok: true as const }))
  const onOpen = vi.fn(async () => {})

  render(
    <I18nProvider configClient={null} initialLocale="en">
      <CompanySearch accountKey="account-a" bridge={{ search, open }} channels={['general', 'ops']} companyId={COMPANY}
        copy={matrixCompanyCopy('en')} locale="en" onOpen={onOpen} people={[{ handle: 'lan', name: 'Lan Nguyen' }, { handle: 'minh', name: 'Minh Tran' }]}
        {...props} />
    </I18nProvider>
  )

  return { search, open, onOpen, box: screen.getByRole('combobox', { name: 'Search company messages' }) }
}

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('Team Space search box', () => {
  it('suggests people after from: and channels after in:, as Mattermost does', () => {
    const { box } = show()

    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'launch from:@mi' } })
    const people = screen.getByRole('listbox', { name: 'People' })
    expect(within(people).getAllByRole('option').map(option => option.textContent)).toEqual(['@minhMinh Tran'])

    fireEvent.mouseDown(within(people).getByRole('option'))
    expect((box as HTMLInputElement).value).toBe('launch from:@minh ')

    fireEvent.change(box, { target: { value: 'launch from:@minh -in:#o' } })
    fireEvent.mouseDown(within(screen.getByRole('listbox', { name: 'Channels' })).getByRole('option', { name: '#ops' }))
    expect((box as HTMLInputElement).value).toBe('launch from:@minh -in:#ops ')
  })

  it('offers on: and exclusions among the modifiers, with the keyboard', () => {
    const { box } = show()

    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'launch o' } })
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-activedescendant')).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect((box as HTMLInputElement).value).toMatch(/^launch on:\d{4}-\d{2}-\d{2}$/u)

    fireEvent.change(box, { target: { value: 'launch -' } })
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map(option => option.textContent))
      .toEqual(['-from:@Leave out a word', '-in:#Leave out a word'])
  })

  it('remembers recent searches per company, runs one again from the empty box, and forgets one on request', async () => {
    const { box, search } = show()

    fireEvent.change(box, { target: { value: 'launch -release' } })
    fireEvent.submit(box.closest('form')!)
    await screen.findByText('Launch plan')

    fireEvent.change(box, { target: { value: '' } })
    fireEvent.focus(box)
    const recent = screen.getByRole('listbox', { name: 'Recent searches' })
    fireEvent.mouseDown(within(recent).getByRole('option', { name: 'launch -release' }))

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2))
    expect(search.mock.calls[1]![0]).toMatchObject({ query: 'launch -release', companyId: COMPANY })

    cleanup()
    const other = show({ companyId: '00000000-0000-4000-8000-0000000000c2' })
    fireEvent.focus(other.box)
    expect(screen.queryByRole('listbox', { name: 'Recent searches' })).toBeNull()

    cleanup()
    const again = show()
    fireEvent.focus(again.box)
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Remove “launch -release” from recent searches' }))
    expect(screen.queryByRole('listbox', { name: 'Recent searches' })).toBeNull()
    // The modifiers stay on offer in the empty box.
    expect(screen.getByRole('listbox', { name: 'Search filters' })).toBeTruthy()
  })

  it('keeps both tab entry points and neighbours of a focused result mounted', async () => {
    const value = answer('launch')
    const results = Array.from({ length: 100 }, (_, index) => ({
      ...value.results[0]!, eventId: '$' + index, snippet: 'Hit ' + index
    }))
    const search = vi.fn(async () => ({ ok: true as const, value: { ...value, results } }))
    const { box } = show({ bridge: { search, open: vi.fn() } })
    fireEvent.change(box, { target: { value: 'launch' } })
    fireEvent.submit(box.closest('form')!)
    const last = await screen.findByText('Hit 99')
    expect(screen.queryByText('Hit 50')).toBeNull()
    fireEvent.focus(last.closest('button')!)
    expect(screen.getByText('Hit 98')).toBeTruthy()
    expect(screen.getByText('Hit 0')).toBeTruthy()
  })

  it('jumps to a result through the bridge, then the window', async () => {
    const { box, open, onOpen } = show()

    fireEvent.change(box, { target: { value: 'launch on:2026-10-29' } })
    fireEvent.submit(box.closest('form')!)
    fireEvent.click(await screen.findByRole('button', { name: /Open result in # ops/u }))

    await waitFor(() => expect(onOpen).toHaveBeenCalled())
    expect(open).toHaveBeenCalledWith({ companyId: COMPANY, channelId: 'c1', roomId: '!ops:test', eventId: '$hit' })
  })
})

describe('search results follow admission (review round 3)', () => {
  it('retires shown results the moment their room is withdrawn, and shows nothing while admission is pending', async () => {
    const search = vi.fn(async ({ query }: { query: string }) => ({ ok: true as const, value: answer(query) }))
    const open = vi.fn(async () => ({ ok: true as const }))
    const view = (admittedRoomIds: readonly string[] | null) => (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanySearch accountKey="account-a" admittedRoomIds={admittedRoomIds} bridge={{ search, open }} channels={['ops']}
          companyId={COMPANY} copy={matrixCompanyCopy('en')} initialQuery="launch" locale="en" onOpen={vi.fn(async () => {})} />
      </I18nProvider>
    )
    const rendered = render(view(['!ops:test']))

    expect(await screen.findByText('Launch plan')).toBeTruthy()

    rendered.rerender(view(null))
    await waitFor(() => expect(screen.queryByText('Launch plan')).toBeNull())
    expect(screen.queryByText(/# ops/)).toBeNull()

    rendered.rerender(view(['!ops:test']))
    expect(await screen.findByText('Launch plan')).toBeTruthy()

    rendered.rerender(view(['!general:test']))
    await waitFor(() => expect(screen.queryByText('Launch plan')).toBeNull())
  })

  it('forgets a recent search that names a withdrawn channel, and keeps the others', async () => {
    window.localStorage.setItem(`atum.team-space.recent-searches:account-a:${COMPANY}`,
      JSON.stringify(['launch in:#secret', 'budget', 'notes -in:"Old Stuff"']))
    const { box } = show({ admittedRoomIds: ['!ops:test'], channels: ['ops', 'Old Stuff'] })

    fireEvent.focus(box)
    const recents = screen.getByRole('listbox', { name: 'Recent searches' })
    expect(within(recents).queryByRole('option', { name: /secret/ })).toBeNull()
    expect(within(recents).getByRole('option', { name: /budget/ })).toBeTruthy()
    expect(within(recents).getByRole('option', { name: /Old Stuff/ })).toBeTruthy()
    await waitFor(() => expect(window.localStorage.getItem(`atum.team-space.recent-searches:account-a:${COMPANY}`)).not.toContain('secret'))
  })

  it('offers no recent searches while admission is pending', () => {
    window.localStorage.setItem(`atum.team-space.recent-searches:account-a:${COMPANY}`, JSON.stringify(['budget']))
    const { box } = show({ admittedRoomIds: null })

    fireEvent.focus(box)
    expect(screen.queryByRole('listbox', { name: 'Recent searches' })).toBeNull()
    // Pending is not withdrawal: nothing is forgotten.
    expect(window.localStorage.getItem(`atum.team-space.recent-searches:account-a:${COMPANY}`)).toContain('budget')
  })

  it('quotes a suggested channel name with spaces', () => {
    const { box } = show({ channels: ['Release Planning'] })

    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'launch in:rel' } })
    fireEvent.mouseDown(within(screen.getByRole('listbox', { name: 'Channels' })).getByRole('option'))
    expect((box as HTMLInputElement).value).toBe('launch in:"Release Planning" ')
  })

  it('restarts from the first page when the search changed between pages, keeping nothing stale', async () => {
    let calls = 0
    const search = vi.fn(async ({ query, nextBatch }: { query: string; nextBatch?: string }) => {
      calls += 1

      if (nextBatch) {return { ok: false as const, error: 'cancelled' as const }}

      return { ok: true as const, value: { ...answer(query), ...(calls === 1 ? { nextBatch: 'atum~next' } : {}) } }
    })
    const open = vi.fn(async () => ({ ok: true as const }))

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanySearch accountKey="account-a" bridge={{ search, open }} companyId={COMPANY} copy={matrixCompanyCopy('en')}
          initialQuery="launch" locale="en" onOpen={vi.fn(async () => {})} />
      </I18nProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(search).toHaveBeenCalledTimes(3))
    expect(search.mock.calls[2]![0]).not.toHaveProperty('nextBatch')
    expect(await screen.findByText('Launch plan')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('checks every room a recent search names: each in: and -in:, by name or ID (review round 4)', async () => {
    window.localStorage.setItem(`atum.team-space.recent-searches:account-a:${COMPANY}`,
      JSON.stringify(['launch in:#ops in:#secret', 'notes in:!ops:test', 'plan in:00000000-0000-4000-8000-0000000000aa']))
    const { box } = show({
      admittedRoomIds: ['!ops:test'], admittedTargetIds: ['00000000-0000-4000-8000-0000000000aa'], channels: ['ops']
    })

    fireEvent.focus(box)
    const recents = screen.getByRole('listbox', { name: 'Recent searches' })
    // The first channel is still admitted, the second is not: the whole search is withdrawn.
    expect(within(recents).queryByRole('option', { name: /secret/ })).toBeNull()
    expect(within(recents).getByRole('option', { name: /notes/ })).toBeTruthy()
    expect(within(recents).getByRole('option', { name: /plan/ })).toBeTruthy()
    await waitFor(() => expect(window.localStorage.getItem(`atum.team-space.recent-searches:account-a:${COMPANY}`)).not.toContain('secret'))
  })

  it('discards a request in flight when admission changes and asks again under the new admission (review round 4)', async () => {
    const answers: Array<(value: { ok: true; value: MatrixCompanyMessageSearchValue }) => void> = []
    const search = vi.fn(() => new Promise<{ ok: true; value: MatrixCompanyMessageSearchValue }>(resolve => { answers.push(resolve) }))
    const open = vi.fn(async () => ({ ok: true as const }))
    const view = (admittedRoomIds: readonly string[] | null) => (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanySearch accountKey="account-a" admittedRoomIds={admittedRoomIds} bridge={{ search, open }} channels={['ops']}
          companyId={COMPANY} copy={matrixCompanyCopy('en')} initialQuery="launch" locale="en" onOpen={vi.fn(async () => {})} />
      </I18nProvider>
    )
    const rendered = render(view(['!ops:test', '!general:test']))
    await waitFor(() => expect(answers).toHaveLength(1))

    // Admission changes while the first request is in flight; pending asks nothing, current asks again.
    rendered.rerender(view(null))
    rendered.rerender(view(['!ops:test']))
    await waitFor(() => expect(answers).toHaveLength(2))

    const stale = answer('launch')
    stale.results = [{ ...stale.results[0]!, snippet: 'Read before the change' }]
    answers[0]!({ ok: true, value: stale })
    answers[1]!({ ok: true, value: answer('launch') })

    expect(await screen.findByText('Launch plan')).toBeTruthy()
    expect(screen.queryByText('Read before the change')).toBeNull()
  })

  it('asks nothing while admission is pending', async () => {
    const { search, box } = show({ admittedRoomIds: null })

    fireEvent.change(box, { target: { value: 'launch' } })
    fireEvent.submit(box.closest('form')!)
    expect(search).not.toHaveBeenCalled()
  })
})

