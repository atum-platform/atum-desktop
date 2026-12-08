import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  APP_CHIPS_NEGOTIATION_HEADER,
  APP_CHIPS_NEGOTIATION_VALUE,
  decodeAppStarterChips,
  effectiveChatChips,
  isAppBotChipInstanceId,
  parseAppBotChatChipsDismissResponse,
  parseAppBotChatChipsResponse
} from './bot-api-chips'

/** Verbatim copy of atum-platform `packages/protocol/conformance/bot-api-chips-v1.json` (c853a3aed). */
const conformance = JSON.parse(readFileSync(new URL('./fixtures/bot-api-chips-v1.json', import.meta.url), 'utf8')) as {
  spec_level: string
  profile: string
  native_read_response: Record<string, unknown> & { chips: Array<Record<string, unknown>> }
  starter_chips: unknown[]
}

const routes = [
  { id: 'home', placements: ['menu' as const] },
  { id: 'inbox', placements: ['composer' as const] }
]

describe('atum.chat-chips/1 wire reader', () => {
  it('matches the shared negotiation constants', () => {
    expect(conformance.spec_level).toBe('atum.bot-api/1.3')
    expect(conformance.profile).toBe(APP_CHIPS_NEGOTIATION_VALUE)
    expect(APP_CHIPS_NEGOTIATION_HEADER).toBe('Atum-App-Chips-Profile')
  })

  it('reads the conformance native response with all three kinds', () => {
    const parsed = parseAppBotChatChipsResponse(conformance.native_read_response)

    expect(parsed?.revision).toBe(2)
    expect(parsed?.cleared).toBe(false)
    expect(parsed?.chips.map(chip => chip.kind)).toEqual(['reply', 'route', 'url'])
    expect(parsed?.chips[1]).toMatchObject({ route_id: 'inbox', start_param: 'unread', url: 'https://app.example/inbox' })
  })

  it('reads an empty, never-set state and a cleared state', () => {
    expect(parseAppBotChatChipsResponse({ profile: 'atum.chat-chips/1', revision: 0, cleared: false, chips: [] })).toEqual({
      profile: 'atum.chat-chips/1',
      revision: 0,
      cleared: false,
      chips: []
    })
    expect(parseAppBotChatChipsResponse({ profile: 'atum.chat-chips/1', revision: 3, cleared: true, chips: [] })?.cleared).toBe(true)
  })

  it('refuses anything outside the strict contract', () => {
    const base = conformance.native_read_response
    const chip = base.chips[0]!

    for (const bad of [
      null,
      { ...base, profile: 'atum.chat-chips/2' },
      { ...base, extra: true },
      { ...base, revision: -1 },
      { ...base, chips: [...base.chips, { ...chip, instance_id: 'chip_zzzzzzzzzzzzzzzzzzzz', id: 'x' }, { ...chip, id: 'y', instance_id: 'chip_yyyyyyyyyyyyyyyyyyyy' }] },
      { ...base, chips: [chip, { ...chip, instance_id: 'chip_zzzzzzzzzzzzzzzzzzzz' }] },
      { ...base, chips: [{ ...chip, kind: 'url', url: 'http://insecure.example' }] },
      { ...base, chips: [{ ...chip, label: 'x'.repeat(41) }] },
      { ...base, chips: [{ ...chip, label: 'bad\nline' }] },
      { ...base, chips: [{ ...chip, icon: 'not-a-glyph' }] },
      { ...base, chips: [{ ...chip, tone: 'loud' }] },
      { ...base, chips: [{ ...chip, instance_id: 'nope' }] },
      { ...base, chips: [{ ...base.chips[2]!, url: ['https://user:pw', 'app.example/'].join('@') }] }
    ]) {
      expect(parseAppBotChatChipsResponse(bad)).toBeNull()
    }
  })

  it('reads the dismiss response and nothing else', () => {
    expect(parseAppBotChatChipsDismissResponse({ profile: 'atum.chat-chips/1', revision: 4, dismissed: true })).toMatchObject({
      revision: 4,
      dismissed: true
    })
    expect(
      parseAppBotChatChipsDismissResponse({ profile: 'atum.chat-chips/1', revision: 4, dismissed: false, duplicate: true })
    ).toMatchObject({ duplicate: true })
    expect(parseAppBotChatChipsDismissResponse({ error: 'revision_mismatch', revision: 5 })).toBeNull()
  })

  it('re-checks instance ids before they leave main', () => {
    expect(isAppBotChipInstanceId('chip_a1b2c3d4e5f6g7h8i9j0k1')).toBe(true)
    expect(isAppBotChipInstanceId('chip_short')).toBe(false)
    expect(isAppBotChipInstanceId(42)).toBe(false)
  })

  it('drops expired chips client-side and caps at four', () => {
    const parsed = parseAppBotChatChipsResponse(conformance.native_read_response)!
    const expiry = parsed.chips[0]!.expires_at

    expect(effectiveChatChips(parsed.chips, expiry - 1)).toHaveLength(3)
    expect(effectiveChatChips(parsed.chips, expiry)).toHaveLength(0)
    expect(
      effectiveChatChips([...parsed.chips, ...parsed.chips], 0)
    ).toHaveLength(4)
  })
})

describe('manifest.starter_chips', () => {
  it('decodes the conformance starter chips against declared routes', () => {
    const chips = decodeAppStarterChips(conformance.starter_chips, routes)

    expect(chips?.map(chip => chip.id)).toEqual(['start_intro', 'open_home'])
    expect(chips?.[0]?.action).toEqual({
      kind: 'reply',
      text: { vi: 'Hướng dẫn mình bắt đầu nhé', en: 'Help me get started' }
    })
  })

  it('is absent for an old or unnegotiated manifest', () => {
    expect(decodeAppStarterChips(undefined, routes)).toBeNull()
    expect(decodeAppStarterChips(null, routes)).toBeNull()
  })

  it('drops a malformed block whole, never failing the manifest', () => {
    expect(decodeAppStarterChips([], routes)).toBeNull()
    expect(decodeAppStarterChips('nope', routes)).toBeNull()
    expect(decodeAppStarterChips([{ id: 'a', label: { vi: 'A' }, action: { kind: 'route', route_id: 'home' } }], routes)).toBeNull()
    expect(decodeAppStarterChips([...conformance.starter_chips, ...conformance.starter_chips], routes)).toBeNull()
  })

  it('drops only a route chip whose route is not declared for the menu or composer', () => {
    const chips = decodeAppStarterChips(conformance.starter_chips, [{ id: 'other', placements: ['menu'] }])

    expect(chips?.map(chip => chip.id)).toEqual(['start_intro'])
    expect(
      decodeAppStarterChips([(conformance.starter_chips as unknown[])[1]], [{ id: 'other', placements: ['menu'] }])
    ).toBeNull()
  })
})
