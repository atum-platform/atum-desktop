import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixUiBridge } from '../../../shared/matrix'
import {
  applyTeamSpaceSidebarChange,
  defaultTeamSpaceSidebar,
  type TeamSpaceSidebarRecord
} from '../../../shared/matrix-team-space-sidebar'

import { $companyDirectories } from './directory-store'
import {
  CHANNEL_IDS,
  channelRoom,
  COMPANY_ID,
  platform,
  renderTeamSpace,
  resetTeamSpace,
  type ScriptedChannel,
  TestResizeObserver
} from './test-support'

vi.stubGlobal('ResizeObserver', TestResizeObserver)

const general: ScriptedChannel = { id: CHANNEL_IDS.general, name: 'general', systemKey: 'default', actions: ['update_metadata'] }
const ops: ScriptedChannel = { id: CHANNEL_IDS.ops, name: 'ops', actions: ['leave'] }
const leadership: ScriptedChannel = { id: CHANNEL_IDS.leadership, name: 'leadership', actions: ['leave'] }

let command: ReturnType<typeof vi.fn<MatrixUiBridge['command']>>

beforeEach(() => {
  resetTeamSpace()
  $companyDirectories.set({})
  command = vi.fn<MatrixUiBridge['command']>().mockResolvedValue(null)
})
afterEach(cleanup)

function withLaunch(over: (value: TeamSpaceSidebarRecord) => TeamSpaceSidebarRecord = value => value) {
  const value = applyTeamSpaceSidebarChange(defaultTeamSpaceSidebar(COMPANY_ID),
    { kind: 'create', id: 'launch', name: '🚀 Launch', roomIds: ['!ops:atum.example'] }, 1)

  return { records: [over(value)], writable: true }
}

function show(teamSpaceSidebar = withLaunch(), roomOver: Record<string, object> = {}) {
  const source = platform({ channels: [general, ops, leadership] })
  window.atumMatrix = { command, companies: source.bridge } as unknown as MatrixUiBridge

  renderTeamSpace(source, {
    rooms: [general, ops, leadership].map(channel => channelRoom(channel.id, channel.name, roomOver[channel.name] ?? {})),
    teamSpaceSidebar
  })
}

const category = (id: string) => document.querySelector(`[data-team-space-category-id="${id}"]`) as HTMLElement
const sectionTitles = () => [...document.querySelectorAll('[data-team-space-sidebar-section] > div > button[aria-expanded]')]
  .map(button => button.textContent)

function openMenu(label: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: label }), { key: 'Enter' })

  return screen.getByRole('menu')
}

