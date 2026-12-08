import { describe, expect, it, vi } from 'vitest'

import { matrixLinkPreviews } from './link-preview-media'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const DAY = Date.UTC(2026, 10, 7)

interface FakeReplacement {
  sender: string
  targetEventId?: string
  relType?: string
  encrypted?: boolean
  content: Record<string, unknown>
}

interface FakeEvent {
  id: string
  body: string
  msgtype?: string
  encrypted?: boolean
  sender?: string
  /** Extra event content, such as Bot API metadata. */
  content?: Record<string, unknown>
  /** Optional server-bundled or timeline replacement event. */
  replacement?: FakeReplacement
}

/** A joined room's events, its encryption as the SDK sees it, and the homeserver's preview answers. */
function fakeClient({
  events,
  encrypted = false,
  og = { 'og:title': 'Atum', 'og:site_name': 'Example', 'og:image': 'mxc://chat.example/pic' },
  membership = 'join'
}: {
  events: FakeEvent[]
  encrypted?: boolean
  og?: unknown
  membership?: string
}) {
  const room = {
    roomId: '!plain:test',
    getMyMembership: () => membership,
    hasEncryptionStateEvent: () => encrypted,
    findEventById: (id: string) => {
      const event = events.find(value => value.id === id)

      const original = () => ({ msgtype: event?.msgtype ?? 'm.text', body: event?.body, ...event?.content })
      const replacementObj = event?.replacement
        ? {
            getId: () => '$edit-1',
            getSender: () => event.replacement!.sender,
            getType: () => 'm.room.message',
            getTs: () => DAY,
            isEncrypted: () => Boolean(event.replacement!.encrypted),
            isDecryptionFailure: () => false,
            isRedacted: () => false,
            status: null,
            getWireContent: () => ({
              'm.relates_to': {
                rel_type: event.replacement!.relType ?? 'm.replace',
                event_id: event.replacement!.targetEventId ?? event.id
              }
            }),
            getOriginalContent: () => ({
              'm.relates_to': {
                rel_type: event.replacement!.relType ?? 'm.replace',
                event_id: event.replacement!.targetEventId ?? event.id
              }
            }),
            getContent: () => ({ 'm.new_content': event.replacement!.content })
          }
        : undefined

      return event
        ? {
            getId: () => event.id,
            isEncrypted: () => Boolean(event.encrypted),
            isDecryptionFailure: () => false,
            isRedacted: () => false,
            getType: () => 'm.room.message',
            getSender: () => event.sender ?? '@person:chat.example',
            getWireContent: original,
            getContent: () => (event.replacement ? event.replacement.content : original()),
            getOriginalContent: original,
            replacingEvent: () => replacementObj
          }
        : undefined
    }
  }

  const getUrlPreview = vi.fn(async () => og)
  const authedRequest = vi.fn(async (..._args: unknown[]) => new Blob([PNG]))

  const client = {
    getRoom: vi.fn((id: string) => (id === room.roomId ? room : null)),
    getCrypto: () => ({ isEncryptionEnabledInRoom: async () => encrypted }),
    getUrlPreview,
    http: { authedRequest }
  }

  return { client: client as never, getUrlPreview, authedRequest }
}

