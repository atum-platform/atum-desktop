import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $atumShellEnabled } from '@/store/atum-shell'
import { $activeProfile, $profiles } from '@/store/profile'

/**
 * Settings revamp slice 3, the separate Hermes renderer: archived chats are an everyday destination and restore from there,
 * a profile's own page names that profile, and a deep link to an editor this renderer lacks says so by name.
 */

vi.mock('./config-settings', () => ({ ConfigSettings: () => <div>Config section content</div> }))

const hermes = vi.hoisted(() => ({
  listAllProfileSessions: vi.fn(),
  setSessionArchived: vi.fn(async () => undefined),
  deleteSession: vi.fn(async () => undefined)
}))

vi.mock('@/hermes', async importOriginal => ({ ...(await importOriginal<Record<string, unknown>>()), ...hermes }))

import { SettingsView } from './index'

const archived = {
  id: 'session-friday',
  title: 'Friday update',
  preview: 'Use the weekly format',
  message_count: 4,
  profile: 'work',
  archived: true,
  cwd: null
}

function renderSettings(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <SettingsView onClose={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  $atumShellEnabled.set(true)
  hermes.listAllProfileSessions.mockResolvedValue({ sessions: [archived], total: 1 })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  $profiles.set([])
  $activeProfile.set('default')
  $atumShellEnabled.set(true)
})

describe('Archived chats', () => {
  it('is in the everyday navigation and opens without unfolding Advanced', async () => {
    renderSettings('/settings')

    fireEvent.click(screen.getByRole('button', { name: /archived chats/iu }))

    expect(await screen.findByText('Friday update')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Model' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Advanced' }).getAttribute('aria-current')).not.toBe('page')
  })

  it('restores an archived chat from its old deep link', async () => {
    renderSettings('/settings?tab=sessions')

    fireEvent.click(await screen.findByRole('button', { name: 'Unarchive' }))

    await waitFor(() => expect(hermes.setSessionArchived).toHaveBeenCalledWith('session-friday', false, 'work'))
    await waitFor(() => expect(screen.queryByText('Friday update')).toBeNull())
    expect(hermes.deleteSession).not.toHaveBeenCalled()
  })
})

describe('a profile’s own pages', () => {
  it('names the profile before a config section once there are two profiles', () => {
    $profiles.set([{ name: 'default' }, { name: 'work' }] as never)
    $activeProfile.set('work')
    renderSettings('/settings?tab=config:model')

    expect(screen.getByText('Config section content')).toBeTruthy()
    expect(screen.getByText('For the work profile')).toBeTruthy()
  })

  it('leaves renderer-wide and all-profile pages unscoped, and a single profile unlabeled', () => {
    $profiles.set([{ name: 'default' }, { name: 'work' }] as never)
    $activeProfile.set('work')
    const appearance = renderSettings('/settings?tab=config:appearance')
    expect(window.document.querySelector('[data-settings-profile-scope]')).toBeNull()
    appearance.unmount()

    const sessions = renderSettings('/settings?tab=sessions')
    expect(window.document.querySelector('[data-settings-profile-scope]')).toBeNull()
    sessions.unmount()

    $profiles.set([{ name: 'default' }] as never)
    renderSettings('/settings?tab=config:model')
    expect(window.document.querySelector('[data-settings-profile-scope]')).toBeNull()
  })
})

describe('an editor this renderer does not have', () => {
  it('says so by name instead of passing the default page off as the destination, and leads back', () => {
    renderSettings('/settings?tab=config:retired-editor')

    expect(screen.getByRole('status').textContent).toContain('This setting isn’t here')
    expect(screen.queryByText('Personalize how Atum looks and reads on this computer.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))

    expect(screen.queryByText('This setting isn’t here')).toBeNull()
    expect(screen.getByText('Personalize how Atum looks and reads on this computer.')).toBeTruthy()
  })

  it('still sends the old MCP tab to Capabilities, not to the unavailable state', () => {
    renderSettings('/settings?tab=mcp')

    expect(screen.queryByText('This setting isn’t here')).toBeNull()
  })
})
