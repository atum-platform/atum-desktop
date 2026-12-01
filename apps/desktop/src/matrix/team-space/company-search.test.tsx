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

  it('jumps to a result through the bridge, then the window', async () => {
    const { box, open, onOpen } = show()

    fireEvent.change(box, { target: { value: 'launch on:2026-10-29' } })
    fireEvent.submit(box.closest('form')!)
    fireEvent.click(await screen.findByRole('button', { name: /Open result in # ops/u }))

    await waitFor(() => expect(onOpen).toHaveBeenCalled())
    expect(open).toHaveBeenCalledWith({ companyId: COMPANY, channelId: 'c1', roomId: '!ops:test', eventId: '$hit' })
  })
})
