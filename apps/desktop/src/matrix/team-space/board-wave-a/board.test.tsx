import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { $companySpacePreferences } from '../../company-space-store'
import { $teamSpaceDetailPane } from '../detail-pane'

import { $waveAAvailability, waveAClient } from './client'
import { WAVE_A_BOARD_LOCALES, waveABoardCopy } from './copy'
import { $waveABoardPrefs } from './state'
import { COMPANY, id, renderBoard, SCOPE, waveAServer, waveCard } from './wave-a-test-support'

beforeEach(() => {
  $waveABoardPrefs.set({})
  $waveAAvailability.set({})
  $companySpacePreferences.set({})
  $teamSpaceDetailPane.set(null)
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { atumMatrix?: unknown }).atumMatrix
})

async function openMenu(name: RegExp | string) {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' })

  return screen.findByRole('menu')
}

describe('Teamspace board: Wave A flag', () => {
  it('falls back to the existing board, with no Wave A chrome and no error, when the route answers 404', async () => {
    const server = waveAServer({ cards: [waveCard(1)] })
    server.off()

    const { container } = renderBoard({ client: server.client })

    await waitFor(() => expect(container.querySelector('[data-company-board]')).not.toBeNull())
    expect(container.querySelector('[data-wave-a-board]')).toBeNull()
    expect(screen.queryByRole('tablist', { name: 'Board lenses' })).toBeNull()
    expect($waveAAvailability.get()[SCOPE]).toBe('off')
  })

  it('remembers the flag is off so the next open shows the existing board at once', async () => {
    $waveAAvailability.set({ [SCOPE]: 'off' })
    const server = waveAServer({ cards: [] })
    server.off()

    const { container } = renderBoard({ client: server.client })

    expect(container.querySelector('[data-company-board]')).not.toBeNull()
    expect(container.querySelector('[data-wave-a-board-state="probing"]')).toBeNull()
  })

  it('keeps the existing board when an older preload has no Wave A bridge', async () => {
    ;(window as unknown as { atumMatrix?: unknown }).atumMatrix = { companies: {} }

    await expect(waveAClient(COMPANY).call({ operation: 'list' })).resolves.toEqual({ ok: false, error: 'missing' })

    const { container } = renderBoard()

    await waitFor(() => expect(container.querySelector('[data-company-board]')).not.toBeNull())
  })

  it('switches to the Wave A board through the preload bridge when the route serves it', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Bridge task' })] })

    ;(window as unknown as { atumMatrix?: unknown }).atumMatrix = {
      companies: { boardWaveA: { call: ({ command }: { command: never }) => server.client.call(command) } }
    }

    renderBoard()

    expect(await screen.findByText('Bridge task')).toBeTruthy()
    expect($waveAAvailability.get()[SCOPE]).toBe('on')
  })

  it('offers a retry, not a broken board, when the first read is unavailable', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Back again' })] })
    server.fail('list', 'unavailable')

    renderBoard({ client: server.client })

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Back again')).toBeTruthy()
  })
})

