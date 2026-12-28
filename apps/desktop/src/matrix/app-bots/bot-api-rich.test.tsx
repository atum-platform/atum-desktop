import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixAppMenu, MatrixMessage } from '../../../shared/matrix'
import { matrixMessagePreviewLink } from '../link-previews'

import { authorizedBotApi, authorizedBotApiRich, parseBotApiMessage } from './bot-api'
import { type BotApiRichContext, botApiRichReplyAllowed, MatrixBotApiRich } from './bot-api-rich'

afterEach(cleanup)

// Deliberately an app this client has never heard of: nothing here may depend on which app it is.
const owner = '@owner:chat.example'
const botUser = '@app-zephyr-99:chat.example'
const botId = '33333333-3333-4333-8333-3333333333aa'

const app = {
  app: 'zephyr-99',
  app_id: '00000000-0000-4000-8000-00000000a991',
  app_version_id: '00000000-0000-4000-8000-00000000b991',
  name: { en: 'Zephyr' },
  subtitle: null,
  availability: 'available',
  link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1,
    user_id: botUser,
    handle: 'zephyr_bot',
    display_name: 'Zephyr',
    state: 'active',
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
    open_route_id: 'chat',
    transport_mode: 'bot_api'
  }
} as unknown as AppDescriptor

const v1 = { version: 'io.atum.bot_api/1', bot_id: botId, public_message_id: 42 }

function richBlock(extra: Record<string, unknown> = {}) {
  return { version: 'io.atum.bot_api.rich/1', bot_id: botId, public_message_id: 42, ...extra }
}

function eventContent(rich: Record<string, unknown> = {}, body = 'Summary ready.') {
  return {
    msgtype: 'm.text',
    body,
    format: 'org.matrix.custom.html',
    formatted_body: '<strong>Summary ready.</strong><br><br>v1 fallback tail',
    'io.atum.bot_api': v1,
    'io.atum.bot_api.rich': richBlock(rich)
  }
}

function parse(content: Record<string, unknown>, sender = botUser, richContent: unknown = content) {
  return parseBotApiMessage({
    sender,
    own: false,
    content,
    formattedBody: content.formatted_body,
    richContent
  })
}

function message(content: Record<string, unknown>, overrides: Partial<MatrixMessage> = {}): MatrixMessage {
  return {
    id: '$rich',
    sender: botUser,
    body: content.body as string,
    timestamp: 1,
    own: false,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    botApi: parse(content, overrides.sender ?? botUser),
    ...overrides
  }
}

const dm = {
  direct: true,
  encrypted: false,
  membership: 'join',
  participants: [
    { userId: owner, membership: 'join' },
    { userId: botUser, membership: 'join' }
  ]
}

function context(overrides: Partial<BotApiRichContext> = {}): BotApiRichContext {
  return {
    app,
    messageId: '$rich',
    room: dm,
    ownUserId: owner,
    thread: false,
    latestIncomingId: '$rich',
    composer: { ready: true, resend: vi.fn() },
    openAppRoute: vi.fn(),
    ...overrides
  }
}

const menu = (routes: string[]): MatrixAppMenu =>
  ({
    app,
    routes: routes.map(id => ({ id, label: { en: id, vi: id }, icon: 'books', session: 'required' })),
    actions: []
  }) as unknown as MatrixAppMenu

