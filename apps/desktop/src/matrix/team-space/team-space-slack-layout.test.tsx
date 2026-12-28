import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type { MatrixCompanyBridge } from '../../../shared/matrix-company'
import {
  MATRIX_COMPANY_CHANNEL_TYPE,
  MATRIX_COMPANY_CONVERSATION_TYPE,
  teamSpaceMentionTint,
  teamSpacePresentation
} from '../../../shared/matrix-company-channel-room'
import { MATRIX_NOTES_SELF_ROOM_TYPE, type MatrixNotesSelfScopeSnapshot } from '../../../shared/matrix-notes-self'
import { MatrixApp } from '../app'
import { matrixAgo } from '../message-time'
import {
  playgroundCompanyDesktopAdapter,
  playgroundPrivateCosRoom,
  withPlaygroundPrivateCos
} from '../playground/company-ai-fixtures'
import { TEAM_COMPANY_ID, TEAM_COS_USER_ID } from '../playground/team-space-fixtures'
import { setMatrixRightPanel } from '../right-panel'

import {
  TeamSpaceDayDivider,
  teamSpaceDayLabel,
  teamSpaceFirstUnreadMessageId,
  teamSpaceNewDay,
  TeamSpaceNewMessagesDivider
} from './message-parts'
import {
  CHANNEL_IDS,
  channelRoom,
  CONVERSATION_IDS,
  conversationRoom,
  platform,
  renderTeamSpace,
  resetTeamSpace,
  type ScriptedConversation,
  TestResizeObserver
} from './test-support'
import { TeamSpaceThreadSummary } from './thread-summary'

vi.stubGlobal('ResizeObserver', TestResizeObserver)

beforeEach(() => resetTeamSpace())
afterEach(cleanup)

const general = { id: CHANNEL_IDS.general, name: 'general', systemKey: 'default' as const, actions: ['update_metadata' as const] }
const withBao: ScriptedConversation = { id: CONVERSATION_IDS.dm, others: ['admin'] }
const withBaoAndLan: ScriptedConversation = { id: CONVERSATION_IDS.group, others: ['admin', 'member'] }

const channelsSection = () => window.document.querySelector('[data-matrix-company-channels]') as HTMLElement
const conversationsSection = () => window.document.querySelector('[data-matrix-company-conversations]') as HTMLElement

const conversationsReady = async () => {
  await waitFor(() => expect(conversationsSection()).toBeTruthy())

  return conversationsSection()
}