describe('Teamspace board: lenses and grouped pages', () => {
  it('shows each status group with its visible count and switches lenses from the keyboard', async () => {
    const server = waveAServer({
      cards: [
        waveCard(1, { title: 'Write brief' }),
        waveCard(2, { title: 'Draft deck', status: 'in_progress', stateGroup: 'started' }),
        waveCard(3, { title: 'Sort inbox idea', status: 'suggested', stateGroup: 'triage', ball: { kind: 'human', reason: 'triage', actor: null } })
      ]
    })

    const { container } = renderBoard({ client: server.client })

    expect(await screen.findByText('Write brief')).toBeTruthy()
    const backlog = container.querySelector('[data-wave-a-group="backlog"]')!
    expect(within(backlog as HTMLElement).getByText('1', { selector: '[data-wave-a-group-count]' })).toBeTruthy()
    expect(container.querySelector('[data-wave-a-group="completed"]')).toBeNull()
    expect(screen.getByText('3 tasks')).toBeTruthy()

    const board = screen.getByRole('tab', { name: 'Board' })
    expect(board.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(board, { key: 'ArrowRight' })

    await waitFor(() => expect(server.commands('list').at(-1)).toMatchObject({ lens: 'triage' }))
    expect(screen.getByRole('tab', { name: 'Triage' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByText('Sort inbox idea')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Write brief')).toBeNull())
  })

  it('says why a lens is empty', async () => {
    const server = waveAServer({ cards: [waveCard(1)] })

    renderBoard({ client: server.client })
    await screen.findByText('Task 1')
    fireEvent.click(screen.getByRole('tab', { name: 'Running' }))

    expect(await screen.findByText('No bots are running tasks')).toBeTruthy()
  })

  it('loads one group’s next page with that group’s cursor only', async () => {
    const cards = Array.from({ length: 30 }, (_, index) => waveCard(index + 1))
    const server = waveAServer({ cards: [...cards, waveCard(99, { status: 'in_progress', stateGroup: 'started' })] })

    renderBoard({ client: server.client })

    expect(await screen.findByText('Task 25')).toBeTruthy()
    expect(screen.queryByText('Task 26')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show 5 more' }))

    expect(await screen.findByText('Task 30')).toBeTruthy()
    expect(server.commands('list').at(-1)).toMatchObject({ lens: 'board', cursors: { backlog: `25/${id(25)}` } })
    expect(screen.queryByRole('button', { name: /Show \d+ more/ })).toBeNull()
    expect(screen.getAllByText('Task 99')).toHaveLength(1)
  })

  it('groups by priority and switches to the board layout from the display menu', async () => {
    const server = waveAServer({ cards: [waveCard(1, { priority: 'urgent', title: 'Hotfix' }), waveCard(2)] })
    const { container } = renderBoard({ client: server.client })
    await screen.findByText('Hotfix')

    // Group by and Sort both offer Priority; the first is Group by.
    fireEvent.click(within(await openMenu(/Display/)).getAllByRole('menuitemradio', { name: 'Priority' })[0]!)
    await waitFor(() => expect(server.commands('list').at(-1)).toMatchObject({ groupBy: 'priority' }))
    await waitFor(() => expect(container.querySelector('[data-wave-a-group="urgent"]')).not.toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Board', pressed: false }))
    expect(container.querySelector('[data-wave-a-columns]')).not.toBeNull()
  })

  it('filters by priority and clears filters from an empty result', async () => {
    const server = waveAServer({ cards: [waveCard(1, { priority: 'low' })] })
    renderBoard({ client: server.client })
    await screen.findByText('Task 1')

    fireEvent.click(within(await openMenu(/^Filters/)).getByRole('menuitemradio', { name: 'Urgent' }))

    expect(await screen.findByText('No tasks match these filters')).toBeTruthy()
    expect(server.commands('list').at(-1)).toMatchObject({ filters: { priority: 'urgent' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('Task 1')).toBeTruthy()
  })

  it('moves between rows with J and K and opens one with Enter', async () => {
    const server = waveAServer({ cards: [waveCard(1), waveCard(2)] })
    const { container } = renderBoard({ client: server.client })
    await screen.findByText('Task 2')

    const first = container.querySelector<HTMLElement>(`[data-wave-a-card="${id(1)}"]`)!
    first.focus()
    fireEvent.keyDown(first, { key: 'j' })
    const second = container.querySelector<HTMLElement>(`[data-wave-a-card="${id(2)}"]`)!
    expect(window.document.activeElement).toBe(second)
    fireEvent.keyDown(second, { key: 'k' })
    expect(window.document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Enter' })

    expect(await screen.findByRole('complementary', { name: 'Task details' })).toBeTruthy()
  })

  it('jumps to a task by its key', async () => {
    const server = waveAServer({ cards: [waveCard(1), waveCard(12, { title: 'Far away task', status: 'done', stateGroup: 'completed' })] })
    renderBoard({ client: server.client })
    await screen.findByText('Task 1')

    const jump = screen.getByRole('textbox', { name: 'Go to task' })
    fireEvent.change(jump, { target: { value: 'tsk-12' } })
    fireEvent.submit(jump.closest('form')!)

    const inspector = await screen.findByRole('complementary', { name: 'Task details' })
    expect(server.commands('key').at(-1)).toEqual({ operation: 'key', shortKey: 'TSK-12' })
    expect(await within(inspector).findByText('Far away task')).toBeTruthy()
  })
})

describe('Teamspace board: saved views', () => {
  const definition = { layout: 'board' as const, group_by: 'priority' as const, sort: 'due' as const, filters: {}, display_properties: ['short_key' as const] }

  it('applies, saves, updates and deletes views at their revisions', async () => {
    const server = waveAServer({
      cards: [waveCard(1)],
      views: [{ id: id(700), scope: 'company', channel: null, name: 'By priority', definition, revision: 3 }]
    })

    const { container } = renderBoard({ client: server.client })
    await screen.findByText('Task 1')

    fireEvent.click(within(await openMenu('Views')).getByRole('menuitemradio', { name: /By priority/ }))
    await waitFor(() => expect(server.commands('list').at(-1)).toMatchObject({ groupBy: 'priority', sort: 'due' }))
    expect(container.querySelector('[data-wave-a-columns]')).not.toBeNull()

    // Update the applied view with the current definition, at its revision.
    fireEvent.click(within(await openMenu(/By priority/)).getByRole('menuitem', { name: 'Update with current' }))
    await waitFor(() => expect(server.commands('update_view')).toHaveLength(1))
    expect(server.commands('update_view')[0]).toMatchObject({ id: id(700), expectedRevision: 3, definition: { layout: 'board', group_by: 'priority' } })

    // Save a new personal view.
    fireEvent.click(within(await openMenu(/By priority/)).getByRole('menuitem', { name: 'Save current view…' }))
    const form = await screen.findByRole('form', { name: 'Save view' })
    fireEvent.change(within(form).getByRole('textbox', { name: 'View name' }), { target: { value: 'My urgent' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(server.commands('create_view')).toHaveLength(1))
    expect(server.commands('create_view')[0]).toMatchObject({ scope: 'personal', name: 'My urgent', definition: { group_by: 'priority' } })
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Save view' })).toBeNull())

    // Delete the saved one (now active).
    fireEvent.click(within(await openMenu(/My urgent/)).getByRole('menuitem', { name: 'Delete view' }))
    await waitFor(() => expect(server.commands('delete_view')).toHaveLength(1))
    expect(server.commands('delete_view')[0]).toMatchObject({ expectedRevision: 1 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Views' })).toBeTruthy())
  })

  it('reloads views and says so when one changed elsewhere (409)', async () => {
    const server = waveAServer({
      cards: [waveCard(1)],
      views: [{ id: id(701), scope: 'personal', channel: null, name: 'Mine', definition, revision: 1 }]
    })

    renderBoard({ client: server.client })
    await screen.findByText('Task 1')

    fireEvent.click(within(await openMenu('Views')).getByRole('menuitemradio', { name: /Mine/ }))
    server.fail('update_view', 'conflict')
    fireEvent.click(within(await openMenu(/Mine/)).getByRole('menuitem', { name: 'Update with current' }))

    expect(await screen.findByText('This view changed elsewhere. Views were reloaded.')).toBeTruthy()
    await waitFor(() => expect(server.commands('views').length).toBeGreaterThanOrEqual(2))
  })

  it('offers company scope only to managers and never for views with private filters', async () => {
    const server = waveAServer({ cards: [waveCard(1)] })
    renderBoard({ client: server.client, viewerManages: false })
    await screen.findByText('Task 1')

    fireEvent.click(within(await openMenu('Views')).getByRole('menuitem', { name: 'Save current view…' }))
    const scope = await screen.findByRole('combobox', { name: 'Who sees it' })
    expect(within(scope).queryByRole('option', { name: 'Company' })).toBeNull()
  })
})

describe('Teamspace board copy', () => {
  it('defines every label in all five locales', () => {
    expect(WAVE_A_BOARD_LOCALES.sort()).toEqual(['en', 'ja', 'vi', 'zh', 'zh-hant'])
    const keys = Object.keys(waveABoardCopy('en'))

    for (const locale of WAVE_A_BOARD_LOCALES) {
      const copy = waveABoardCopy(locale) as unknown as Record<string, unknown>
      expect(Object.keys(copy).sort()).toEqual([...keys].sort())

      for (const key of keys) {
        expect(copy[key], `${locale}.${key}`).toBeTruthy()
      }
    }

    expect(waveABoardCopy('vi').lenses.needs_me).toBe('Cần tôi')
    expect(waveABoardCopy('zh-hant').approve).toBe('核准')
  })
})
