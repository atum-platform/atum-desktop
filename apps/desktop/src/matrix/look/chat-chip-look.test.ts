import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import moonFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import type { AppDescriptor } from '../../../shared/app-catalog'
import {
  decodeLookPack,
  type LookPackChatTokens,
  type LookPackDerivedGround,
  type LookPackGround,
  type LookPackPublished
} from '../../../shared/look-pack'
import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'

import {
  hairlineForRatio,
  inkForRatios,
  inkOnFill,
  linearChannel,
  lookContrast,
  lookLuminance
} from './contrast'
import { chatChipLook, resolveConversationLook } from './resolve-look'

// Composer chips on a look (docs/app-look-chips-typing-direct-open-1210.md): the tone -> look-token mapping agreed with the platform and iOS.

const DARK_GROUND: LookPackGround = { tone: 'dark', base: '#0E1D60', layers: [] }
const LIGHT_GROUND: LookPackGround = { tone: 'light', base: '#F4F1EA', layers: [] }

const DARK_DERIVED: LookPackDerivedGround = {
  worst: '#606A96',
  ink: '#FFFFFFFF',
  ink_soft: '#FFFFFFF2',
  ink_muted: '#FFFFFFE6',
  ink_faint: '#FFFFFFB3',
  line: '#FFFFFFA6',
  scrim: '#0E1D60'
}

const LIGHT_DERIVED: LookPackDerivedGround = {
  worst: '#E9E4DA',
  ink: '#151515FF',
  ink_soft: '#151515F2',
  ink_muted: '#151515E6',
  ink_faint: '#151515B3',
  line: '#151515A6',
  scrim: '#F4F1EA'
}

function tokens(composer: LookPackChatTokens['composer'], radius: LookPackChatTokens['radii']['composer'] = 'pill') {
  return {
    colors: {
      foreground: '#FFFFFF',
      background: '#0E1D60',
      owner_bubble: '#F7F6F2',
      app_bubble: '#FFFFFF',
      bubble_foreground: '#151515',
      border: '#DDDFE7'
    },
    radii: { owner_bubble: 'xl', app_bubble: 'xl', composer: radius },
    fonts: { ui: 'system-sans', body: 'system-sans' },
    composer
  } satisfies LookPackChatTokens
}

const COMPOSER = { fill: '#F7F6F2', ink: '#151515', action: '#0E1D60', action_ink: '#FFFFFF' }

describe('look contrast (WCAG 2.x, as iOS LookPresentation.swift)', () => {
  it('measures the reference accent: black 5.67:1, white 3.70:1, so black ink', () => {
    expect(lookContrast('#000000', '#D8612F')!.toFixed(2)).toBe('5.67')
    expect(lookContrast('#FFFFFF', '#D8612F')!.toFixed(2)).toBe('3.70')
    expect(inkOnFill('#D8612F')).toBe('#000000')
    expect(inkOnFill('#0E1D60')).toBe('#FFFFFF')
  })

  it('linearises with the 0.04045 threshold, not 0.03928', () => {
    // 0.0400 sits between the two thresholds: 2.x sRGB takes the linear branch there.
    expect(linearChannel(0.04)).toBeCloseTo(0.04 / 12.92, 12)
    expect(linearChannel(0.04045)).toBeCloseTo(0.04045 / 12.92, 12)
    expect(linearChannel(0.0405)).toBeCloseTo(((0.0405 + 0.055) / 1.055) ** 2.4, 12)
    // The older 0.03928 threshold would take the power branch at 0.0400.
    expect(linearChannel(0.04)).not.toBeCloseTo(((0.04 + 0.055) / 1.055) ** 2.4, 9)
  })

  it('gives a tie to black', () => {
    expect(inkForRatios(4.2, 4.2)).toBe('#000000')
    expect(inkForRatios(4.2, 4.3)).toBe('#FFFFFF')
  })

  it('measures #RRGGBBAA as its opaque RGB (alpha ignored, never composited)', () => {
    expect(lookLuminance('#FFFFFF00')).toBe(lookLuminance('#FFFFFF'))
    expect(lookContrast('#15151533', '#FFFFFF')).toBe(lookContrast('#151515', '#FFFFFF'))
    expect(lookLuminance('white')).toBeNull()
  })

  it('draws the hairline strictly under 3:1 (exactly 3.0 gets none)', () => {
    expect(hairlineForRatio(3)).toBe(false)
    expect(hairlineForRatio(2.9999)).toBe(true)
    expect(hairlineForRatio(3.0001)).toBe(false)
  })
})

