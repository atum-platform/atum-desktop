import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { parseAppDescriptor } from './app-catalog'
import { APP_MANAGE_NEGOTIATION_HEADER, APP_MANAGE_PROFILE, appManageRouteIds, decodeAppManage } from './app-manage'
import { decodeAppPanel } from './app-panel'
import { type AppManifestRoute, parseAppManifestResponse } from './app-view/protocol'

// Real-DB wire captures from atum-platform 7a6297b69 (#1196), read as the exact bytes the Shell sent.
const fixtures = resolve(__dirname, '__fixtures__/app-manage-v1')
const raw = (name: string): string => readFileSync(resolve(fixtures, name), 'utf8')
const wire = (name: string) => JSON.parse(raw(`wire/${name}.json`)) as Record<string, unknown>

/** The desktop workspace path, as `app-workspace.ts` decodes it. */
function decodeWorkspace(name: string, log?: (line: string) => void) {
  const body = wire(name)
  const app = parseAppDescriptor(body.descriptor)
  const surface = parseAppManifestResponse(body)

  return {
    app,
    surface,
    panel: decodeAppPanel(body.app_panel, surface.manifest.routes, app.bot?.open_route_id, log),
    manage: decodeAppManage(body.app_manage, surface.manifest.routes, app.bot?.open_route_id, log)
  }
}

describe('atum.app-manage/1 constants', () => {
  it('mirrors the platform profile and header names', () => {
    expect(APP_MANAGE_PROFILE).toBe('atum.app-manage/1')
    expect(APP_MANAGE_NEGOTIATION_HEADER).toBe('Atum-App-Manage-Profile')
  })
})

describe('real desktop wire bytes', () => {
  it('decodes both roles with the manage header and keeps the pages exactly as declared', () => {
    const log = vi.fn()
    const { manage, panel, surface } = decodeWorkspace('desktop-manifest-manage', log)

    expect(manage).toEqual({ accountRouteId: 'account', settingsRouteId: 'settings' })
    expect(panel).toEqual({ pages: [{ routeId: 'home', glyph: 'house' }] })
    expect(surface.manifest.routes.map(route => route.id)).toEqual(['home', 'account', 'settings', 'help', 'top-up'])
    expect(log).not.toHaveBeenCalled()
  })

  it('has no app_manage without the header, and the same manifest and pages otherwise', () => {
    const without = decodeWorkspace('desktop-manifest-no-manage-header')
    const withHeader = decodeWorkspace('desktop-manifest-manage')

    expect(wire('desktop-manifest-no-manage-header')).not.toHaveProperty('app_manage')
    expect(without.manage).toBeNull()
    expect(without.panel).toEqual(withHeader.panel)
    expect(without.surface.manifest).toEqual(withHeader.surface.manifest)
    expect(without.app).toEqual(withHeader.app)
  })

  it('carries only the role the platform kept when one was dropped as session-free', () => {
    expect(decodeWorkspace('desktop-manifest-dropped-session-free').manage).toEqual({ accountRouteId: 'account' })
  })

  it('omits roles for a Bot API app on the v1 launch profile (R3-A1) and decodes them for v2', () => {
    const v1 = decodeWorkspace('desktop-manifest-bot-api-v1-dropped')
    const v2 = decodeWorkspace('desktop-manifest-bot-api-v2-manage')

    expect(v1.app.bot?.transport_mode).toBe('bot_api')
    expect(v1.surface.manifest.launch?.profile).toBe('atum.app-launch/1')
    expect(v1.manage).toBeNull()
    expect(v2.surface.manifest.launch?.profile).toBe('atum.app-launch/2')
    expect(v2.manage).toEqual({ accountRouteId: 'account', settingsRouteId: 'settings' })
    expect(v2.panel?.pages.map(page => page.routeId)).toEqual(['home'])
  })

  it('reads the iOS captures without trusting anything beyond the desktop rule', () => {
    // Same decoder, the phone's bytes: a reviewed variant id is still a session-required menu route.
    const review = wire('ios-manifest-review-manage')
    const surface = parseAppManifestResponse(review)
    const manage = decodeAppManage(review.app_manage, surface.manifest.routes, 'chat')

    for (const id of appManageRouteIds(manage)) {
      expect(surface.manifest.routes.find(route => route.id === id)).toMatchObject({ session: 'required' })
    }

    expect(wire('ios-manifest-manage-without-review')).not.toHaveProperty('app_manage')
  })

  it('omits roles for the iOS Bot API v1 capture (R3-A1) and decodes them from the iOS v2 capture', () => {
    const log = vi.fn()
    const v1 = decodeWorkspace('ios-manifest-bot-api-v1-dropped', log)
    const v2 = decodeWorkspace('ios-manifest-bot-api-v2-manage', log)

    expect(wire('ios-manifest-bot-api-v1-dropped')).not.toHaveProperty('app_manage')
    expect(v1.app.bot?.transport_mode).toBe('bot_api')
    expect(v1.surface.manifest.launch?.profile).toBe('atum.app-launch/1')
    expect(v1.manage).toBeNull()
    expect(v1.panel).toBeNull()

    expect(v2.app.bot?.transport_mode).toBe('bot_api')
    expect(v2.surface.manifest.launch?.profile).toBe('atum.app-launch/2')
    expect(v2.manage).toEqual({ accountRouteId: 'account-reader', settingsRouteId: 'settings' })
    expect(v2.panel?.pages.map(page => page.routeId)).toEqual(['home'])
    // The same routes either way: only the negotiated roles differ.
    expect(v2.surface.manifest.routes).toEqual(v1.surface.manifest.routes)
    expect(log).not.toHaveBeenCalled()
  })

  it('has no roles in the iOS capture whose unlisted roles were dropped, and keeps its pages', () => {
    const log = vi.fn()
    const dropped = decodeWorkspace('ios-manifest-dropped-unlisted', log)

    expect(wire('ios-manifest-dropped-unlisted')).not.toHaveProperty('app_manage')
    expect(dropped.manage).toBeNull()
    expect(dropped.panel).toBeNull()
    expect(dropped.surface.manifest.routes.map(route => route.id)).toEqual(['home'])
    expect(log).not.toHaveBeenCalled()
  })
})

