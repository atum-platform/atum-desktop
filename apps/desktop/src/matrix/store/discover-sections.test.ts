import { describe, expect, it } from 'vitest'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixRoom } from '../../../shared/matrix'

import {
  discoverAppInYourChats,
  discoverAppSections,
  discoverAppState,
  discoverHomeApps,
  discoverHomeRows,
  discoverItemSections,
  discoverItemState
} from './discover-sections'

let serial = 0

/** A catalog entry for an app no code has heard of: every decision must come from its data. */
function app(extra: Partial<AppDescriptor> = {}): AppDescriptor {
  serial += 1
  const id = `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`

  return {
    app: `unheard-of-${serial}`,
    app_id: id,
    app_version_id: id.replace('8000', '9000'),
    name: { en: `App ${serial}` },
    subtitle: null,
    description: null,
    icon: null,
    accent: null,
    affiliation: null,
    verified: false,
    availability: 'available',
    roster_default: false,
    roster_order: serial,
    supported_modes: ['direct'],
    matrix_room_context: null,
    has_surface: true,
    link: { mode: 'none', state: 'never_linked' },
    bot: null,
    ...extra
  }
}

const bot = (userId: string): NonNullable<AppDescriptor['bot']> => ({
  v: 1,
  user_id: userId,
  handle: 'bot',
  display_name: 'Bot',
  avatar: { url: '', sha256: 'a'.repeat(64) },
  device_generation: 1,
  device: null,
  state: 'active',
  groups: true,
  consent: 'accepted',
  disclosure_version: 1,
  open_route_id: 'chat',
  open_shared_memory: false,
  purchase_route_id: ''
})

function botRoom(entry: AppDescriptor, hidden = false): MatrixRoom {
  return {
    id: `!${entry.app}:test`,
    name: 'Bot',
    direct: true,
    appBot: { appId: entry.app_id, botUserId: entry.bot!.user_id, ...(hidden ? { hidden: true as const } : {}) }
  } as MatrixRoom
}

describe('which apps are in the person’s chats', () => {
  it('counts a linked account, a bot chat that was not deleted, and a sidebar row', () => {
    const linked = app({ link: { mode: 'external_account', state: 'linked' } })
    const chatted = app({ bot: bot('@chatted:test') })
    const deleted = app({ bot: bot('@deleted:test') })
    const pinned = app()
    const fresh = app({ bot: bot('@fresh:test') })
    const apps = [linked, chatted, deleted, pinned, fresh]

    const snapshot = {
      apps: { state: 'ready' as const, apps, connections: {} },
      appShortcuts: { [pinned.app_id]: { visibility: 'shown' as const, status: 'ready' as const } },
      rooms: [botRoom(chatted), botRoom(deleted, true)]
    }

    expect(apps.map(entry => discoverAppInYourChats(entry, snapshot))).toEqual([true, true, false, true, false])
  })

  it('never counts an app that cannot open', () => {
    const paused = app({ availability: 'unavailable', link: { mode: 'external_account', state: 'linked' } })

    expect(discoverAppInYourChats(paused, { rooms: [] })).toBe(false)
  })
})

describe('an app’s state', () => {
  it('reads coming soon, a way in, and whether the person has it, from catalog data', () => {
    expect(discoverAppState(app({ availability: 'unavailable', roster_state: 'coming_soon', has_surface: false }), false)).toBe(
      'coming_soon'
    )
    // Available, but nothing to open: no chat identity, screen, addressed chat or link.
    expect(discoverAppState(app({ has_surface: false }), false)).toBe('unavailable')
    // An official chat is always one Add away: its setup lives in the chat.
    expect(discoverAppState(app({ has_surface: false, bot: bot('@b:test') }), false)).toBe('add')
    expect(discoverAppState(app(), true)).toBe('in_chats')
    expect(discoverAppState(app(), false)).toBe('add')
  })

  it('sorts the shelf into state sections in shelf order, catalog order inside, and leaves empty ones out', () => {
    const soon = app({ availability: 'unavailable', roster_state: 'coming_soon', has_surface: false, roster_order: 0 })
    const later = app({ roster_order: 9 })
    const first = app({ roster_order: 1 })
    const add = app({ roster_order: 5 })
    const mine = new Set([later.app_id, first.app_id])
    const sections = discoverAppSections([soon, later, add, first], entry => mine.has(entry.app_id))

    expect(sections.map(section => [section.state, section.apps.map(entry => entry.app_id)])).toEqual([
      ['in_chats', [first.app_id, later.app_id]],
      ['add', [add.app_id]],
      ['coming_soon', [soon.app_id]]
    ])
    // The home takes the same order, three at most.
    expect(discoverHomeApps([soon, later, add, first], entry => mine.has(entry.app_id)).map(entry => entry.app_id)).toEqual([
      first.app_id,
      later.app_id,
      add.app_id
    ])
  })
})

describe('a Store item’s state', () => {
  it('is yours before it is coming soon: something owned is never filed as coming', () => {
    expect(discoverItemState(true, true)).toBe('ready')
    expect(discoverItemState(false, true)).toBe('coming_soon')
    expect(discoverItemState(false, false)).toBe('available')
  })

  it('puts sections in state order and keeps the shelf’s order inside each', () => {
    const items = [
      { id: 'a', state: 'available' as const },
      { id: 'b', state: 'coming_soon' as const },
      { id: 'c', state: 'ready' as const },
      { id: 'd', state: 'available' as const }
    ]

    expect(discoverItemSections(items, entry => entry.state).map(section => [section.state, section.items.map(entry => entry.id)])).toEqual([
      ['ready', ['c']],
      ['available', ['a', 'd']],
      ['coming_soon', ['b']]
    ])
  })

  it('shows on the home what can be acted on first, featured first, coming soon last, three at most', () => {
    const items = [
      { id: 'soon', state: 'coming_soon' as const, featured: true },
      { id: 'plain', state: 'available' as const, featured: false },
      { id: 'pick', state: 'available' as const, featured: true },
      { id: 'mine', state: 'ready' as const, featured: false },
      { id: 'more', state: 'available' as const, featured: false }
    ]

    expect(
      discoverHomeRows(
        items,
        entry => entry.state,
        entry => entry.featured
      ).map(entry => entry.id)
    ).toEqual(['pick', 'plain', 'mine'])
  })
})