describe('reading the rich block beside a v1 message', () => {
  it('adds the bound rich model and keeps the frozen v1 fields', () => {
    const value = parse(eventContent({ notify: 'silent', text_html: '<b>Clean</b>' }))

    expect(value).toMatchObject({ botId, publicMessageId: 42, formattedBody: expect.stringContaining('v1 fallback tail') })
    expect(value?.rich).toMatchObject({ text: { kind: 'html', html: '<b>Clean</b>' }, notify: 'silent' })
  })

  it('drops only the rich block when it is malformed, unbound or requires an unknown feature', () => {
    for (const rich of [
      { bot_id: '44444444-4444-4444-8444-4444444444bb' },
      { public_message_id: 7 },
      { requires: ['callback'] },
      { keyboard: [[{ kind: 'url', label: 'Bad', url: 'http://insecure.example' }]] },
      { notify: null }
    ]) {
      const value = parse(eventContent(rich))

      expect(value?.publicMessageId, JSON.stringify(rich)).toBe(42)
      expect(value?.rich, JSON.stringify(rich)).toBeUndefined()
    }
  })

  it('never reads it from a person, an encrypted event, or an edit’s top level (R1)', () => {
    expect(parse(eventContent(), '@mallory:chat.example')).toBeUndefined()

    const content = eventContent({ notify: 'silent' })
    expect(parseBotApiMessage({ sender: botUser, own: false, content })?.rich).toBeUndefined()

    const replacement = { body: '* edited', 'm.relates_to': { rel_type: 'm.replace', event_id: '$rich' } }
    expect(parse(content, botUser, { ...replacement, ...eventContent({ notify: 'silent' }) })?.rich).toBeUndefined()
    expect(
      parse(content, botUser, { ...replacement, 'm.new_content': eventContent({ notify: 'silent' }, 'Edited.') })?.rich
    ).toMatchObject({ notify: 'silent', text: { kind: 'plain', body: 'Edited.' } })
  })

  it('is drawn only for the catalog bot that sent it, in a plain room', () => {
    const value = message(eventContent())

    expect(authorizedBotApiRich(app, value, false)).toBeDefined()
    expect(authorizedBotApiRich(app, value, true)).toBeUndefined()
    expect(authorizedBotApiRich(app, { ...value, encrypted: true }, false)).toBeUndefined()
    expect(authorizedBotApiRich(app, { ...value, sender: '@app-impostor:chat.example' }, false)).toBeUndefined()
    expect(authorizedBotApiRich(undefined, value, false)).toBeUndefined()
    // The v1 message itself is untouched by any of this.
    expect(authorizedBotApi(app, value, false)?.publicMessageId).toBe(42)
  })
})

describe('bot message link previews', () => {
  const body = 'Read https://text-link.example/page'

  it('are off by default and only ever the URL an authorized rich block names', () => {
    const plain = message(eventContent({}, body))
    const named = message(eventContent({ link_preview: { mode: 'url', url: 'https://named.example/card' } }, body))
    const off = message(eventContent({ link_preview: { mode: 'off' } }, body))

    expect(matrixMessagePreviewLink(plain, false, authorizedBotApiRich(app, plain, false))).toBeNull()
    expect(matrixMessagePreviewLink(off, false, authorizedBotApiRich(app, off, false))).toBeNull()
    expect(matrixMessagePreviewLink(named, false, authorizedBotApiRich(app, named, false))).toBe('https://named.example/card')
    // Not authorized by the caller (unknown bot, encrypted room): nothing.
    expect(matrixMessagePreviewLink(named, false)).toBeNull()
    expect(matrixMessagePreviewLink(named, true, authorizedBotApiRich(app, named, false))).toBeNull()
    // A legacy bot message without Bot API metadata keeps today's behaviour.
    expect(matrixMessagePreviewLink({ ...plain, botApi: undefined }, false)).toBe('https://text-link.example/page')
  })

  it('leave people’s messages as they were, whatever keys they carry', () => {
    const person = message(eventContent({ link_preview: { mode: 'url', url: 'https://named.example/card' } }, body), {
      sender: '@mallory:chat.example'
    })

    expect(person.botApi).toBeUndefined()
    expect(matrixMessagePreviewLink(person, false)).toBe('https://text-link.example/page')
  })
})