describe('chatChipLook', () => {
  it('maps every tone on a dark look', () => {
    const look = chatChipLook({ tokens: tokens(COMPOSER), ground: DARK_GROUND, derived: DARK_DERIVED, accent: '#D8612F' })

    expect(look).toEqual({
      radius: 'var(--ak-r-full)',
      tones: {
        // #F7F6F2 on #0E1D60 is ~14:1: no hairline.
        neutral: { fill: '#F7F6F2', ink: '#151515', line: 'transparent' },
        subtle: { fill: 'transparent', ink: '#FFFFFFF2', line: '#FFFFFFA6' },
        accent: { fill: '#D8612F', ink: '#000000', line: 'transparent' }
      }
    })
  })

  it('maps every tone on a light look, with the hairline under a low-contrast fill', () => {
    const look = chatChipLook({
      tokens: tokens({ ...COMPOSER, fill: '#FFFFFF' }, 'md'),
      ground: LIGHT_GROUND,
      derived: LIGHT_DERIVED,
      accent: '#0E1D60'
    })

    expect(look).toEqual({
      radius: 'var(--ak-r-md)',
      tones: {
        neutral: { fill: '#FFFFFF', ink: '#151515', line: '#151515A6' },
        subtle: { fill: 'transparent', ink: '#151515F2', line: '#151515A6' },
        accent: { fill: '#0E1D60', ink: '#FFFFFF', line: 'transparent' }
      }
    })
  })

  it('switches the hairline at the 3:1 boundary against the ground base', () => {
    const white: LookPackGround = { tone: 'light', base: '#FFFFFF', layers: [] }
    // #949494 on white is 3.03:1, #959595 is 2.995:1.
    const above = chatChipLook({ tokens: tokens({ ...COMPOSER, fill: '#949494' }), ground: white, derived: LIGHT_DERIVED, accent: null })
    const below = chatChipLook({ tokens: tokens({ ...COMPOSER, fill: '#959595' }), ground: white, derived: LIGHT_DERIVED, accent: null })

    expect(above.tones.neutral.line).toBe('transparent')
    expect(below.tones.neutral.line).toBe('#151515A6')
  })

  it('uses the neutral row for accent when the look has no accent', () => {
    const look = chatChipLook({ tokens: tokens(COMPOSER), ground: DARK_GROUND, derived: DARK_DERIVED, accent: null })

    expect(look.tones.accent).toEqual(look.tones.neutral)
    expect(look.tones.accent).toEqual({ fill: '#F7F6F2', ink: '#151515', line: 'transparent' })
  })

  it.each([
    ['no chat tokens', null],
    ['no composer tokens', tokens(null)]
  ])('falls back to the ground’s inks and hairline with %s', (_, chatTokens) => {
    const dark = chatChipLook({ tokens: chatTokens, ground: DARK_GROUND, derived: DARK_DERIVED, accent: '#D8612F' })
    const light = chatChipLook({ tokens: chatTokens, ground: LIGHT_GROUND, derived: LIGHT_DERIVED, accent: '#D8612F' })

    expect(dark).toEqual({
      tones: {
        neutral: { fill: 'transparent', ink: '#FFFFFFFF', line: '#FFFFFFA6' },
        subtle: { fill: 'transparent', ink: '#FFFFFFF2', line: '#FFFFFFA6' },
        accent: { fill: 'transparent', ink: '#FFFFFFFF', line: '#FFFFFFA6' }
      }
    })
    expect(light.tones.neutral).toEqual({ fill: 'transparent', ink: '#151515FF', line: '#151515A6' })
    expect(light.tones.subtle).toEqual({ fill: 'transparent', ink: '#151515F2', line: '#151515A6' })
  })
})

