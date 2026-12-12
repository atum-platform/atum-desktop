import { describe, expect, it } from 'vitest'

import fallbackFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/fallback.json'
import legacyFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/legacy.published.json'
import navigationFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/navigation.json'
import noArtFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/no-art.published.json'
import pageBaseFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/page-base.published.json'
import moonLookFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import { APP_VIEW_FALLBACK_GROUND } from '../../../shared/app-view/ipc'
import { decodeLookPack, type LookPackPanelAppearance, type LookPackPublished } from '../../../shared/look-pack'

import { declaredPanelAppearance, panelAppearanceLook, resolveAppPanelLook } from './panel-look'

// look-pack v1.3 `panel_appearance`: page explicit > app explicit > legacy look. `light` dresses
// Atum's chrome in its light theme (dark ink), `dark` in its dark theme (light ink), `automatic`
// follows the outer Atum appearance.
const decoded = decodeLookPack(moonLookFixture)!
const bare: LookPackPublished = { ...decoded, panel: null, accent: null }

const pack = (panel_appearance: LookPackPanelAppearance | undefined, panel: LookPackPublished['panel'] = null) => ({
  look: { ...bare, panel, ...(panel_appearance ? { panel_appearance } : {}) }
})

const grounds = (light: string, dark: string | null): NonNullable<LookPackPublished['panel']> => ({
  derived: {},
  background: {
    light: { tone: 'light', base: light, layers: [] },
    dark: dark ? { tone: 'dark', base: dark, layers: [] } : null
  }
})

const policy: LookPackPanelAppearance = { default: 'dark', routes: { reports: 'light', chat: 'automatic' } }