describe('Team Space custom sidebar categories', () => {
  it('draws the person’s categories in their order, each channel in exactly one', async () => {
    show()

    await screen.findByRole('button', { name: 'Open # general' })
    expect(sectionTitles().slice(0, 2)).toEqual(['🚀 Launch', 'Channels'])
    expect(within(category('launch')).getByRole('button', { name: 'Open # ops' })).toBeTruthy()
    const channels = document.querySelector('[data-matrix-company-channels]') as HTMLElement
    expect(within(channels).queryByRole('button', { name: 'Open # ops' })).toBeNull()
    expect(within(channels).getByRole('button', { name: 'Open # leadership' })).toBeTruthy()
  })

  it('creates a category from a channel’s Move to, filing it there at once', async () => {
    show({ records: [], writable: true })

    await screen.findByRole('button', { name: 'Open # leadership' })
    const menu = openMenu('Options for leadership')
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: 'Move to' }), { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New category' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Category name' }), { target: { value: 'Leaders' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'teamSpaceSidebar',
      companyId: COMPANY_ID,
      change: expect.objectContaining({ kind: 'create', name: 'Leaders', roomIds: ['!leadership:atum.example'] })
    }))
    await waitFor(() => expect(sectionTitles()[0]).toBe('Leaders'))
  })

  it('moving into a muted category mutes the channel, as Mattermost does', async () => {
    show(withLaunch(value => applyTeamSpaceSidebarChange(value, { kind: 'mute', categoryId: 'launch', muted: true }, 2)))

    await screen.findByRole('button', { name: 'Open # leadership' })
    expect(category('launch').querySelector('[data-team-space-sidebar-section]')?.hasAttribute('data-muted')).toBe(true)
    const menu = openMenu('Options for leadership')
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: 'Move to' }), { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitem', { name: '🚀 Launch' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'teamSpaceSidebar', companyId: COMPANY_ID,
      change: { kind: 'move', roomIds: ['!leadership:atum.example'], categoryId: 'launch' }
    }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'mute', roomId: '!leadership:atum.example', muted: true }))
  })

  it('marks a category read after asking, when more than one conversation is waiting', async () => {
    show(withLaunch(value => applyTeamSpaceSidebarChange(value,
      { kind: 'move', roomIds: ['!leadership:atum.example'], categoryId: 'launch' }, 2)), {
      ops: { unreadNotifications: 2 },
      leadership: { unreadNotifications: 1 }
    })

    await screen.findByRole('button', { name: 'Open # general' })
    const menu = openMenu('🚀 Launch category options')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark category as read' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Mark 2 conversations as read?')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as read' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'companyMarkRead', companyId: COMPANY_ID, roomIds: expect.arrayContaining(['!ops:atum.example', '!leadership:atum.example'])
    }))
  })

  it('mutes the whole category even while the sidebar filter hides some of it, and tries every room when one fails', async () => {
    show(withLaunch(value => applyTeamSpaceSidebarChange(value,
      { kind: 'move', roomIds: ['!leadership:atum.example'], categoryId: 'launch' }, 2)))

    await screen.findByRole('button', { name: 'Open # general' })
    fireEvent.change(screen.getByRole('textbox', { name: /^Search / }), { target: { value: 'ops' } })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open # leadership' })).toBeNull())
    command.mockImplementation(async input => {
      if (input.kind === 'mute' && input.roomId === '!ops:atum.example') {throw new Error('matrix_push_rule_failed')}

      return null
    })

    const menu = openMenu('🚀 Launch category options')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mute category' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'mute', roomId: '!leadership:atum.example', muted: true }))
    expect(command).toHaveBeenCalledWith({ kind: 'mute', roomId: '!ops:atum.example', muted: true })
  })

  it('a collapsed category keeps only what is waiting, and the collapse follows the account', async () => {
    show(withLaunch(value => applyTeamSpaceSidebarChange(value,
      { kind: 'move', roomIds: ['!leadership:atum.example'], categoryId: 'launch' }, 2)), { leadership: { unreadNotifications: 1 } })

    await screen.findByRole('button', { name: 'Open # general' })
    fireEvent.click(within(category('launch')).getByRole('button', { name: '🚀 Launch' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'teamSpaceSidebar', companyId: COMPANY_ID, change: { kind: 'collapse', categoryId: 'launch', collapsed: true }
    }))
    expect(within(category('launch')).queryByRole('button', { name: 'Open # ops' })).toBeNull()
    expect(within(category('launch')).getByRole('button', { name: 'Open # leadership' })).toBeTruthy()
  })

  it('deletes a category after confirming; its channels go home and the person stays in them', async () => {
    show()

    await screen.findByRole('button', { name: 'Open # general' })
    const menu = openMenu('🚀 Launch category options')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete category' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('You stay in all of them.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'teamSpaceSidebar', companyId: COMPANY_ID, change: { kind: 'delete', categoryId: 'launch' }
    }))
    await waitFor(() => expect(category('launch')).toBeNull())
    const channels = document.querySelector('[data-matrix-company-channels]') as HTMLElement
    expect(within(channels).getByRole('button', { name: 'Open # ops' })).toBeTruthy()
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'leave' }))
  })

  it('the Channels category sorts by recent activity when asked', async () => {
    show({ records: [], writable: true }, { general: { lastActiveAt: 1 }, ops: { lastActiveAt: 3 }, leadership: { lastActiveAt: 2 } })

    await screen.findByRole('button', { name: 'Open # general' })
    const menu = openMenu('Channels category options')
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: 'Sort' }), { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Recent activity' }))

    await waitFor(() => {
      const channels = document.querySelector('[data-matrix-company-channels]') as HTMLElement
      const names = within(channels).getAllByRole('button', { name: /^Open # / }).map(button => button.getAttribute('aria-label'))

      expect(names).toEqual(['Open # ops', 'Open # leadership', 'Open # general'])
    })
  })
})
