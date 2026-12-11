import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  BOT_API_MATRIX_RICH_KEY,
  BOT_API_MATRIX_RICH_VERSION,
  BOT_API_RICH_FEATURE_HTML_FULL,
  BOT_API_RICH_SUPPORTED_FEATURES,
  botApiRichEventContent,
  isBotApiStartParam,
  parseBotApiRichRenderModel
} from './bot-api-rich'

/** Verbatim copy of atum-platform `packages/protocol/conformance/bot-api-rich-v1.json` (752447b3c). */
const conformance = JSON.parse(readFileSync(new URL('./fixtures/bot-api-rich-v1.json', import.meta.url), 'utf8')) as {
  rich_matrix_key: string
  rich_matrix_version: string
  reader_vectors: Array<{
    name: string
    v1_auth: { botId: string; publicMessageId: number }
    event_content: Record<string, unknown>
    expected: unknown
  }>
}

const auth = { botId: '33333333-3333-4333-8333-3333333333aa', publicMessageId: 42 }

function event(rich: Record<string, unknown>, body = 'Hello') {
  return {
    msgtype: 'm.text',
    body,
    [BOT_API_MATRIX_RICH_KEY]: {
      version: BOT_API_MATRIX_RICH_VERSION,
      bot_id: auth.botId,
      public_message_id: auth.publicMessageId,
      ...rich
    }
  }
}

describe('io.atum.bot_api.rich/1 reader conformance (R1–R7)', () => {
  it('pins the same wire key and version as the platform', () => {
    expect(conformance.rich_matrix_key).toBe(BOT_API_MATRIX_RICH_KEY)
    expect(conformance.rich_matrix_version).toBe(BOT_API_MATRIX_RICH_VERSION)
    expect(conformance.reader_vectors.length).toBeGreaterThanOrEqual(6)
  })

  it.each(conformance.reader_vectors.map(vector => [vector.name, vector] as const))('%s', (_name, vector) => {
    expect(parseBotApiRichRenderModel(vector.event_content, vector.v1_auth)).toEqual(vector.expected)
  })
})