describe('the declared panel appearance', () => {
  it('resolves exact route, then default, then legacy', () => {
    const look = pack(policy).look

    expect(declaredPanelAppearance(look, 'reports')).toEqual({ mode: 'light', source: 'page' })
    expect(declaredPanelAppearance(look, 'chat')).toEqual({ mode: 'automatic', source: 'page' })
    // An undeclared page and the app's home take the app's default.
    expect(declaredPanelAppearance(look, 'garden')).toEqual({ mode: 'dark', source: 'app' })
    expect(declaredPanelAppearance(look, null)).toEqual({ mode: 'dark', source: 'app' })

    // Exact ids only: never a prefix, a case fold or a prototype member.
    for (const id of ['Reports', 'report', 'reports/2024', 'toString', 'constructor']) {
      expect(declaredPanelAppearance(look, id)).toEqual({ mode: 'dark', source: 'app' })
    }

    // Routes without a default: undeclared pages keep the legacy look.
    expect(declaredPanelAppearance(pack({ routes: { reports: 'light' } }).look, 'garden')).toBeNull()
    expect(declaredPanelAppearance(pack(undefined).look, 'reports')).toBeNull()
    expect(declaredPanelAppearance(null, 'reports')).toBeNull()
  })

  it('lets page Automatic override a fixed app and follow the outer appearance', () => {
    for (const outer of ['light', 'dark'] as const) {
      expect(resolveAppPanelLook(pack(policy), outer, { routeId: 'chat' })).toMatchObject({
        appearance: outer,
        appearanceSource: 'page'
      })
      expect(resolveAppPanelLook(pack({ default: 'automatic' }), outer).appearance).toBe(outer)
    }
  })

  it('puts a light page under a dark app and window, and the inverse', () => {
    const light = resolveAppPanelLook(pack(policy), 'dark', { routeId: 'reports' })

    expect(light).toMatchObject({ appearance: 'light', pageTone: 'light', backing: true })
    expect(light.pageBase).toBe(APP_VIEW_FALLBACK_GROUND.light)
    expect(light.hostGround).toBe(APP_VIEW_FALLBACK_GROUND.light)

    const dark = resolveAppPanelLook(pack({ default: 'light', routes: { reports: 'dark' } }), 'light', { routeId: 'reports' })

    expect(dark).toMatchObject({ appearance: 'dark', pageTone: 'dark', backing: true })
    expect(dark.pageBase).toBe(APP_VIEW_FALLBACK_GROUND.dark)
  })

  it('needs no backing of its own when the declared appearance is the window’s', () => {
    const look = resolveAppPanelLook(pack({ default: 'dark' }), 'dark')

    expect(look).toMatchObject({ appearance: 'dark', pageTone: 'dark' })
    expect(look.backing).toBeUndefined()
    // The page keeps the window's own card for its first paint, as it does today.
    expect(look.pageBase).toBeUndefined()
    expect(look.hostGround).toBeUndefined()
  })

  it('restyles synchronously on a route change and on Back to the home', () => {
    const app = pack(policy)

    const steps = [null, 'reports', 'chat', 'garden', null].map(routeId =>
      resolveAppPanelLook(app, 'light', { routeId }).appearance
    )

    expect(steps).toEqual(['dark', 'light', 'light', 'dark', 'dark'])
  })

  it('keeps a page-only base without art for the web page, with Atum’s ground under its own states on a conflict', () => {
    const panel: LookPackPublished['panel'] = { background: null, derived: {}, page_base: { light: '#F7F6F2', dark: null } }
    const agree = resolveAppPanelLook(pack({ default: 'light' }, panel), 'dark')

    expect(agree).toMatchObject({ ground: null, appearance: 'light', pageBase: '#F7F6F2', hostGround: APP_VIEW_FALLBACK_GROUND.light, pageTone: 'light', backing: true })
    expect(agree.style['--app-panel-page-base']).toBe('#F7F6F2')

    const midtone = resolveAppPanelLook(pack({ default: 'light' }, {
      ...panel, page_base: { light: '#777777', dark: null }
    }), 'light')
    expect(midtone.pageBase).toBe('#777777')
    expect(midtone.hostGround).toBe(APP_VIEW_FALLBACK_GROUND.light)

    // A dark control backing above a paper page: the web page still paints its own base first.
    for (const outer of ['light', 'dark'] as const) {
      const conflict = resolveAppPanelLook(pack({ default: 'dark' }, panel), outer)

      expect(conflict).toMatchObject({ ground: null, appearance: 'dark', pageTone: 'dark', pageBase: '#F7F6F2' })
      expect(conflict.hostGround).toBe(APP_VIEW_FALLBACK_GROUND.dark)
      expect(conflict.style['--app-panel-host-ground']).toBe(APP_VIEW_FALLBACK_GROUND.dark)
      expect(conflict.backing).toBe(outer === 'light' ? true : undefined)
    }
  })

  it('paints the declared ground of the same tone and replaces one of the other tone with Atum’s card', () => {
    const both = pack({ default: 'dark', routes: { reports: 'light' } }, grounds('#F7EDE9', '#2A1F1D'))

    expect(resolveAppPanelLook(both, 'light')).toMatchObject({ appearance: 'dark', tone: 'dark' })
    expect(resolveAppPanelLook(both, 'light').style['--look-base']).toBe('#2A1F1D')
    expect(resolveAppPanelLook(both, 'dark', { routeId: 'reports' }).style['--look-base']).toBe('#F7EDE9')

    // A light-only pack fixed dark: the light art would carry dark ink under a dark host.
    const lightOnly = resolveAppPanelLook(pack({ default: 'dark' }, grounds('#F7EDE9', null)), 'light')

    expect(lightOnly).toMatchObject({ ground: null, appearance: 'dark', backing: true })
    expect(lightOnly.style['--look-base']).toBeUndefined()
    expect(lightOnly.style['--atum-ink']).toBeUndefined()
  })

  it('takes the accent of the declared appearance', () => {
    const look = { look: { ...pack({ default: 'dark' }).look, accent: { light: '#112233', dark: '#445566' } } }

    expect(resolveAppPanelLook(look, 'light').accent).toBe('#445566')
  })
})

