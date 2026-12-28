import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixCompanyBridge } from '../../../shared/matrix-company'

import { ChannelVisibilityDialog } from './channel-visibility-dialog'
import { ConversationDialog } from './conversation-dialog'
import { conversationAddPeople } from './conversations-store'
import type { MutationOutcome, TeamSpaceMutate } from './outcome'
import type { CompanyChannelView, CompanyConversationView } from './views'

const COMPANY = '10000000-0000-4000-8000-00000000000a'
const GROUP = '18000000-0000-4000-8000-00000000000a'
const ME = 'M'.repeat(43)
const LAN = 'L'.repeat(43)
const BAO = 'B'.repeat(43)
const HA = 'H'.repeat(43)

afterEach(cleanup)

const wrap = (node: ReactNode) => render(<I18nProvider configClient={null} initialLocale="en">{node}</I18nProvider>)

const group: CompanyConversationView = {
  id: GROUP, companyId: COMPANY, kind: 'group_dm', state: 'active', hidden: false, conversationGeneration: 4,
  room: { state: 'ready', roomId: '!group:test' },
  participants: [ME, LAN, BAO].map(memberRef => ({ memberRef, handle: null, displayName: memberRef.slice(0, 1) }))
}

describe('Add people to a group DM converts it in place (Wave 1)', () => {
  it('is offered for a group only where the Shell advertises conversion; a DM still widens into a new group', () => {
    expect(conversationAddPeople(group, { groupDmConversion: true })).toBe('convert')
    expect(conversationAddPeople(group, {})).toBeUndefined()
    expect(conversationAddPeople({ ...group, kind: 'dm' }, {})).toBe('expand')
    expect(conversationAddPeople({ ...group, state: 'read_only' }, { groupDmConversion: true })).toBeUndefined()
  })

  it('warns about earlier messages, adds one person with a channel name, and opens the same room as a channel', async () => {
    const outcome: MutationOutcome = {
      ok: true, value: { schemaVersion: 1, channelId: GROUP, roomId: '!group:test', channelGeneration: 2, replayed: false }
    }

    const mutate = vi.fn<TeamSpaceMutate>(async () => outcome)
    const onConverted = vi.fn()
    const still = () => true

    wrap(
      <ConversationDialog
        begin={() => still}
        companyId={COMPANY}
        mode={{ kind: 'convert', conversation: group }}
        mutate={mutate}
        onClose={vi.fn()}
        onConverted={onConverted}
        onOpened={vi.fn()}
        open
        people={[{ memberRef: HA, name: 'Ha' }, { memberRef: LAN, name: 'Lan' }, { memberRef: 'Q'.repeat(43), name: 'Quan' }]}
        selfMemberRef={ME}
      />
    )

    expect(screen.getByText(/will be able to read earlier messages and files/u)).toBeTruthy()
    const confirm = screen.getByRole('button', { name: 'Add and make a channel' }) as HTMLButtonElement

    // People already in the group are not offered; one person at a time, and a name is required.
    expect(screen.queryByRole('radio', { name: 'Lan' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Quan' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Ha' }))
    expect(confirm.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Channel name' }), { target: { value: '  Launch  ' } })
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)

    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(GROUP, still))
    expect(mutate).toHaveBeenCalledExactlyOnceWith({
      action: 'conversation-convert', companyId: COMPANY, conversationId: GROUP, sourceRoomId: '!group:test',
      requestId: expect.any(String), expectedConversationGeneration: 4, displayName: 'Launch', memberRef: HA
    })
  })
})

const channel = (visibility: 'public' | 'private'): CompanyChannelView => ({
  id: GROUP, companyId: COMPANY, displayName: 'Plans', visibility, state: 'active', topic: '', purpose: '',
  room: { state: 'ready', roomId: '!plans:test' }, projectId: null, channelGeneration: 3, wire: '1.4', actions: [],
  admission: undefined, memberCount: 2, ownerMemberRef: ME, authorityGeneration: 1
} as unknown as CompanyChannelView)

function bridge(visibility: 'public' | 'private', warns: boolean): MatrixCompanyBridge {
  return {
    pending: async () => ({ ok: true as const, request: null }),
    request: vi.fn(async () => ({
      ok: true as const,
      value: {
        schemaVersion: 5,
        channel: { id: GROUP, companyId: COMPANY, visibility, channelGeneration: 9 },
        ...(warns ? { publishExposesPriorHistory: true } : {})
      }
    }))
  } as unknown as MatrixCompanyBridge
}

describe('Convert a channel between public and private (Wave 1)', () => {
  it('shows the prior-history warning before publishing and sends the fresh generation', async () => {
    const mutate = vi.fn<TeamSpaceMutate>(async () => ({ ok: true, value: {
      schemaVersion: 1, channelId: GROUP, visibility: 'public', channelGeneration: 10, metadataRevision: 2, replayed: false
    } } as MutationOutcome))

    const onChanged = vi.fn()

    wrap(<ChannelVisibilityDialog allowed bridge={bridge('private', true)} channel={channel('private')} companyId={COMPANY}
      mutate={mutate} onChanged={onChanged} onClose={vi.fn()} />)

    expect(await screen.findByText(/including ones sent while it was private/u)).toBeTruthy()
    const confirm = await screen.findByRole('button', { name: 'Make public' }) as HTMLButtonElement
    await waitFor(() => expect(confirm.disabled).toBe(false))
    fireEvent.click(confirm)

    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(mutate).toHaveBeenCalledExactlyOnceWith({
      action: 'channel-set-visibility', companyId: COMPANY, channelId: GROUP, requestId: expect.any(String),
      visibility: 'public', expectedChannelGeneration: 9
    })
  })

  it('does not offer publishing where the Shell gives no history warning', async () => {
    const mutate = vi.fn<TeamSpaceMutate>()
    const unwarned = bridge('private', false)
    const bridgeRead = unwarned.request

    wrap(<ChannelVisibilityDialog allowed bridge={unwarned} channel={channel('private')} companyId={COMPANY}
      mutate={mutate} onChanged={vi.fn()} onClose={vi.fn()} />)

    await waitFor(() => expect(bridgeRead).toHaveBeenCalled())
    const confirm = screen.queryByRole('button', { name: 'Make public' }) as HTMLButtonElement | null

    await waitFor(() => expect(confirm === null || confirm.disabled).toBe(true))

    if (confirm) {fireEvent.click(confirm)}
    expect(mutate).not.toHaveBeenCalled()
  })
})
