import { afterEach, describe, expect, it, vi } from 'vitest'

import { $atumAppCatalog, appIsComingSoon, clearAtumAppCatalog, type DesktopAppCatalogEntry, refreshAtumAppCatalog } from './atum-app-catalog'

const entry = (app: string, extra: Partial<DesktopAppCatalogEntry> = {}): DesktopAppCatalogEntry => ({
  app,
  app_id: `00000000-0000-4000-8000-a${app.length.toString().padStart(11, '0')}`,
  app_version_id: '00000000-0000-4000-8000-0000000000a9',
  name: { en: app, vi: app },
  subtitle: null,
  icon: null,
  verified: false,
  availability: 'unavailable',
  supported_modes: [],
  link: { mode: 'none', state: 'never_linked' },
  ...extra
})

afterEach(() => {
  clearAtumAppCatalog()
  delete (window as unknown as { hermesDesktop?: unknown }).hermesDesktop
})

describe('app catalog bridge', () => {
  // The public build ships no producer for this bridge (see atum-app-catalog.ts); the shipped
  // Discover path is covered in matrix/app-roster.test.ts. These pin the renderer-side contract only.
  it('keeps roster_state when a bridge producer returns it', async () => {
    const apps = [entry('placeholder', { roster_state: 'coming_soon' }), entry('native', { roster_state: 'available' }), entry('surface')]
    const catalog = vi.fn().mockResolvedValue({ apps })
    ;(window as unknown as { hermesDesktop: { appSurface: { catalog: typeof catalog } } }).hermesDesktop = { appSurface: { catalog } }

    await refreshAtumAppCatalog('a')

    const state = $atumAppCatalog.get()
    expect(state.apps.map(app => [app.app, app.roster_state])).toEqual([
      ['placeholder', 'coming_soon'],
      ['native', 'available'],
      ['surface', undefined]
    ])
  })

  it('treats only roster_state coming_soon as a placeholder, never zero modes alone', () => {
    expect(appIsComingSoon(entry('placeholder', { roster_state: 'coming_soon' }))).toBe(true)
    expect(appIsComingSoon(entry('surface'))).toBe(false)
    expect(appIsComingSoon(entry('native', { roster_state: 'available' }))).toBe(false)
  })
})