describe('legacy compatibility and bad or removed data', () => {
  it('leaves every pack without a declaration exactly as before', () => {
    for (const panel of [null, grounds('#F7EDE9', '#2A1F1D'), grounds('#F7F6F2', null)]) {
      for (const outer of ['light', 'dark'] as const) {
        const legacy = resolveAppPanelLook({ look: { ...bare, panel } }, outer)

        expect(resolveAppPanelLook({ look: { ...bare, panel } }, outer, { routeId: 'reports' })).toEqual(legacy)
        expect(legacy.appearance).toBeUndefined()
        expect(legacy.backing).toBeUndefined()
      }
    }

    expect(resolveAppPanelLook({ look: undefined }, 'dark', { routeId: 'reports' })).toEqual({
      ground: null,
      tone: undefined,
      accent: null,
      style: {}
    })
  })

  it('ignores a route value that is not a mode even if it reaches the renderer', () => {
    const forged = pack({ default: 'light', routes: { reports: 'sepia' as never } })

    expect(resolveAppPanelLook(forged, 'dark', { routeId: 'reports' })).toMatchObject({ appearance: 'light', appearanceSource: 'app' })
  })

  it('keeps the catalog authoritative over a menu read from an older or removed look', () => {
    const current = pack({ default: 'light' }).look
    const stale = { ...pack({ default: 'dark' }).look, version: current.version - 1 }

    // Pack changed: the catalog's newer declaration wins over a stale or in-flight menu read.
    expect(panelAppearanceLook(current, stale)).toBe(current)
    expect(resolveAppPanelLook({ look: current }, 'dark', { workspaceLook: stale }).appearance).toBe('light')
    // Pack removed (or failed to decode): the legacy look, never the old appearance.
    expect(resolveAppPanelLook({ look: null }, 'light', { workspaceLook: stale }).appearance).toBeUndefined()
    // A catalog that has never carried a look defers to the workspace descriptor already read.
    expect(resolveAppPanelLook({ look: undefined }, 'light', { workspaceLook: stale }).appearance).toBe('dark')
    expect(resolveAppPanelLook({ look: undefined }, 'light', { workspaceLook: null }).appearance).toBeUndefined()
  })

  it('never reads the app slug or name: the same pack on any app gives the same appearance', () => {
    const look = pack(policy).look

    expect(resolveAppPanelLook({ look }, 'light', { routeId: 'reports' })).toEqual(
      resolveAppPanelLook({ look: { ...look, name: { en: 'Brand new app' } } }, 'light', { routeId: 'reports' })
    )
  })
})

// atum-platform spec/look-pack/v1.3 fixtures, vendored unmodified (shared/__fixtures__/look-pack-v1.3).
describe('Platform look-pack v1.3 conformance fixtures', () => {
  type Step = { event: string; pack: keyof typeof published | null; outer: 'light' | 'dark'; route: string | null; expected: 'light' | 'dark' | null }
  type Fallback = { preference: unknown; route: string; outer: 'light' | 'dark'; expected: 'light' | 'dark' | null }

  const published = { legacy: legacyFixture, 'no-art': noArtFixture, 'page-base': pageBaseFixture }

  it('runs navigation.json in order over the cached published packs', () => {
    for (const [index, step] of (navigationFixture as Step[]).entries()) {
      const look = step.pack ? decodeLookPack(published[step.pack]) : null

      expect(resolveAppPanelLook({ look }, step.outer, { routeId: step.route }).appearance ?? null, `${index} ${step.event}`).toBe(
        step.expected
      )
    }
  })

  it('puts the page-base home case on a dark control backing above its white page', () => {
    const look = resolveAppPanelLook({ look: decodeLookPack(pageBaseFixture) }, 'light', { routeId: 'home' })

    expect(look).toMatchObject({ appearance: 'dark', backing: true, pageBase: '#FFFFFF', pageTone: 'dark' })
    expect(look.hostGround).toBe(APP_VIEW_FALLBACK_GROUND.dark)
  })

  it('substitutes each fallback.json preference into the no-art pack before parsing', () => {
    for (const [index, item] of (fallbackFixture as Fallback[]).entries()) {
      const look = decodeLookPack({ ...noArtFixture, panel_appearance: item.preference })

      expect(resolveAppPanelLook({ look }, item.outer, { routeId: item.route }).appearance ?? null, String(index)).toBe(item.expected)
    }
  })

  it('renders every pack exactly as the legacy reader does once the sibling is ignored', () => {
    for (const raw of Object.values(published)) {
      const { panel_appearance: _ignored, ...legacy } = decodeLookPack(raw)!

      for (const outer of ['light', 'dark'] as const) {
        const prior = resolveAppPanelLook({ look: legacy }, outer, { routeId: 'reports' })

        expect(prior.appearance).toBeUndefined()
        expect(resolveAppPanelLook({ look: legacy }, outer)).toEqual(prior)
      }
    }

    // The legacy pack carries no declaration and keeps its page base and paper tone in both appearances.
    expect(resolveAppPanelLook({ look: decodeLookPack(legacyFixture) }, 'dark', { routeId: 'home' })).toMatchObject({
      pageBase: '#FFFFFF',
      pageTone: 'light'
    })
  })

  it('ignores the extension on a gallery (Atum-published) pack', () => {
    const gallery = decodeLookPack({ ...noArtFixture, publisher: { kind: 'atum' } })

    expect(gallery).not.toBeNull()
    expect(gallery).not.toHaveProperty('panel_appearance')
  })
})