describe('matrixLinkPreviews', () => {
  it('asks the homeserver about the first link only and fetches its picture as a thumbnail', async () => {
    const fake = fakeClient({ events: [{ id: '$a', body: 'https://example.com/one and https://example.org/two' }] })
    const previews = matrixLinkPreviews(fake.client, () => true, () => DAY + 5000)

    const preview = await previews.read('!plain:test', '$a')

    expect(fake.getUrlPreview).toHaveBeenCalledOnce()
    expect(fake.getUrlPreview).toHaveBeenCalledWith('https://example.com/one', DAY)
    expect(fake.authedRequest.mock.calls[0]?.[1]).toBe('/media/thumbnail/chat.example/pic')
    expect(preview).toMatchObject({ url: 'https://example.com/one', title: 'Atum', siteName: 'Example' })
    expect(preview?.image?.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('never asks about a link in an encrypted room', async () => {
    const fake = fakeClient({ events: [{ id: '$a', body: 'https://example.com/' }], encrypted: true })

    await expect(matrixLinkPreviews(fake.client, () => true).read('!plain:test', '$a')).resolves.toBeNull()
    expect(fake.getUrlPreview).not.toHaveBeenCalled()
  })

  it('reads only joined rooms, known events and text messages', async () => {
    const fake = fakeClient({
      events: [
        { id: '$file', body: 'https://example.com/a.pdf', msgtype: 'm.file' },
        { id: '$sealed', body: 'https://example.com/', encrypted: true },
        { id: '$none', body: 'no link here' }
      ]
    })
    const previews = matrixLinkPreviews(fake.client, () => true)

    for (const id of ['$file', '$sealed', '$none', '$missing']) {
      await expect(previews.read('!plain:test', id)).resolves.toBeNull()
    }

    await expect(previews.read('!other:test', '$none')).resolves.toBeNull()
    expect(fake.getUrlPreview).not.toHaveBeenCalled()

    const left = fakeClient({ events: [{ id: '$a', body: 'https://example.com/' }], membership: 'leave' })

    await expect(matrixLinkPreviews(left.client, () => true).read('!plain:test', '$a')).resolves.toBeNull()
    expect(left.getUrlPreview).not.toHaveBeenCalled()
  })

  it('asks once per link per day, across messages and scrolling', async () => {
    let now = DAY + 1000
    const fake = fakeClient({
      events: [
        { id: '$a', body: 'https://example.com/' },
        { id: '$b', body: 'again https://example.com/' }
      ]
    })
    const previews = matrixLinkPreviews(fake.client, () => true, () => now)

    await previews.read('!plain:test', '$a')
    await previews.read('!plain:test', '$a')
    await previews.read('!plain:test', '$b')
    expect(fake.getUrlPreview).toHaveBeenCalledOnce()

    now += 86_400_000
    await previews.read('!plain:test', '$a')
    expect(fake.getUrlPreview).toHaveBeenCalledTimes(2)
  })

  it('is no card without a title or a picture, and a picture that fails still leaves the words', async () => {
    const bare = fakeClient({ events: [{ id: '$a', body: 'https://example.com/' }], og: { 'og:description': 'words' } })

    await expect(matrixLinkPreviews(bare.client, () => true).read('!plain:test', '$a')).resolves.toBeNull()

    const broken = fakeClient({ events: [{ id: '$a', body: 'https://example.com/' }] })
    broken.authedRequest.mockRejectedValueOnce(new Error('timeout'))

    const preview = await matrixLinkPreviews(broken.client, () => true).read('!plain:test', '$a')

    expect(preview).toMatchObject({ title: 'Atum' })
    expect(preview?.image).toBeUndefined()
  })

  it('does not remember a failed read, so the next view asks again', async () => {
    const fake = fakeClient({ events: [{ id: '$a', body: 'https://example.com/' }] })
    fake.getUrlPreview.mockRejectedValueOnce(new Error('M_UNKNOWN'))
    const previews = matrixLinkPreviews(fake.client, () => true)

    await expect(previews.read('!plain:test', '$a')).rejects.toThrow('M_UNKNOWN')
    await expect(previews.read('!plain:test', '$a')).resolves.toMatchObject({ title: 'Atum' })
    expect(fake.getUrlPreview).toHaveBeenCalledTimes(2)
  })
})

describe('matrixLinkPreviews for app bot messages', () => {
  const bot = '@app-any-catalog-app:chat.example'
  const botId = '33333333-3333-4333-8333-3333333333aa'
  const v1 = { version: 'io.atum.bot_api/1', bot_id: botId, public_message_id: 42 }
  const body = 'Your summary: https://text-link.example/should-not-preview'

  const rich = (extra: Record<string, unknown>) => ({
    'io.atum.bot_api': v1,
    'io.atum.bot_api.rich': { version: 'io.atum.bot_api.rich/1', bot_id: botId, public_message_id: 42, ...extra }
  })

  it('never mines a bot message’s text for links: no link_preview, or mode off, fetches nothing', async () => {
    const fake = fakeClient({
      events: [
        { id: '$plain', body, sender: bot, content: { 'io.atum.bot_api': v1 } },
        { id: '$malformed', body, sender: bot, content: { 'io.atum.bot_api': { ...v1, version: 'x' } } },
        { id: '$off', body, sender: bot, content: rich({ link_preview: { mode: 'off' } }) },
        { id: '$none', body, sender: bot, content: rich({}) },
        { id: '$legacy', body, sender: bot }
      ]
    })
    const previews = matrixLinkPreviews(fake.client, () => true, () => DAY)

    for (const id of ['$plain', '$malformed', '$off', '$none']) {
      await expect(previews.read('!plain:test', id, [bot])).resolves.toBeNull()
    }

    expect(fake.getUrlPreview).not.toHaveBeenCalled()

    // A legacy app bot message without Bot API metadata keeps today's behaviour.
    await previews.read('!plain:test', '$legacy', [bot])
    expect(fake.getUrlPreview).toHaveBeenCalledExactlyOnceWith('https://text-link.example/should-not-preview', DAY)
  })

  it('previews exactly the URL an authenticated signed-catalog rich block names', async () => {
    const fake = fakeClient({
      events: [
        {
          id: '$named',
          body,
          sender: bot,
          content: rich({ link_preview: { mode: 'url', url: 'https://named.example/page' } })
        }
      ]
    })

    await expect(
      matrixLinkPreviews(fake.client, () => true, () => DAY).read('!plain:test', '$named', [bot])
    ).resolves.toMatchObject({ url: 'https://named.example/page' })
    expect(fake.getUrlPreview).toHaveBeenCalledExactlyOnceWith('https://named.example/page', DAY)
  })

  it('fails closed on non-catalog bot senders, empty v1 formatted_body, and forged or encrypted bundled edits', async () => {
    const named = rich({ link_preview: { mode: 'url', url: 'https://named.example/page' } })

    const fake = fakeClient({
      events: [
        // Bot-shaped sender not present in the signed catalog: never fetches its rich preview URL.
        { id: '$uncataloged', body, sender: bot, content: named },
        // Empty v1 formatted_body invalidates the v1 Bot API metadata just as in the renderer:
        // must fail closed rather than fetching the rich URL or mining the fallback body URL.
        {
          id: '$empty-html',
          body,
          sender: bot,
          content: { ...named, format: 'org.matrix.custom.html', formatted_body: '' }
        },
        // Server-bundled edit from another sender tries to inject a rich link_preview under the bot's ID.
        {
          id: '$forged-edit',
          body,
          sender: bot,
          content: { 'io.atum.bot_api': v1 },
          replacement: {
            sender: '@mallory:chat.example',
            content: { msgtype: 'm.text', body: 'Edited', ...named }
          }
        },
        // Server-bundled edit with mismatched m.replace target event_id.
        {
          id: '$wrong-target-edit',
          body,
          sender: bot,
          content: { 'io.atum.bot_api': v1 },
          replacement: {
            sender: bot,
            targetEventId: '$different-event',
            content: { msgtype: 'm.text', body: 'Edited', ...named }
          }
        },
        // Encrypted replacement event on a plain Bot API message cannot supply plain rich preview metadata.
        {
          id: '$encrypted-edit',
          body,
          sender: bot,
          content: { 'io.atum.bot_api': v1 },
          replacement: {
            sender: bot,
            encrypted: true,
            content: { msgtype: 'm.text', body: 'Edited', ...named }
          }
        }
      ]
    })

    const previews = matrixLinkPreviews(fake.client, () => true, () => DAY)

    await expect(previews.read('!plain:test', '$uncataloged', [])).resolves.toBeNull()
    await expect(previews.read('!plain:test', '$empty-html', [bot])).resolves.toBeNull()
    await expect(previews.read('!plain:test', '$forged-edit', [bot])).resolves.toBeNull()
    await expect(previews.read('!plain:test', '$wrong-target-edit', [bot])).resolves.toBeNull()
    await expect(previews.read('!plain:test', '$encrypted-edit', [bot])).resolves.toBeNull()
    expect(fake.getUrlPreview).not.toHaveBeenCalled()
  })

  it('ignores a named URL from a spoofed sender, an unbound block, or an encrypted room', async () => {
    const named = rich({ link_preview: { mode: 'url', url: 'https://named.example/page' } })

    const fake = fakeClient({
      events: [
        // A person carrying the keys is just a person: their own text link is previewed as usual.
        { id: '$person', body, sender: '@mallory:chat.example', content: named },
        // Unbound to the v1 message: the rich block is dropped, and the bot's text is still never mined.
        {
          id: '$unbound',
          body,
          sender: bot,
          content: { ...named, 'io.atum.bot_api': { ...v1, public_message_id: 7 } }
        },
        { id: '$sealed', body, sender: bot, content: named, encrypted: true }
      ]
    })
    const previews = matrixLinkPreviews(fake.client, () => true, () => DAY)

    await expect(previews.read('!plain:test', '$unbound', [bot])).resolves.toBeNull()
    await expect(previews.read('!plain:test', '$sealed', [bot])).resolves.toBeNull()
    expect(fake.getUrlPreview).not.toHaveBeenCalled()

    await previews.read('!plain:test', '$person', [bot])
    expect(fake.getUrlPreview).toHaveBeenCalledExactlyOnceWith('https://text-link.example/should-not-preview', DAY)

    const encryptedRoom = fakeClient({ events: [{ id: '$named', body, sender: bot, content: named }], encrypted: true })

    await expect(matrixLinkPreviews(encryptedRoom.client, () => true).read('!plain:test', '$named', [bot])).resolves.toBeNull()
    expect(encryptedRoom.getUrlPreview).not.toHaveBeenCalled()
  })
})