describe('Team Space’s Slack sidebar', () => {
  // Layout r2 (owner 2026-11-24): the company switcher is the left panel's foot; the search row leads.
  it('pins the company switcher in the foot and a kit search field that filters channels and conversations', async () => {
    const source = platform({ channels: [general] })
    source.bridge.search = vi.fn()
    source.bridge.open = vi.fn()
    renderTeamSpace(source, { onOpenSearchResult: vi.fn(async () => {}), rooms: [channelRoom(general.id, 'general')],
      searchEnabled: true })

    await screen.findByRole('button', { name: 'Open # general' })
    const foot = window.document.querySelector('[data-team-space-foot]') as HTMLElement
    expect(within(foot).getByRole('heading', { name: 'Atum Studio' })).toBeTruthy()
    expect(window.document.querySelector('[data-team-space-sidebar-header]')).toBeNull()
    const search = screen.getByRole('textbox', { name: 'Search Atum Studio' })
    expect(search.closest('.ak-field--search')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(screen.queryByRole('button', { name: 'Open # general' })).toBeNull()
    fireEvent.change(search, { target: { value: 'general' } })
    expect(screen.getByRole('button', { name: 'Open # general' })).toBeTruthy()
    // Release B does not explain the default encryption state in the sidebar,
    // and nothing anywhere in the layout renders the default-state notice.
    expect(window.document.querySelector('[data-matrix-company-sidebar] [data-matrix-company-not-encrypted]')).toBeNull()
    expect(window.document.querySelector('[data-matrix-company-not-encrypted]')).toBeNull()
  })

  it('does not invent a direct-message placeholder for the channel Chief of Staff', async () => {
    const source = platform({ conversationsOn: false })
    renderTeamSpace(source)

    await screen.findByRole('button', { name: 'Open # general' })
    expect(screen.queryByRole('button', { name: 'Atum Studio Assistant' })).toBeNull()
    expect(window.document.querySelector('[data-matrix-company-bot-placeholder]')).toBeNull()
  })

  it('never creates a default channel client-side', async () => {
    const source = platform({ channels: [general] })
    renderTeamSpace(source, { ensureDefaultChannels: true, rooms: [channelRoom(general.id, 'general')] })

    await screen.findByRole('button', { name: 'Open # general' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(source.calls('channel-command').filter(call =>
      call.action === 'channel-command' && call.command.operation === 'create')).toHaveLength(0)
  })

  it('puts the add control in the Channels header and offers to create or browse', async () => {
    const source = platform({ channels: [general] })
    renderTeamSpace(source, { rooms: [channelRoom(general.id, 'general')] })

    await screen.findByRole('button', { name: 'Open # general' })
    expect(channelsSection().querySelector('[data-team-space-sidebar-add-row]')).toBeNull()
    const add = within(channelsSection()).getByRole('button', { name: 'Add channels' })
    expect(add.closest('[data-team-space-section-action]')).toBeTruthy()

    fireEvent.keyDown(add, { key: 'Enter' })
    expect((await screen.findAllByRole('menuitem')).map(item => item.textContent)).toEqual(['Create a channel', 'Browse channels'])
  })

  it('shows a DM’s person as a face and a group as overlapping faces', async () => {
    const source = platform({ conversationsOn: true, conversations: [withBao, withBaoAndLan] })
    renderTeamSpace(source, { rooms: [withBao, withBaoAndLan].map(item => conversationRoom(item.id)) })

    await within(await conversationsReady()).findByRole('button', { name: 'Open conversation with Bảo' })
    const [dm, group] = [...conversationsSection().querySelectorAll('[data-matrix-company-conversation-row]')]
    expect(dm!.querySelector('.atum-avatar')?.textContent).toBe('B')
    expect([...group!.querySelectorAll('[data-conversation-group-avatar] .atum-avatar')].map(face => face.textContent)).toEqual([
      'B',
      'L'
    ])
  })

  it('pins Add people in the sidebar footer for someone who may invite, and it opens the invite', async () => {
    const source = platform({ conversationsOn: true, conversations: [withBao] })
    renderTeamSpace(source, { rooms: [conversationRoom(withBao.id)] })

    await conversationsReady()
    expect(within(conversationsSection()).queryByRole('button', { name: 'Add people' })).toBeNull()
    const add = within(window.document.querySelector('[data-team-space-foot]') as HTMLElement).getByRole('button', { name: 'Add people' })
    expect(add.hasAttribute('data-team-space-invite-teammates')).toBe(true)
    fireEvent.click(add)
    expect(await screen.findByRole('dialog', { name: /^Add people to / })).toBeTruthy()
  })

  it('offers no pinned invite control to a member who may not invite', async () => {
    const source = platform({ viewer: 'member', conversationsOn: true, conversations: [withBao] })
    renderTeamSpace(source, { rooms: [conversationRoom(withBao.id)] })

    await within(await conversationsReady()).findByRole('button', { name: /Open conversation with/ })
    expect(screen.queryByRole('button', { name: 'Add people' })).toBeNull()
  })
})

describe('Team Space’s day lines', () => {
  const at = (day: number, hour: number) => new Date(2026, 9, day, hour).getTime()

  it('starts a day line where the calendar day changes, and on the first message', () => {
    expect(teamSpaceNewDay(undefined, at(25, 9))).toBe(true)
    expect(teamSpaceNewDay(at(25, 1), at(25, 23))).toBe(false)
    expect(teamSpaceNewDay(at(24, 23), at(25, 0))).toBe(true)
  })

  it('says Today and Yesterday in words, and an older day by its date', () => {
    const now = at(26, 10)
    expect(teamSpaceDayLabel(at(26, 8), 'en', now)).toBe('Today')
    expect(teamSpaceDayLabel(at(25, 8), 'en', now)).toBe('Yesterday')
    expect(teamSpaceDayLabel(at(26, 8), 'vi', now)).toBe('Hôm nay')
    expect(teamSpaceDayLabel(at(20, 8), 'en', now)).toBe('Tuesday, October 20')
  })
})

describe('Team Space’s thread line (Slack, owner 2026-11-03)', () => {
  const faces = [
    { id: '@cos:test', name: 'Chief of Staff', companyAIPrincipal: '00000000-0000-4000-8000-de1333e5ebbe' },
    { id: '@linh:test', name: 'Linh' }
  ]

  const renderThreadLine = (
    lastReplyAt: number | undefined,
    { locale = 'en', unread = true, onOpen = () => {}, lineFaces = faces }:
      { locale?: string; unread?: boolean; onOpen?: () => void; lineFaces?: typeof faces } = {}
  ) =>
    render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <TeamSpaceThreadSummary
          faces={lineFaces}
          lastReplyAt={lastReplyAt}
          messageId="$root"
          onOpen={onOpen}
          replyCount={2}
          unread={unread}
        />
      </I18nProvider>
    )

  it('reads faces, the count, then when the last reply came, as one button that opens the thread', () => {
    const open = vi.fn()
    renderThreadLine(Date.now() - 3 * 60_000, { onOpen: open })

    const line = screen.getByRole('button', { name: '2 replies, Unread, Last reply 3 minutes ago' })

    const order = [...line.querySelectorAll('[data-thread-summary-faces], [data-thread-summary-count], [data-team-space-last-reply]')]
      .map(element => (element.hasAttribute('data-thread-summary-faces') ? 'faces' : element.textContent?.trim()))

    expect(order).toEqual(['faces', '2 replies', 'Last reply 3 minutes ago'])
    // Round faces (people and assistants are circles), presence dots hidden at this size.
    expect(line.querySelectorAll('[data-thread-summary-faces] .ak-avatar, [data-thread-summary-faces] .atum-avatar').length)
      .toBeGreaterThanOrEqual(2)
    expect(line.querySelector('[data-team-space-thread-unread]')).toBeTruthy()
    // Slack swaps in "View thread" on hover; it is in the line, shown by the hover style only.
    expect(line.querySelector('[data-team-space-view-thread]')?.className).toContain('hidden')
    expect(line.querySelector('[data-team-space-view-thread]')?.className).toContain('group-hover/thread-line:inline')

    fireEvent.click(line)
    expect(open).toHaveBeenCalledOnce()
  })

  it('caps the faces at five repliers and drops the dot once read', () => {
    renderThreadLine(Date.now() - 2 * 3_600_000, {
      unread: false,
      lineFaces: Array.from({ length: 7 }, (_, index) => ({ id: `@p${index}:test`, name: `P${index}` })) as typeof faces
    })

    const line = screen.getByRole('button')
    expect(line.querySelectorAll('[data-thread-summary-faces] [data-person-avatar]')).toHaveLength(5)
    expect(line.querySelector('[data-team-space-thread-unread]')).toBeNull()
    expect(line.querySelector('[data-team-space-last-reply]')?.textContent).toBe('Last reply 2 hours ago')
  })

  it('says the last reply in the reader’s language and moves on with the clock', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })

    try {
      renderThreadLine(Date.now() - 60_000, { locale: 'vi' })
      expect(screen.getByRole('button').querySelector('[data-team-space-last-reply]')?.textContent)
        .toBe('Trả lời gần nhất 1 phút trước')
      expect(screen.getByRole('button').querySelector('[data-thread-summary-count]')?.textContent).toBe('2 câu trả lời')

      act(() => void vi.advanceTimersByTime(5 * 60_000))
      expect(screen.getByRole('button').querySelector('[data-team-space-last-reply]')?.textContent)
        .toBe('Trả lời gần nhất 6 phút trước')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows "View thread" in place of a time it cannot know', () => {
    renderThreadLine(undefined, { unread: false })

    const line = screen.getByRole('button', { name: '2 replies' })
    expect(line.querySelector('[data-team-space-last-reply]')).toBeNull()
    expect(line.querySelector('[data-team-space-view-thread]')?.className).not.toMatch(/(^| )hidden( |$)/u)
  })
})