describe('rich reader edge cases', () => {
  it('binds case-insensitively to the v1 bot id and exactly to its message id', () => {
    expect(parseBotApiRichRenderModel(event({ bot_id: auth.botId.toUpperCase() }), auth)).not.toBeNull()
    expect(parseBotApiRichRenderModel(event({ public_message_id: '42' }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({ version: 'io.atum.bot_api.rich/2' }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({}), { ...auth, botId: 'not-a-uuid' })).toBeNull()
    expect(parseBotApiRichRenderModel(event({}), { ...auth, publicMessageId: 0 })).toBeNull()
    expect(parseBotApiRichRenderModel({ ...event({}), body: '' }, auth)).toBeNull()
  })

  it('discards the rich block on any unsupported or malformed requires (R3)', () => {
    expect(parseBotApiRichRenderModel(event({ requires: [] }), auth)).not.toBeNull()
    expect(parseBotApiRichRenderModel(event({ requires: ['cards'] }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({ requires: 'cards' }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({ requires: ['Bad'] }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({ requires: ['x'] }), auth, { supportedFeatures: new Set(['x']) })).not.toBeNull()
  })

  it('keeps a block that requires html_full, which this client renders, and still drops any other feature (v1.4 A1)', () => {
    expect([...BOT_API_RICH_SUPPORTED_FEATURES]).toEqual([BOT_API_RICH_FEATURE_HTML_FULL])
    expect(parseBotApiRichRenderModel(event({ requires: ['html_full'], text_html: '<h1>T</h1>' }), auth)?.text).toEqual({
      kind: 'html',
      html: '<h1>T</h1>'
    })
    expect(parseBotApiRichRenderModel(event({ requires: ['html_full', 'callback'] }), auth)).toBeNull()
    expect(parseBotApiRichRenderModel(event({ requires: ['link_preview_default'] }), auth)).toBeNull()
  })

  it('rejects explicit nulls, unknown keys on known shapes, unsafe URLs and bad tones (R6)', () => {
    const card = { kind: 'card', title: 'T' }

    for (const rich of [
      { notify: null },
      { notify: 'loud' },
      { push_preview: 'two\nlines' },
      { push_preview: 'x'.repeat(161) },
      { text_html: '' },
      { link_preview: { mode: 'url', url: 'http://plain.example/' } },
      { link_preview: { mode: 'url', url: 'https://u:p@127.0.0.1/' } },
      { link_preview: { mode: 'off', url: 'https://x.example/' } },
      { cards: [{ ...card, badge: { text: 'Hot', tone: 'danger' } }] },
      { cards: [{ ...card, badge: { text: 'Hot' } }] },
      { cards: [{ ...card, extra: true }] },
      { cards: [{ ...card, fields: [] }] },
      { cards: [{ ...card, title: 'a\u0007b' }] },
      { cards: Array.from({ length: 7 }, () => card) },
      { layout: 'stack' },
      { keyboard: [[{ kind: 'route', label: 'Go', route_id: 'Reports', url: 'https://x.example/' }]] },
      { keyboard: [[{ kind: 'route', label: 'Go', route_id: 'r', start_param: 'a b', url: 'https://x.example/' }]] },
      { keyboard: [[{ kind: 'reply', label: 'Say', text: 'x'.repeat(257) }]] },
      { keyboard: [[{ kind: 'url', label: 'Go', url: 'https://x.example/', extra: 1 }]] },
      { keyboard: Array.from({ length: 9 }, () => [{ kind: 'url', label: 'Go', url: 'https://x.example/' }]) },
      { keyboard: [Array.from({ length: 5 }, () => ({ kind: 'url', label: 'Go', url: 'https://x.example/' }))] }
    ]) {
      expect(parseBotApiRichRenderModel(event(rich), auth), JSON.stringify(rich)).toBeNull()
    }
  })

  it('degrades unknown action kinds alone and omits a layout whose cards all fell away (R5)', () => {
    expect(
      parseBotApiRichRenderModel(
        event({
          layout: 'carousel',
          cards: [
            { kind: 'card', title: 'A', action: { kind: 'future', url: 'https://x.example/a' } },
            { kind: 'card', title: 'B', action: { kind: 'future' }, buttons: [{ kind: 'future' }] }
          ]
        }),
        auth
      )?.cards
    ).toEqual([
      { kind: 'card', title: 'A', action: { kind: 'url', url: 'https://x.example/a' } },
      { kind: 'card', title: 'B' }
    ])

    expect(
      parseBotApiRichRenderModel(event({ layout: 'carousel', cards: [{ kind: 'future', title: 'gone' }] }), auth)
    ).toMatchObject({ cards: [], layout: null })
  })

  it('defaults a layout from the card count and always defaults link previews off', () => {
    const two = parseBotApiRichRenderModel(event({ cards: [{ kind: 'card', title: 'A' }, { kind: 'card', title: 'B' }] }), auth)
    expect(two).toMatchObject({ layout: 'carousel', linkPreview: { mode: 'off' }, notify: 'default', pushPreview: null })
    expect(parseBotApiRichRenderModel(event({}, 'Plain'), auth)?.text).toEqual({ kind: 'plain', body: 'Plain' })
  })

  it('reads an edit only from its m.new_content (R1)', () => {
    const replacement = { body: '* x', 'm.relates_to': { rel_type: 'm.replace', event_id: '$a' } }
    const fresh = event({ notify: 'silent' }, 'Edited')

    expect(botApiRichEventContent({ ...replacement, ...event({ notify: 'default' }) })).toBeNull()
    expect(botApiRichEventContent({ ...replacement, 'm.new_content': fresh })).toBe(fresh)
    expect(botApiRichEventContent(fresh)).toBe(fresh)
    expect(botApiRichEventContent(null)).toBeNull()
  })

  it('accepts only the start_param alphabet', () => {
    expect(isBotApiStartParam('rep_9k2m-X')).toBe(true)

    for (const value of ['', 'a b', 'a#b', 'x'.repeat(65), 1, undefined]) {
      expect(isBotApiStartParam(value)).toBe(false)
    }
  })
})
