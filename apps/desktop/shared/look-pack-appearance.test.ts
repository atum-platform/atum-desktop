import { describe, expect, it } from 'vitest'

import moonFixture from './__fixtures__/look-pack-v1/fixtures/moon.published.json'
import { decodeLookPack, decodePanelAppearance } from './look-pack'

// look-pack v1.3 (additive): `panel_appearance` is a top-level sibling of `panel` under the
// unchanged `atum.look-pack/1` profile.
describe('look-pack v1.3 panel_appearance', () => {
  it('decodes the frozen shape beside panel, leaving the rest of the pack as it was', () => {
    const raw = { ...moonFixture, panel_appearance: { default: 'dark', routes: { reports: 'light', chat: 'automatic' } } }
    const pack = decodeLookPack(raw)!

    expect(pack.profile).toBe('atum.look-pack/1')
    expect(pack.panel_appearance).toEqual({ default: 'dark', routes: { reports: 'light', chat: 'automatic' } })
    expect({ ...pack, panel_appearance: undefined }).toEqual({ ...decodeLookPack(moonFixture), panel_appearance: undefined })
  })

  it('is absent when the pack declares none, so every older pack keeps its legacy look', () => {
    expect(decodeLookPack(moonFixture)).not.toHaveProperty('panel_appearance')
  })

  it('treats malformed declarations as none and never fails the pack', () => {
    for (const value of [null, 'dark', 3, [], ['dark'], {}, { default: 'sepia' }, { default: null, routes: [] }, { routes: { reports: 'dim' } }]) {
      expect(decodePanelAppearance(value), JSON.stringify(value)).toBeUndefined()
      const pack = decodeLookPack({ ...moonFixture, panel_appearance: value })
      expect(pack, JSON.stringify(value)).not.toBeNull()
      expect(pack).not.toHaveProperty('panel_appearance')
    }
  })

  it('drops only the bad part: a bad route value inherits, a bad default leaves the routes', () => {
    expect(decodePanelAppearance({ default: 'light', routes: { reports: 'DARK', chat: 'dark', '': 'dark' } })).toEqual({
      default: 'light',
      routes: { chat: 'dark' }
    })
    expect(decodePanelAppearance({ default: 'Light', routes: { reports: 'light' } })).toEqual({ routes: { reports: 'light' } })
    expect(decodePanelAppearance({ default: 'automatic', routes: 'reports' })).toEqual({ default: 'automatic' })
    // Additive members are stripped.
    expect(decodePanelAppearance({ default: 'dark', future: true })).toEqual({ default: 'dark' })
  })

  it('drops an oversized route map whole, keeping a valid default (1–128 routes)', () => {
    const routes = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`r${i}`, 'light']))

    expect(Object.keys(decodePanelAppearance({ routes: routes(128) })!.routes!)).toHaveLength(128)
    expect(decodePanelAppearance({ default: 'dark', routes: routes(129) })).toEqual({ default: 'dark' })
    expect(decodePanelAppearance({ routes: routes(129) })).toBeUndefined()
  })

  it('ignores the extension for a gallery (Atum-published) pack', () => {
    const pack = decodeLookPack({ ...moonFixture, publisher: { kind: 'atum' }, panel_appearance: { default: 'dark' } })

    expect(pack?.publisher.kind).toBe('atum')
    expect(pack).not.toHaveProperty('panel_appearance')
  })

  it('never resolves a route id through the object prototype', () => {
    const decoded = decodePanelAppearance(JSON.parse('{"routes":{"__proto__":"dark","constructor":"light"}}'))!

    expect(Object.getPrototypeOf(decoded.routes)).toBeNull()
    expect(Object.keys(decoded.routes!)).toEqual(['constructor'])
    expect(decodePanelAppearance({ routes: { toString: 'sepia' } })).toBeUndefined()
  })
})