describe('MatrixBotApiRich', () => {
  const full = parse(
    eventContent({
      text_html: '<strong>Summary ready.</strong>',
      layout: 'carousel',
      cards: [
        {
          kind: 'card',
          id: 'r1',
          eyebrow: 'Report',
          title: 'Q4 Review',
          subtitle: 'Prepared for you',
          badge: { text: 'Ready', tone: 'positive' },
          fields: [{ label: 'Score', value: '94/100' }],
          footer: 'Updated just now',
          action: { kind: 'route', route_id: 'reports', start_param: 'r1', url: 'https://panel.zephyr-99.example/r/r1' },
          buttons: [{ kind: 'reply', label: 'Explain', text: 'Explain Q4 Review' }]
        },
        { kind: 'card', title: 'Second', badge: { text: 'Late', tone: 'critical' } }
      ],
      keyboard: [
        [
          { kind: 'route', label: 'All reports', route_id: 'reports', url: 'https://panel.zephyr-99.example/r' },
          { kind: 'url', label: 'Guide', url: 'https://docs.zephyr-99.example/guide' }
        ]
      ]
    })
  )!.rich!

  it('draws the clean text, the cards and the typed keyboard, never the v1 fallback tail', async () => {
    const { container } = render(<MatrixBotApiRich body="Summary ready." context={context()} menu={vi.fn()} rich={full} />)

    expect(container.textContent).not.toContain('v1 fallback tail')
    await waitFor(() => {
      expect(container.querySelector('strong')?.textContent).toBe('Summary ready.')
    })
    expect(container.querySelector('[data-matrix-bot-api-cards]')?.getAttribute('data-matrix-bot-api-cards')).toBe('carousel')
    expect(container.querySelectorAll('[data-matrix-bot-api-card]')).toHaveLength(2)
    expect(screen.getByText('Ready').getAttribute('data-tone')).toBe('positive')
    expect(screen.getByText('Late').getAttribute('data-tone')).toBe('critical')
    expect(screen.getByText('Score').tagName).toBe('DT')
    expect(screen.getByText('94/100').tagName).toBe('DD')
    expect(screen.getByText('Updated just now')).toBeTruthy()
    expect(container.querySelectorAll('[data-matrix-bot-api-keyboard-row]')).toHaveLength(1)
  })

  it('opens a URL button in the person’s browser', () => {
    const open = vi.fn()
    render(<MatrixBotApiRich body="" context={context()} menu={vi.fn()} onOpenLink={open} rich={full} />)

    fireEvent.click(screen.getByText('Guide'))
    expect(open).toHaveBeenCalledExactlyOnceWith('https://docs.zephyr-99.example/guide')
  })

  it('opens a declared route in the chat’s own app panel with its start_param', async () => {
    const value = context()
    const read = vi.fn(async () => menu(['reports']))
    const open = vi.fn()
    render(<MatrixBotApiRich body="" context={value} menu={read} onOpenLink={open} rich={full} />)

    fireEvent.click(screen.getByText('Q4 Review'))
    await waitFor(() => expect(value.openAppRoute).toHaveBeenCalledExactlyOnceWith(app.app_id, 'reports', 'r1'))
    expect(read).toHaveBeenCalledWith(app.app_id)

    fireEvent.click(screen.getByText('All reports'))
    await waitFor(() => expect(value.openAppRoute).toHaveBeenLastCalledWith(app.app_id, 'reports', undefined))
    expect(open).not.toHaveBeenCalled()
  })

  it('falls back to the button’s own URL, without start_param, when the route cannot open in-app', async () => {
    const open = vi.fn()

    // Undeclared route.
    const undeclared = context()

    const { unmount } = render(
      <MatrixBotApiRich body="" context={undeclared} menu={async () => menu(['other'])} onOpenLink={open} rich={full} />
    )

    fireEvent.click(screen.getByText('Q4 Review'))
    await waitFor(() => expect(open).toHaveBeenCalledExactlyOnceWith('https://panel.zephyr-99.example/r/r1'))
    expect(undeclared.openAppRoute).not.toHaveBeenCalled()
    unmount()

    // Menu unreadable.
    render(
      <MatrixBotApiRich body="" context={context()} menu={async () => Promise.reject(new Error('x'))} onOpenLink={open} rich={full} />
    )
    fireEvent.click(screen.getByText('All reports'))
    await waitFor(() => expect(open).toHaveBeenLastCalledWith('https://panel.zephyr-99.example/r'))
    cleanup()

    // Not this app's own one-to-one chat (a group): the menu is never even asked.
    const read = vi.fn()

    const group = context({
      room: { ...dm, direct: false, participants: [...dm.participants, { userId: '@x:chat.example', membership: 'join' }] }
    })

    render(<MatrixBotApiRich body="" context={group} menu={read} onOpenLink={open} rich={full} />)
    fireEvent.click(screen.getByText('All reports'))
    expect(open).toHaveBeenLastCalledWith('https://panel.zephyr-99.example/r')
    expect(read).not.toHaveBeenCalled()
    expect(group.openAppRoute).not.toHaveBeenCalled()
  })

  it('sends a reply button’s words through the composer in the confirmed one-to-one DM only', () => {
    const value = context()
    render(<MatrixBotApiRich body="" context={value} menu={vi.fn()} rich={full} />)

    fireEvent.click(screen.getByText('Explain'))
    expect(value.composer!.resend).toHaveBeenCalledExactlyOnceWith('Explain Q4 Review', {
      appId: value.app.app_id,
      sourceEventId: '$rich'
    })
  })

  it('keeps reply buttons inert in a group, a thread, an unknown room, or on an older message', () => {
    const base = context()

    const cases: Array<Partial<BotApiRichContext>> = [
      { room: { ...dm, participants: [...dm.participants, { userId: '@x:chat.example', membership: 'invite' }] } },
      { room: { ...dm, direct: false } },
      { room: { ...dm, participants: undefined } },
      { room: { ...dm, membership: 'invite' } },
      { thread: true },
      { latestIncomingId: '$newer' },
      { composer: { ready: false, resend: vi.fn() } },
      { composer: null },
      { ownUserId: undefined }
    ]

    expect(botApiRichReplyAllowed(base)).toBe(true)

    for (const overrides of cases) {
      const value = context(overrides)
      expect(botApiRichReplyAllowed(value), JSON.stringify(overrides)).toBe(false)

      render(<MatrixBotApiRich body="" context={value} menu={vi.fn()} rich={full} />)
      const button = screen.getByText('Explain') as HTMLButtonElement
      expect(button.disabled).toBe(true)
      fireEvent.click(button)

      if (value.composer) {
        expect(value.composer.resend).not.toHaveBeenCalled()
      }

      cleanup()
    }
  })

  it('re-checks the room at the moment of sending, so a DM that just became a group sends nothing', () => {
    const value = context()
    const participants = [...dm.participants]
    value.room = { ...dm, participants }
    render(<MatrixBotApiRich body="" context={value} menu={vi.fn()} rich={full} />)
    const button = screen.getByText('Explain') as HTMLButtonElement
    expect(button.disabled).toBe(false)

    // The room's members change before any re-render reaches this message.
    participants.push({ userId: '@newcomer:chat.example', membership: 'join' })
    fireEvent.click(button)
    expect(value.composer!.resend).not.toHaveBeenCalled()
  })

  it('draws only cards and keyboard beside a photo', () => {
    const { container } = render(
      <MatrixBotApiRich body="Summary" context={context()} menu={vi.fn()} rich={full} withText={false} />
    )

    expect(container.querySelector('[data-matrix-bot-api-text]')).toBeNull()
    expect(container.querySelectorAll('[data-matrix-bot-api-card]')).toHaveLength(2)

    cleanup()
    const bare = { ...full, cards: [], layout: null, keyboard: [] }
    expect(
      render(<MatrixBotApiRich body="" context={context()} menu={vi.fn()} rich={bare} withText={false} />).container
        .firstChild
    ).toBeNull()
  })
})
