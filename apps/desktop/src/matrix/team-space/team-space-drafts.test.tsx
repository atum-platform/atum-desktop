import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  CHANNEL_IDS,
  channelRoom,
  platform,
  renderTeamSpace,
  resetTeamSpace,
  TestResizeObserver
} from './test-support'

beforeAll(() => vi.stubGlobal('ResizeObserver', TestResizeObserver))

afterEach(() => {
  cleanup()
  resetTeamSpace()
})

const roomId = '!general:atum.example'
const roomDraft = { room_id: roomId, text: 'Ship the launch plan', updated_at: 200 }
const threadDraft = { room_id: roomId, thread_root_id: '$root', text: 'Tuesday works', updated_at: 300 }
const lostDraft = { room_id: '!lost:atum.example', text: 'private words', updated_at: 400 }

describe('Team Space Drafts', () => {
  it('lists only current authorized room/thread drafts and opens through the membership fence', async () => {
    const onOpenCompanyDraft = vi.fn(async () => {})

    renderTeamSpace(platform(), {
      drafts: { records: [lostDraft, threadDraft, roomDraft], writable: true },
      onOpenCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general')]
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Drafts' }))
    const view = await screen.findByRole('region', { name: 'Drafts' })

    expect(within(view).getByText('Tuesday works')).toBeTruthy()
    expect(within(view).getByText('Ship the launch plan')).toBeTruthy()
    expect(within(view).queryByText('private words')).toBeNull()
    expect(within(view).getByText('Thread draft')).toBeTruthy()
    expect(within(view).getByText('Message draft')).toBeTruthy()

    fireEvent.click(within(view).getByRole('button', { name: /Tuesday works/ }))
    await waitFor(() => expect(onOpenCompanyDraft).toHaveBeenCalledWith(threadDraft, expect.any(Function)))
  })

  it('keeps the channel composer mounted behind the Drafts return path', async () => {
    renderTeamSpace(platform(), {
      channelContent: <input aria-label="Channel composer" defaultValue="half-written" />,
      drafts: { records: [roomDraft], writable: true },
      rooms: [channelRoom(CHANNEL_IDS.general, 'general')]
    })

    const composer = await screen.findByRole('textbox', { name: 'Channel composer' }) as HTMLInputElement
    fireEvent.change(composer, { target: { value: 'keep this local selection' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Drafts' }))
    await screen.findByRole('region', { name: 'Drafts' })

    expect(composer.isConnected).toBe(true)
    expect(composer.value).toBe('keep this local selection')
  })

  it('hides a draft as soon as current Matrix membership is lost, and keeps it while the directory still names the room', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})

    renderTeamSpace(platform(), {
      drafts: { records: [roomDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general', { membership: 'leave' })]
    })

    await screen.findByRole('button', { name: 'Open # general' })
    expect(screen.queryByRole('button', { name: 'Drafts' })).toBeNull()
    await flush()
    // Nothing deletes it: a leave only hides it.
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })
})

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
const privateRoom = () => channelRoom(CHANNEL_IDS.leadership, 'leadership')
const privateDraft = { room_id: '!leadership:atum.example', text: 'only the leads', updated_at: 500 }
const leadership = { id: CHANNEL_IDS.leadership, name: 'leadership', visibility: 'private' as const }
const general = { id: CHANNEL_IDS.general, name: 'general', systemKey: 'default' as const }

describe('a synced draft is never deleted automatically (review round 4)', () => {
  it('hides it, and deletes nothing, when the current 1.4 directory no longer names the room; it returns with the room', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})
    const source = platform({ channels: [general] })

    renderTeamSpace(source, {
      drafts: { records: [privateDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), privateRoom()]
    })

    await screen.findByRole('button', { name: 'Open # general' })
    expect(screen.queryByRole('button', { name: 'Drafts' })).toBeNull()
    await flush()
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()

    // Admitted again: the same draft is there to finish.
    source.state.channels = [...source.state.channels, ...platform({ channels: [leadership] }).state.channels]
    act(() => { window.dispatchEvent(new Event('focus')) })
    fireEvent.click(await screen.findByRole('button', { name: 'Drafts' }))
    expect(within(await screen.findByRole('region', { name: 'Drafts' })).getByText('only the leads')).toBeTruthy()
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })

  it('keeps it while the directory read failed: stale rows are pending, not a withdrawal', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})
    const source = platform({ channels: [general, leadership] })

    renderTeamSpace(source, {
      drafts: { records: [privateDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), privateRoom()]
    })

    await screen.findByRole('button', { name: 'Open # leadership · Private channel' })
    source.state.mutations['admitted-channels'] = () => ({ ok: false, error: 'unavailable' })
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(screen.queryByRole('button', { name: /leadership/ })).toBeNull())
    // Hidden from every surface while pending...
    expect(screen.queryByRole('button', { name: 'Drafts' })).toBeNull()
    await flush()
    // ...but never deleted.
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })

  it('keeps it while the directory row is still preparing', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})

    renderTeamSpace(platform({ channels: [general, { ...leadership, ready: false }] }), {
      drafts: { records: [privateDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), privateRoom()]
    })

    await screen.findByRole('button', { name: 'Open # general' })
    await flush()
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })

  it('keeps it when this window does not hold the room yet (startup, incomplete sync)', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})

    renderTeamSpace(platform({ channels: [general] }), {
      drafts: { records: [privateDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general')]
    })

    await screen.findByRole('button', { name: 'Open # general' })
    await flush()
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })

  it('keeps it on a 1.1 directory, which does not cover private channels', async () => {
    const onPurgeCompanyDraft = vi.fn(async () => {})

    renderTeamSpace(platform({ discovery: 'inactive', channels: [general] }), {
      drafts: { records: [privateDraft], writable: true },
      onPurgeCompanyDraft,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), privateRoom()]
    })

    await screen.findByRole('button', { name: 'Open # general' })
    await flush()
    expect(onPurgeCompanyDraft).not.toHaveBeenCalled()
  })
})
