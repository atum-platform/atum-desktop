import { describe, expect, it } from 'vitest'

import { type AppPageRoute, closePageTab, openPageTab, reconcilePageTabs } from './page-tabs'

const route = (id: string): AppPageRoute => ({ id, label: { en: id, vi: id }, icon: 'sparkles', session: 'required' })
const [home, shop, account] = [route('home'), route('shop'), route('account')]
const ids = (tabs: readonly { route: AppPageRoute }[]) => tabs.map(tab => tab.route.id)
const two = [{ route: home, purpose: 'page' as const }, { route: shop, purpose: 'page' as const }]

describe('app page tabs', () => {
  it('opens a page after the others, and never twice', () => {
    expect(ids(openPageTab(two, account, 'manage'))).toEqual(['home', 'shop', 'account'])
    expect(openPageTab(two, shop, 'page')).toBe(two)
  })

  it('makes an open page signed-only when it is opened as a role, and never the other way', () => {
    const signed = openPageTab(two, home, 'manage')
    expect(signed).toEqual([{ route: home, purpose: 'manage' }, two[1]])
    expect(openPageTab(signed, home, 'page')).toBe(signed)
  })

  it('closes to the left neighbour, and from the first page to the root', () => {
    expect(closePageTab(two, 'shop')).toEqual({ tabs: [two[0]], next: 'home' })
    expect(closePageTab(two, 'home')).toEqual({ tabs: [two[1]], next: null })
    expect(closePageTab(two, 'gone')).toEqual({ tabs: two, next: null })
  })

  it('keeps only what a fresh menu offers, stricter and never looser', () => {
    expect(reconcilePageTabs(two, { routes: [home, shop], manageIds: new Set() })).toBe(two)
    expect(ids(reconcilePageTabs(two, { routes: [shop], manageIds: new Set() }))).toEqual(['shop'])
    const latched = reconcilePageTabs(two, { routes: [home, shop], manageIds: new Set(['shop']) })
    expect(latched[1]).toEqual({ route: shop, purpose: 'manage' })
    // A later menu that omits the role leaves the page signed-only.
    expect(reconcilePageTabs(latched, { routes: [home, shop], manageIds: new Set() })).toBe(latched)
    expect(reconcilePageTabs(two, null)).toEqual([])
  })
})
