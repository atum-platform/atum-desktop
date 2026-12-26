import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  APP_PANEL_CONTEXT_CONTENT_KEY,
  APP_PANEL_CONTEXT_PROFILE,
  appPanelContextRoute,
  decodeAppPanelContextGrant,
  isAppPanelContextLabel,
  isAppPanelContextPath,
  isAppPanelGuestHello,
  parseAppPanelContextContent,
  parseAppPanelContextIntent,
  parseAppPanelGuestContext
} from './app-panel-context'

const fixtures = path.join(__dirname, '__fixtures__/panel-context-v1')
const fixture = (name: string) => JSON.parse(readFileSync(path.join(fixtures, name), 'utf8'))
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

const REPORT = '3f2b6c1e-7a54-4d0e-9a51-0c2f6d1b8e77'
const content = () => fixture('matrix.event.json')[APP_PANEL_CONTEXT_CONTENT_KEY]

describe('panel context wire', () => {
  it('refuses inherited fields, symbols and non-enumerable unknown fields', () => {
    const hello = { profile: 'atum.panel/1', type: 'hello' }

    expect(isAppPanelGuestHello(Object.assign(Object.create(null), hello))).toBe(true)
    expect(isAppPanelGuestHello(Object.create(Object.assign(Object.create(null), hello)))).toBe(false)
    expect(isAppPanelGuestHello({ ...hello, [Symbol('extra')]: true })).toBe(false)
    expect(isAppPanelGuestHello(Object.defineProperty({ ...hello }, 'extra', { value: 1 }))).toBe(false)
  })

  it('reads the pinned public examples unchanged', () => {
    const guest = fixture('guest.context.json')

    expect(parseAppPanelGuestContext(guest)).toEqual(guest)
    expect(parseAppPanelContextContent(content())).toEqual(content())
    const route = fixture('matrix.route-only.json')[APP_PANEL_CONTEXT_CONTENT_KEY]
    expect(parseAppPanelContextContent(route)).toEqual(route)
  })

  it.each(readdirSync(path.join(fixtures, 'reject')))('drops %s whole', name => {
    const { kind, value } = fixture(`reject/${name}`)

    expect(['guest', 'matrix']).toContain(kind)
    expect(kind === 'guest' ? parseAppPanelGuestContext(value) : parseAppPanelContextContent(value)).toBeNull()
  })

  it.each(readdirSync(fixtures).filter(name => name.startsWith('reject-')))('drops the platform pack’s %s', name => {
    const value = fixture(name)

    // `reject-matrix-*` is a whole Matrix message; everything else is what a page posted.
    expect(
      name.startsWith('reject-matrix-')
        ? parseAppPanelContextContent(value[APP_PANEL_CONTEXT_CONTENT_KEY])
        : parseAppPanelGuestContext(value)
    ).toBeNull()
  })

  it('accepts 512 bytes and refuses 513, for both envelopes', () => {
    // Every field stays inside its own bound; only the total moves.
    const matrix = (path: string) => ({
      ...content(),
      path,
      entity: { kind: 'k'.repeat(32), id: 'i'.repeat(64), label: 'ộ'.repeat(40) }
    })

    const fill = (build: (path: string) => unknown, size: number) => {
      const missing = size - bytes(build('/'))
      const value = `/${'a'.repeat(missing)}`.replace(/(a{60})a(?=a)/g, '$1/')
      expect(isAppPanelContextPath(value)).toBe(true)

      return build(value)
    }

    for (const [size, accepted] of [[512, true], [513, false]] as const) {
      const value = fill(matrix, size)
      expect(bytes(value)).toBe(size)
      expect(parseAppPanelContextContent(value) !== null).toBe(accepted)

      const guest = fill(
        path => ({ ...fixture('guest.context.json'), context: { path, entity: matrix(path).entity } }),
        size
      )

      expect(bytes(guest)).toBe(size)
      expect(parseAppPanelGuestContext(guest) !== null).toBe(accepted)
    }
  })

  it('holds the label rules', () => {
    for (const label of ['F', 'Báo cáo tuần 51', '📈 FPT', 'a'.repeat(31), '😀'.repeat(48)]) {
      expect(isAppPanelContextLabel(label), label).toBe(true)
    }

    for (const label of [
      '',
      '😀'.repeat(49),
      'a'.repeat(32),
      `mã ${'A1_-'.repeat(8)}`,
      'a<b',
      'a>b',
      'x://y',
      'a\u0000b',
      'a\nb',
      'a\u202eb',
      'a\u200bb',
      'a\u2028b',
      'a\u2029b',
      'a\ud800b',
      'Ba\u0301o ca\u0301o',
      7
    ]) {
      expect(isAppPanelContextLabel(label), JSON.stringify(label)).toBe(false)
    }
  })

  it('takes a pathname only', () => {
    for (const value of ['/', '/a', '/a/b.c/d~e', `/${'a'.repeat(64)}`]) {
      expect(isAppPanelContextPath(value), value).toBe(true)
    }

    for (const value of ['', 'a', '//a', '/a/', '/a?b', '/a#b', '/a%20b', '/..', '/a/./b', `/${'a'.repeat(65)}`,
      '/a/b/c/d/e/f/g/h/i', `/${Array.from({ length: 3 }, () => 'a'.repeat(60)).join('/')}`]) {
      expect(isAppPanelContextPath(value), value).toBe(false)
    }
  })

  it('refuses non-JSON structures', () => {
    class Trap {
      v = 1
    }

    expect(parseAppPanelContextContent(Object.assign(new Trap(), content()))).toBeNull()
    expect(parseAppPanelContextContent([content()])).toBeNull()
    expect(parseAppPanelContextContent({ ...content(), [Symbol('x')]: 1 })).toBeNull()
    expect(parseAppPanelContextContent({ ...content(), path: undefined })).toBeNull()
    expect(isAppPanelGuestHello({ profile: 'atum.panel/1', type: 'hello' })).toBe(true)
    expect(isAppPanelGuestHello({ profile: 'atum.panel/1', type: 'hello', nonce: 'x' })).toBe(false)
  })

  it('takes exactly three opaque fields from the renderer', () => {
    const intent = { appId: content().app_id, viewId: 'view-1', revision: REPORT }

    expect(parseAppPanelContextIntent(intent)).toEqual(intent)
    expect(parseAppPanelContextIntent({ ...intent, path: '/bao-cao' })).toBeNull()
    expect(parseAppPanelContextIntent({ appId: intent.appId, viewId: 'view-1' })).toBeNull()
    expect(parseAppPanelContextIntent({ ...intent, revision: '/bao-cao' })).toBeNull()
  })
})