describe('the thread line’s “ago”', () => {
  const now = Date.UTC(2026, 10, 3, 13, 38)

  it('never says now or the future, and reaches days, months and years', () => {
    expect(matrixAgo(now + 30_000, 'en', now)).toBe('1 minute ago')
    expect(matrixAgo(now - 59 * 60_000, 'en', now)).toBe('59 minutes ago')
    expect(matrixAgo(now - 3 * 3_600_000, 'en', now)).toBe('3 hours ago')
    expect(matrixAgo(now - 26 * 3_600_000, 'en', now)).toBe('yesterday')
    expect(matrixAgo(now - 40 * 86_400_000, 'en', now)).toBe('last month')
    expect(matrixAgo(now - 100 * 86_400_000, 'en', now)).toBe('3 months ago')
    expect(matrixAgo(now - 800 * 86_400_000, 'en', now)).toBe('2 years ago')
  })
})

describe('Team Space unread boundary', () => {
  const message = (id: string, own = false) => ({
    id,
    sender: own ? '@me:test' : '@other:test',
    body: id,
    timestamp: 1,
    own,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false
  })

  it('places the divider before the first loaded received message covered by the unread count', () => {
    expect(teamSpaceFirstUnreadMessageId([
      message('$old'),
      message('$mine', true),
      message('$first'),
      message('$latest')
    ], 2)).toBe('$first')
    expect(teamSpaceFirstUnreadMessageId([message('$old')], 0)).toBeUndefined()
  })

  it('renders the localized divider as the jump-to-first-unread action', () => {
    const jump = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale="vi">
        <TeamSpaceNewMessagesDivider onJump={jump} />
      </I18nProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Tin nhắn mới' }))
    expect(jump).toHaveBeenCalledOnce()
  })

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // ("New messages" over "Today"), then two pills side by side (owner 2026-11-18). Now one line
  // with one pill: the unread marker, the day kept in the line's accessible name.
  it('shows only the unread pill when the first unread message starts the day', () => {
    const jump = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <TeamSpaceDayDivider onJumpToNew={jump} timestamp={Date.now()} />
      </I18nProvider>
    )

    const separators = screen.getAllByRole('separator')
    expect(separators).toHaveLength(1)
    const line = separators[0]
    expect(line.classList.contains('justify-center')).toBe(true)
    expect(line.hasAttribute('data-divider-emphasis')).toBe(true)
    expect(line.getAttribute('aria-label')).toBe('Today, New messages')
    const pills = line.querySelectorAll(':scope > .atum-divider-pill')
    expect(pills).toHaveLength(1)
    expect(pills[0].textContent).toBe('New messages')
    expect(screen.queryByText('Today')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'New messages' }))
    expect(jump).toHaveBeenCalledOnce()
  })

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // shape (a hairline, a centred pill), with its own emphasis; both take their colours from the
  // shared divider styles, so a chat's look can retint them.
  it.each([true, false])('centres the unread pill like the day pill (flat: %s)', flat => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <TeamSpaceDayDivider flat={flat} timestamp={Date.now()} />
        <TeamSpaceNewMessagesDivider flat={flat} onJump={() => {}} />
      </I18nProvider>
    )

    const day = window.document.querySelector<HTMLElement>('[data-team-space-day]')!
    const unread = window.document.querySelector<HTMLElement>('[data-team-space-new-messages]')!

    for (const divider of [day, unread]) {
      expect(divider.classList.contains('atum-divider')).toBe(true)
      expect(divider.classList.contains('justify-center')).toBe(true)
      expect(divider.querySelector(':scope > .atum-divider-line')).toBeTruthy()
      const pill = divider.querySelector<HTMLElement>(':scope > .atum-divider-pill')!
      expect(pill.className).not.toContain('ms-auto')
      expect([...pill.classList].some(name => name.startsWith('bg-') || name.startsWith('text-('))).toBe(false)
    }

    expect(screen.getByRole('button', { name: 'New messages' }).classList.contains('atum-divider-pill')).toBe(true)
    expect(unread.hasAttribute('data-divider-emphasis')).toBe(true)
    expect(day.hasAttribute('data-divider-emphasis')).toBe(false)
  })
})