describe('schema fixtures refused safely (the manifest and its pages stay intact)', () => {
  const routes = parseAppManifestResponse(wire('desktop-manifest-manage')).manifest.routes
  const withChat: AppManifestRoute[] = [
    ...routes,
    { id: 'chat', label: { vi: 'Trò chuyện', en: 'Chat' }, icon: 'chat', path: '/chat', placements: ['menu'], session: 'required' }
  ]

  it('accepts the valid fixture', () => {
    expect(decodeAppManage(JSON.parse(raw('valid.json')), withChat, 'chat')).toEqual({
      accountRouteId: 'account',
      settingsRouteId: 'settings'
    })
  })

  it.each([
    ['unknown-route.json'],
    ['composer-only-route.json'],
    ['session-free-route.json'],
    ['open-route.json'],
    ['duplicate-role.json'],
    ['empty.json']
  ])('refuses %s with one closed log line and no raw input', name => {
    const log = vi.fn()

    expect(decodeAppManage(JSON.parse(raw(name)), withChat, 'chat', log)).toBeNull()
    expect(log.mock.calls).toEqual([['app_manage ignored reason=invalid']])
  })

  it.each([
    ['another profile', { profile: 'atum.app-manage/2', account_route_id: 'account' }],
    ['an unknown key', { profile: APP_MANAGE_PROFILE, account_route_id: 'account', billing_route_id: 'settings' }],
    ['a malformed id', { profile: APP_MANAGE_PROFILE, account_route_id: 'Account' }],
    ['a non-object', 'account'],
    ['null', null]
  ])('refuses %s', (_label, value) => {
    expect(decodeAppManage(value, withChat, 'chat')).toBeNull()
  })

  it('is absent, not refused, when the Shell sent nothing', () => {
    const log = vi.fn()

    expect(decodeAppManage(undefined, withChat, 'chat', log)).toBeNull()
    expect(log).not.toHaveBeenCalled()
  })
})