describe('panel context route policy', () => {
  const routes = [
    { id: 'chat', path: '/chat' },
    { id: 'market', path: '/atum/market' },
    { id: 'reports', path: '/bao-cao' },
    { id: 'readings', path: '/readings' },
    { id: 'private', path: '/bao-cao/rieng-tu' }
  ]

  const TAYLOR = '00000000-0000-4000-8000-000000000005'
  const ANDY = '00000000-0000-4000-8000-000000000003'
  const MOON = '00000000-0000-4000-8000-000000000002'
  const eligible = ['market', 'reports', 'readings']

  const at = (path: string, list = routes, appId = ANDY, launchPath: string | null = '/enter') =>
    appPanelContextRoute(path, list, { appId, launchPath, routeIds: eligible })

  it('shares a page root and only that app’s reviewed detail pages below it', () => {
    expect(at('/atum/market')).toEqual({ routeId: 'market', path: '/atum/market' })
    expect(at('/atum/market/FPT', routes, TAYLOR)).toEqual({ routeId: 'market', path: '/atum/market/FPT' })
    expect(at(`/bao-cao/${REPORT}`)).toEqual({ routeId: 'reports', path: `/bao-cao/${REPORT}` })

    for (const kind of ['', 'charts/', 'compat/', 'luanmenh/']) {
      const path = `/readings/${kind}${REPORT}`
      expect(at(path, routes, MOON)).toEqual({ routeId: 'readings', path })
      // The same address under another app is still a record's address.
      expect(at(path)).toEqual({ routeId: 'readings' })
    }

    for (const [path, appId] of [
      ['/atum/market/fpt', TAYLOR], ['/atum/market/FPT/x', TAYLOR], ['/bao-cao/', ANDY], ['/bao-cao/tuan-51', ANDY],
      [`/bao-cao/${REPORT.toUpperCase()}`, ANDY], [`/readings/share/${REPORT}`, MOON]
    ] as const) {
      expect(at(path, routes, appId)?.path, path).toBeUndefined()
      expect(at(path, routes, appId)?.routeId, path).toBeTruthy()
    }
  })

  it('refuses excluded, nested, sibling-prefixed, tied and unmatched pages', () => {
    expect(at('/chat')).toBeNull()
    expect(at('/bao-cao/rieng-tu/a')).toBeNull()
    expect(at('/bao-cao-khac')).toBeNull()
    expect(at('/')).toBeNull()
    expect(at('/bao-cao', [...routes, { id: 'reports-2', path: '/bao-cao/' }])).toBeNull()
    expect(at('/auth/callback', [{ id: 'reports', path: '/auth/callback' }])).toBeNull()
    expect(at('/bao-cao', routes, ANDY, '/bao-cao')).toBeNull()
    expect(at(`/bao-cao/${REPORT}`, routes, ANDY, '/bao-cao')).toBeNull()
  })

  it('grants declared pages only, and nothing for a malformed sibling', () => {
    const menu = routes.map(route => ({ ...route, placements: ['menu'] }))

    const input = {
      appId: 'app',
      appVersionId: 'version',
      routes: [
        ...menu,
        { id: 'compose', path: '/soan', placements: ['composer'] },
        { id: 'login', path: '/login', placements: ['menu'] },
        { id: 'top_up', path: '/nap', placements: ['menu'] },
        { id: 'shop', path: '/x/pricing', placements: ['menu'] },
        { id: 'under', path: '/bao-cao/moi', placements: ['menu'] },
        { id: 'account', path: '/tai-khoan', placements: ['menu'] }
      ],
      pageRouteIds: ['chat', 'market', 'reports', 'compose', 'login', 'account', 'top_up', 'shop', 'under'],
      launchPath: '/bao-cao',
      excludedRouteIds: ['chat', null, 'account']
    }

    const profile = { profile: APP_PANEL_CONTEXT_PROFILE }

    expect(decodeAppPanelContextGrant(profile, input)).toEqual({
      appId: 'app', appVersionId: 'version', routeIds: ['market'], launchPath: '/bao-cao'
    })
    // A reviewed app may name its reviewed pages only, whatever else it declares.
    expect(decodeAppPanelContextGrant(profile, { ...input, appId: TAYLOR })?.routeIds).toEqual(['market'])
    expect(decodeAppPanelContextGrant(profile, { ...input, appId: ANDY })).toBeNull()
    expect(decodeAppPanelContextGrant(undefined, input)).toBeNull()

    for (const bad of [null, {}, 'atum.panel-context/1', { profile: 'atum.panel-context/2' }, { ...profile, routes: ['chat'] }]) {
      expect(decodeAppPanelContextGrant(bad, input)).toBeNull()
    }

    expect(decodeAppPanelContextGrant(profile, { ...input, pageRouteIds: ['chat'] })).toBeNull()
  })
})