describe('resolveConversationLook chip properties', () => {
  const moon = decodeLookPack(moonFixture)!

  const pack = (light: LookPackGround, dark: LookPackGround): LookPackPublished => ({
    ...moon,
    accent: { light: '#D8612F', dark: '#3355CC' },
    chat: { ...moon.chat!, background: { light, dark } },
    derived: { light: LIGHT_DERIVED, dark: DARK_DERIVED }
  })

  const app = (look: LookPackPublished): AppDescriptor => ({
    app: 'sample',
    app_id: look.publisher.kind === 'app' ? look.publisher.app_id : '00000000-0000-4000-8000-8cca3400b26b',
    app_version_id: '00000000-0000-4000-8000-8cca3400b26b',
    name: { en: 'Sample' },
    subtitle: null,
    description: null,
    icon: null,
    accent: null,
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
      user_id: '@app-sample:test',
      handle: 'sample_bot',
      display_name: 'Sample',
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

  const room: MatrixRoom = {
    id: '!sample:test',
    name: 'Sample',
    membership: 'join',
    encrypted: false,
    direct: true,
    participants: [
      { userId: '@owner:test', membership: 'join' },
      { userId: '@app-sample:test', membership: 'join' }
    ]
  }

  const snapshot = (apps: AppDescriptor[]): Pick<MatrixSnapshot, 'apps' | 'identity'> => ({
    identity: { userId: '@owner:test', deviceId: 'OWNER' },
    apps: { state: 'ready', apps, connections: {} }
  })

  it('measures against the ground base and accent of the active appearance', () => {
    // The light ground is near-white (#F7F6F2 fill under 3:1: hairline); the dark one is navy (none).
    const look = pack({ ...LIGHT_GROUND, base: '#FFFFFF' }, DARK_GROUND)
    const light = resolveConversationLook({ snapshot: snapshot([app(look)]), room, appearance: 'light' }).style
    const dark = resolveConversationLook({ snapshot: snapshot([app(look)]), room, appearance: 'dark' }).style

    expect(light).toMatchObject({
      '--look-chip-radius': 'var(--ak-r-full)',
      '--look-chip-neutral-fill': '#F7F6F2',
      '--look-chip-neutral-ink': '#151515',
      '--look-chip-neutral-line': '#151515A6',
      '--look-chip-subtle-ink': '#151515F2',
      '--look-chip-accent-fill': '#D8612F',
      '--look-chip-accent-ink': '#000000'
    })
    expect(dark).toMatchObject({
      '--look-chip-neutral-fill': '#F7F6F2',
      '--look-chip-neutral-line': 'transparent',
      '--look-chip-subtle-ink': '#FFFFFFF2',
      '--look-chip-subtle-line': '#FFFFFFA6',
      '--look-chip-accent-fill': '#3355CC',
      '--look-chip-accent-ink': '#FFFFFF'
    })
  })

  it('sets no chip properties without a look, so the Kit chips are unchanged', () => {
    const plain = { ...app(moon), look: null }
    const style = resolveConversationLook({ snapshot: snapshot([plain]), room, appearance: 'dark' }).style

    expect(Object.keys(style).filter(key => key.startsWith('--look-chip'))).toEqual([])
  })

  it('styles chips only through the look properties, scoped to a look and never to an app', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/chat-chips.css'), 'utf8')

    expect(css).toMatch(/\[data-atum-look='pack'\] \.atum-chat-chip \{[^}]*var\(--look-chip-neutral-fill\)/u)
    expect(css).toMatch(/\[data-tone='subtle'\] \{[^}]*var\(--look-chip-subtle-ink\)/u)
    expect(css).toMatch(/\[data-tone='accent'\] \{[^}]*var\(--look-chip-accent-ink\)/u)
    expect(css).not.toMatch(/composer-action|--look-accent/u)
  })
})