// D1 (REQ-TEAMSPACE-SLACK-UX-NAMED-BOT-01 §3.1–3.2): one presentation predicate opts rows and container into Slack's
// layout for channels, company conversations, the bot DM and the company "You" notes. Personal Chats stay as they are.
describe('Team Space’s Slack layout reaches the bot DM and the company “You” notes', () => {
  const OWNER = '@owner:test'
  const LINH = '@linh:test'
  const CHANNEL = '00000000-0000-4000-8000-676a3a34ff0f'
  const DAY = new Date(2026, 11, 9, 10).getTime()
  const scope = (roomId?: string): MatrixNotesSelfScopeSnapshot => ({
    state: roomId ? 'ready' : 'uncreated',
    ...(roomId ? { roomId } : {}),
    duplicates: [],
    quarantinedRoomIds: [],
    retiredRoomIds: [],
    pointerWritable: true
  })

  const message = (id: string, over: Partial<MatrixMessage> = {}): MatrixMessage => ({
    id, sender: LINH, body: `Body ${id}`, timestamp: DAY, own: false, encrypted: false, decryptionFailed: false,
    pending: false, failed: false, attachment: false, ...over
  })

  const mentionsMe = { mentions: { userIds: [OWNER], room: false } }

  function companies(): MatrixCompanyBridge {
    const company = { id: TEAM_COMPANY_ID, displayName: 'Alpha', role: 'admin' as const, authorityGeneration: 1 }

    return {
      pending: vi.fn(async () => ({ ok: true as const, request: null })),
      request: vi.fn(async input => input.action === 'list'
        ? { ok: true as const, value: { schemaVersion: 1 as const, companies: [company], invitations: [] } }
        : input.action === 'read'
          ? { ok: true as const, value: { schemaVersion: 1 as const, company, members: [], projects: [] } }
          : input.action === 'list-channels'
            ? { ok: true as const, value: { schemaVersion: 1 as const, channels: [{
                schemaVersion: 1 as const,
                channel: {
                  id: CHANNEL, companyId: company.id, displayName: 'launch', visibility: 'company' as const,
                  state: 'active' as const, projectId: null, authorityGeneration: 1, channelGeneration: 1
                },
                memberPrincipals: [],
                room: { state: 'ready' as const, roomId: '!launch:test' }
              }] } }
            : { ok: false as const, error: 'missing' as const })
    }
  }

  /** The whole window, as app.test.tsx mounts it: the layout opt-in lives in the chat view, not in a part. */
  async function mount(state: Partial<MatrixSnapshot>, { companyDesktop, width }: { companyDesktop?: unknown; width: number }) {
    vi.stubGlobal('innerWidth', width)
    vi.spyOn(window.document, 'hasFocus').mockReturnValue(true)
    let listener: ((state: MatrixSnapshot) => void) | undefined
    const none = vi.fn(async () => {})

    const project = (value: MatrixSnapshot): MatrixSnapshot => value.identity
      ? {
          ...value,
          agentRoster: { state: 'ready', since: 0 },
          displayPreferences: {
            appearance: { value: 'system', writable: true },
            textSize: { value: 100, writable: true },
            language: { value: 'en', writable: true }
          }
        }
      : value

    window.atumMatrix = {
      companies: companies(),
      companyDesktop,
      windowFacts: vi.fn(async () => ({ platform: 'darwin', isFullscreen: false, windowButtonPosition: { x: 12, y: 13 }, overlayWidth: 0 })),
      subscribeWindow: vi.fn(() => vi.fn()),
      setWindowMode: none,
      setWindowAppearance: none,
      snapshot: async () => signedOut,
      signIn: none,
      cancelSignIn: none,
      signOut: none,
      retry: none,
      betaFeatures: vi.fn(async () => true),
      readDomain: vi.fn(async () => ({ issuer: 'https://id.test/', subject: 'alice', principal: 'principal' })),
      enrollment: vi.fn(async () => ({ state: 'absent' as const, identity: null })),
      command: vi.fn(async () => null),
      openLink: none,
      subscribe: (fn: (state: MatrixSnapshot) => void) => {
        listener = fn

        return vi.fn()
      }
    } as unknown as MatrixUiBridge

    const view = render(<MatrixApp cloudOnly />)
    await screen.findByRole('button', { name: /Google/ })
    act(() => listener?.(project({
      ...signedOut,
      state: 'ready',
      identity: { userId: OWNER, deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      members: [
        { userId: OWNER, name: 'Minh', membership: 'join', canRemove: false },
        { userId: LINH, name: 'Linh', membership: 'join', canRemove: false }
      ],
      ...state
    } as MatrixSnapshot)))

    const row = async (id: string) => waitFor(() => {
      const found = [...view.container.querySelectorAll<HTMLElement>('[data-matrix-message-id]')]
        .find(element => element.dataset.matrixMessageId === id)
      expect(found).toBeTruthy()

      return found!
    })

    return { view, row }
  }

  const signedOut: MatrixSnapshot = { state: 'signed_out', identity: null, rooms: [], roomId: null, messages: [], error: null }

  /** What the Slack container promises at every width: no narrow column, no right-hand bubble, a pane-wide box. */
  const SLACK_CSS = readFileSync(resolve(process.cwd(), 'src/matrix/team-space/slack-layout.css'), 'utf8').replace(/\s+/gu, ' ')

  beforeEach(() => {
    window.localStorage.setItem('io.atum.desktop.language', 'en')
    window.localStorage.setItem('io.atum.welcome.played', '1')
    setMatrixRightPanel('chat', false)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal('innerWidth', 1024)
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  /** Slack's grammar in one room: the opt-in container, flat own rows, hoisted dividers and the pane-wide box. */
  async function expectSlackRoom(
    rendered: Awaited<ReturnType<typeof mount>>,
    { own, other, tinted }: { own: string; other: string; tinted: boolean }
  ) {
    const ownRow = await rendered.row(own)
    const container = ownRow.closest<HTMLElement>('[data-team-space-layout]')
    expect(container).toBeTruthy()
    // The box is the container's, so slack-layout.css sizes it to the pane less Slack's 20px gutters.
    await waitFor(() => expect(container!.querySelector('[data-slot="composer-root"]')).toBeTruthy())

    // Own = others: one flat column, 60px start gutter and 20px end gutter, header and body on the same edge.
    for (const row of [ownRow, await rendered.row(other)]) {
      expect(row.className).toContain('ps-[3.75rem]')
      expect(row.className).toContain('pe-5')
      expect(row.className).toContain('items-stretch')
      expect(row.className).not.toContain('items-end')
      expect(row.querySelector('[data-matrix-bubble-column]')).toBeNull()
      expect(row.querySelector('.flex-row-reverse')).toBeNull()
      // A row's options are one bare "…" at its end, level with its first line: never a floating bar.
      expect(row.querySelector('[data-matrix-message-toolbar]')).toBeNull()
    }

    const more = ownRow.querySelector<HTMLElement>('[data-matrix-message-more]')!
    expect(more.dataset.matrixMessageMore).toBe('start')
    expect(more.previousElementSibling!.className).toContain('flex-1')
    expect(within(more).getAllByRole('button')).toHaveLength(1)

    expect(ownRow.querySelector('[data-team-space-sender]')?.textContent).toContain('Minh')

    // Every day or unread line is its own full-bleed row, never inside a message's hover or mention tint.
    const dividers = [...container!.querySelectorAll<HTMLElement>('[data-team-space-day], [data-team-space-new-messages]')]
    expect(dividers.length).toBeGreaterThan(0)

    for (const divider of dividers) {
      expect(divider.closest('[data-matrix-message-id]')).toBeNull()
      expect(divider.hasAttribute('data-team-space-divider-row')).toBe(true)
      expect(divider.className).toContain('w-full')
      expect(divider.className).not.toContain('-ms-[3.75rem]')
    }

    // The band the stylesheet fills and rounds (slack-layout.css) is this room's dock edge.
    expect(container!.querySelector('[data-matrix-dock-edge]')?.matches('[data-team-space-layout] [data-matrix-dock-edge]')).toBe(true)

    const tints = container!.querySelectorAll('[data-matrix-mentioned]')
    expect(tints.length).toBe(tinted ? 1 : 0)

    return { container: container!, ownRow }
  }

  it('keeps the container rules that make a room Slack-shaped', () => {
    expect(SLACK_CSS).toContain("[data-team-space-layout] [data-slot='aui_thread-content'] { max-width: none; padding-inline: 0;")
    expect(SLACK_CSS).toContain("[data-team-space-layout] [data-slot='aui_user-message-root'] { align-items: stretch; }")
    expect(SLACK_CSS).toContain("[data-team-space-layout] [data-slot='composer-root'] { width: calc(100% - 2.5rem + 10px);")
    expect(SLACK_CSS).toContain('[data-team-space-layout] { --composer-width: 100%;')
    expect(SLACK_CSS).toContain('[data-team-space-layout] [data-matrix-message-id] [data-matrix-message-more] { margin-block-start: -0.1875rem;')
    expect(SLACK_CSS).not.toContain('data-matrix-message-toolbar')
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): beside the open channel overview the main card's
  // lower-right corner was square. The solid dock band ends at the card's edge there, past any rounded clip, so
  // it carries the card's own bottom corners.
  it('rounds the solid dock band to the main card’s bottom corners', () => {
    const rule = SLACK_CSS.slice(SLACK_CSS.indexOf('[data-team-space-layout] [data-matrix-dock-edge] {'))
    const body = rule.slice(0, rule.indexOf('}'))

    expect(body).toContain('background: var(--atum-main-bg, var(--atum-card));')
    expect(body).toContain('border-end-start-radius: var(--atum-r-panel);')
    expect(body).toContain('border-end-end-radius: var(--atum-r-panel);')
  })

  it.each([1440, 900])('draws the verified bot DM as Slack rows at %ipx, with no mention tint in a DM', async width => {
    const room = playgroundPrivateCosRoom(OWNER, DAY)
    const rendered = await mount({
      roomId: room.id,
      rooms: [room],
      members: [
        { userId: OWNER, name: 'Minh', membership: 'join', canRemove: false },
        { userId: TEAM_COS_USER_ID, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: [
        message('$bot', { sender: TEAM_COS_USER_ID, ...mentionsMe }),
        message('$mine', { sender: OWNER, own: true, timestamp: DAY + 60_000 })
      ]
    }, { companyDesktop: withPlaygroundPrivateCos(playgroundCompanyDesktopAdapter()), width })

    await expectSlackRoom(rendered, { own: '$mine', other: '$bot', tinted: false })
  })

  it.each([1440, 900])('draws the company “You” notes as Slack rows at %ipx', async width => {
    const notes: MatrixRoom = {
      id: '!company-notes:test',
      name: 'Spoofable name',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_NOTES_SELF_ROOM_TYPE,
      participants: [{ userId: OWNER, membership: 'join' }]
    }

    const rendered = await mount({
      roomId: notes.id,
      rooms: [notes],
      notesSelf: { ...scope(), companies: { [TEAM_COMPANY_ID]: scope(notes.id) } },
      messages: [
        message('$first', { sender: OWNER, own: true }),
        message('$second', { sender: OWNER, own: true, timestamp: DAY + 86_400_000 })
      ]
    }, { width })

    await expectSlackRoom(rendered, { own: '$second', other: '$first', tinted: false })
  })

  it('gives an unverified bot DM claim the layout only: its content gate still holds', async () => {
    const claim: MatrixRoom = {
      ...playgroundPrivateCosRoom(OWNER, DAY),
      id: '!claim:test',
      companyPrivateCos: undefined,
      companyPrivateCosClaim: true
    }

    // Presentation says Slack for the claim, with no binding behind it.
    expect(teamSpacePresentation(claim, {})).toBe(true)

    const unbound = await mount({
      roomId: claim.id,
      rooms: [claim],
      messages: [message('$claimed', { sender: TEAM_COS_USER_ID, ...mentionsMe })]
    }, { companyDesktop: playgroundCompanyDesktopAdapter(), width: 1440 })

    // …but a claim alone still mounts no transcript: only the platform's current binding admits the room.
    await screen.findByText('launch')
    expect(unbound.view.container.querySelector('[data-matrix-message-id]')).toBeNull()
  })

  it('still tints a mention of you across a channel row, with its day line outside the tint', async () => {
    const channel: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: TEAM_COMPANY_ID, channelId: CHANNEL },
      participants: [{ userId: OWNER, membership: 'join' }, { userId: LINH, membership: 'join' }]
    }

    const rendered = await mount({
      roomId: channel.id,
      rooms: [channel],
      messages: [
        message('$ping', mentionsMe),
        message('$mine', { sender: OWNER, own: true, timestamp: DAY + 60_000 })
      ]
    }, { width: 1440 })

    await expectSlackRoom(rendered, { own: '$mine', other: '$ping', tinted: true })
    const ping = await rendered.row('$ping')
    expect(ping.hasAttribute('data-matrix-mentioned')).toBe(true)
    // Full width: the tint is the row's own background, edge to edge, never a rounded card.
    expect(ping.className).toContain('bg-(--atum-row-hover)')
    expect(ping.className).not.toContain('rounded-')
    // The day line sits right before the tinted row, as its own row.
    expect(ping.previousElementSibling?.hasAttribute('data-team-space-day')).toBe(true)
  })

  it('leaves a Personal chat and the personal “You” notes in the bubble layout', async () => {
    const human: MatrixRoom = { id: '!human:test', name: 'Linh', membership: 'join', encrypted: false, direct: true }
    const rendered = await mount({
      roomId: human.id,
      rooms: [human],
      messages: [
        message('$hi', mentionsMe),
        message('$mine', { sender: OWNER, own: true, timestamp: DAY + 60_000 })
      ]
    }, { width: 1440 })

    const mine = await rendered.row('$mine')
    const hi = await rendered.row('$hi')
    expect(mine.closest('[data-team-space-layout]')).toBeNull()
    expect(rendered.view.container.querySelector('[data-team-space-layout]')).toBeNull()
    // Unchanged bubble grammar: yours on the right, theirs in a 78% column, a mention as a rounded card.
    expect(mine.className).toContain('items-end')
    expect(mine.className).not.toContain('ps-[3.75rem]')
    expect(hi.querySelector('[data-matrix-bubble-column]')?.className).toContain('max-w-[78%]')
    expect(hi.hasAttribute('data-matrix-mentioned')).toBe(true)
    expect(hi.className).toContain('rounded-(--atum-r-card)')
    expect(rendered.view.container.querySelector('[data-team-space-sender]')).toBeNull()
    expect(rendered.view.container.querySelector('[data-team-space-divider-row]')).toBeNull()
  })

  it('decides presentation only from Team Space facts and a verified company notes scope', () => {
    const notesSelf = { ...scope('!personal-notes:test'), companies: { [TEAM_COMPANY_ID]: scope('!company-notes:test') } }
    const typedNotes = { id: '!typed:test', roomType: MATRIX_NOTES_SELF_ROOM_TYPE }

    expect(teamSpacePresentation({ id: '!company-notes:test' }, { notesSelf })).toBe(true)
    expect(teamSpacePresentation({ id: '!personal-notes:test' }, { notesSelf })).toBe(false)
    expect(teamSpacePresentation(typedNotes, { notesSelf })).toBe(false)
    expect(teamSpacePresentation({ id: '!dm:test' }, { notesSelf })).toBe(false)
    expect(teamSpacePresentation({ id: '!claim:test', companyPrivateCosClaim: true }, undefined)).toBe(true)
    expect(teamSpacePresentation({ id: '!c:test', roomType: MATRIX_COMPANY_CONVERSATION_TYPE }, undefined)).toBe(true)

    const joined = (count: number) => Array.from({ length: count }, (_, index) => ({ userId: `@p${index}:test`, membership: 'join' }))
    const conversation = { companyId: TEAM_COMPANY_ID, conversationId: 'c' }
    expect(teamSpaceMentionTint({ companyChannel: { companyId: TEAM_COMPANY_ID, channelId: 'x' } })).toBe(true)
    expect(teamSpaceMentionTint({ companyConversation: conversation, participants: joined(3) })).toBe(true)
    expect(teamSpaceMentionTint({ companyConversation: conversation, participants: joined(2) })).toBe(false)
    expect(teamSpaceMentionTint({ roomType: MATRIX_NOTES_SELF_ROOM_TYPE })).toBe(false)
  })
})
