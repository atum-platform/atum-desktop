import { expect, it } from 'vitest'

import moonFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import type { AppDescriptor } from '../../../shared/app-catalog'
import { decodeLookPack, type LookPackPublished } from '../../../shared/look-pack'
import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { PLAYGROUND_ANDY_LOOK } from '../playground/app-look-fixtures'

import { BUBBLE_QUOTE_BAR_MIN_CONTRAST, BUBBLE_TEXT_MIN_CONTRAST, bubbleRichTextLook } from './bubble-text-look'
import { lookContrast } from './contrast'
import { resolveConversationLook } from './resolve-look'

const moon = decodeLookPack(moonFixture)!

const app = (slug: string, look: LookPackPublished): AppDescriptor => ({
  app: slug,
  app_id: look.publisher.kind === 'app' ? look.publisher.app_id : '00000000-0000-4000-8000-8cca3400b26b',
  app_version_id: '00000000-0000-4000-8000-8cca3400b26b',
  name: { en: slug },
  subtitle: null,
  description: null,
  icon: null,
  accent: look.accent?.light ?? null,
  affiliation: 'partner',
  verified: true,
  availability: 'available',
  roster_default: true,
  roster_order: 1,
  supported_modes: ['direct'],
  has_surface: false,
  link: { mode: 'none', state: 'never_linked' },
  bot: {
    v: 1,
    user_id: `@app-${slug}:atumplatform.com`,
    handle: `${slug}_bot`,
    display_name: slug,
    avatar: { url: '', sha256: 'b'.repeat(64) },
    device_generation: 1,
    device: { device_id: 'APP', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
    state: 'active',
    groups: false,
    consent: 'accepted',
    disclosure_version: 1,
    open_route_id: 'chat',
    open_shared_memory: false,
    purchase_route_id: 'chat'
  },
  look
})

const room = (slug: string): MatrixRoom => ({
  id: `!${slug}:test`,
  name: slug,
  membership: 'join',
  encrypted: false,
  direct: true,
  participants: [
    { userId: '@owner:test', membership: 'join' },
    { userId: `@app-${slug}:atumplatform.com`, membership: 'join' }
  ]
})

const snapshot = (apps: AppDescriptor[]): Pick<MatrixSnapshot, 'apps' | 'identity'> => ({
  identity: { userId: '@owner:test', deviceId: 'OWNER' },
  apps: { state: 'ready', apps, connections: {} }
})

const contrast = (a: unknown, b: unknown) => lookContrast(String(a), String(b)) ?? 0

it('draws Moon’s bubble links in the bubble ink: its orange accent fails on the white bubble (owner report)', () => {
  // The owner's screenshot: links in Moon's white incoming bubble were the navy ground's white.
  expect(contrast(moon.accent?.light, '#FFFFFF')).toBeLessThan(BUBBLE_TEXT_MIN_CONTRAST)

  for (const appearance of ['light', 'dark'] as const) {
    const { style, tokens } = resolveConversationLook({ snapshot: snapshot([app('luna', moon)]), room: room('luna'), appearance })

    expect(tokens?.colors).toMatchObject({ app_bubble: '#FFFFFF', owner_bubble: '#F7F6F2', bubble_foreground: '#151515' })
    expect(style['--look-app-bubble-link']).toBe('#151515')
    expect(style['--look-owner-bubble-link']).toBe('#151515')
    // Code cards follow the bubble's tone, not the navy ground's: both of Moon's bubbles are light.
    expect(style['--look-app-bubble-scheme']).toBe('light')
    expect(style['--look-owner-bubble-scheme']).toBe('light')

    for (const role of ['app', 'owner'] as const) {
      const fill = tokens!.colors[`${role}_bubble`]
      const codeFill = style[`--look-${role}-bubble-code-fill`]

      expect(contrast(style[`--look-${role}-bubble-link`], fill)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN_CONTRAST)
      expect(contrast(style[`--look-${role}-bubble-quote-bar`], fill)).toBeGreaterThanOrEqual(BUBBLE_QUOTE_BAR_MIN_CONTRAST)
      expect(codeFill).not.toBe(fill)
      expect(contrast(tokens!.colors.bubble_foreground, codeFill)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN_CONTRAST)
    }
  }
})

it('uses a look’s accent for links only on a bubble where it passes, per appearance', () => {
  const andy = PLAYGROUND_ANDY_LOOK as unknown as LookPackPublished

  const light = resolveConversationLook({ snapshot: snapshot([app('andy', andy)]), room: room('andy'), appearance: 'light' })
  const dark = resolveConversationLook({ snapshot: snapshot([app('andy', andy)]), room: room('andy'), appearance: 'dark' })

  // Andy's light accent #3D4A5C passes on both of its bubbles; its dark accent #9FB3CC fails on them.
  expect(light.style['--look-app-bubble-link']).toBe('#3D4A5C')
  expect(light.style['--look-owner-bubble-link']).toBe('#3D4A5C')
  expect(dark.style['--look-app-bubble-link']).toBe('#151A22')
  expect(dark.style['--look-owner-bubble-link']).toBe('#151A22')
})

it('keeps every link, quote bar and code fill legible on any declared bubble', () => {
  const channel = [0x00, 0x33, 0x66, 0x77, 0x99, 0xcc, 0xff]
  const colours = channel.flatMap(r => channel.flatMap(g => [0x00, 0x88, 0xff].map(b => `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase())))

  for (const fill of colours) {
    for (const ink of ['#000000', '#151515', '#767676', '#FFFFFF', '#D8612F']) {
      for (const accent of [null, '#D8612F', '#0B5CAD', '#9FB3CC']) {
        const look = bubbleRichTextLook(fill, ink, accent)

        expect(contrast(look.link, fill)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN_CONTRAST)
        expect(contrast(look.quoteBar, fill)).toBeGreaterThanOrEqual(BUBBLE_QUOTE_BAR_MIN_CONTRAST)

        if (contrast(ink, fill) >= BUBBLE_TEXT_MIN_CONTRAST) {
          expect(contrast(ink, look.codeFill)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN_CONTRAST)
        }
      }
    }
  }
})

it('gives a dark bubble a dark code scheme and a light one a light scheme', () => {
  expect(bubbleRichTextLook('#1B2230', '#FFFFFF', null).scheme).toBe('dark')
  expect(bubbleRichTextLook('#FFFFFF', '#151515', null).scheme).toBe('light')
})

it('measures an 8-digit colour as its opaque RGB, as every look colour is', () => {
  expect(bubbleRichTextLook('#FFFFFFCC', '#151515FF', '#0B5CADFF').link).toBe('#0B5CAD')
})
