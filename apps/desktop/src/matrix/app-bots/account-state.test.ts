import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { AppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixAppConnection } from '../../../shared/matrix-apps'

import {
  accountView,
  BOT_API_WITHDRAW_ENFORCED,
  cleanupLine,
  disconnectOutcome,
  type DisconnectRecord,
  disconnectRecord,
  mergeDisconnect,
  permissionView,
  unknownDisconnect,
  withdrawnV2Shown,
  withdrawOutcome
} from './account-state'

const bot = {
  v: 1 as const, user_id: '@app-x:test', handle: 'x', display_name: 'X',
  avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
  device: null, state: 'active' as const, groups: false, consent: 'accepted' as const, disclosure_version: 1,
  open_route_id: 'chat', open_shared_memory: false, purchase_route_id: 'buy'
}

const app = (
  link: AppDescriptor['link'] = { mode: 'external_account', state: 'linked' },
  extra: Partial<AppDescriptor['bot']> | null = {}
): Pick<AppDescriptor, 'app' | 'bot' | 'has_history' | 'link'> => ({
  app: 'zz-any-app',
  has_history: false,
  link,
  bot: extra === null ? null : { ...bot, ...extra }
})

const status = (
  consent: AppBotStatus['consent']['state'],
  link: AppBotStatus['link']['state'] = 'linked',
  more: Partial<AppBotStatus> & { ready?: boolean; available?: boolean; version?: number } = {}
): AppBotStatus => ({
  profile: 'atum.app-bot-status/1',
  consent: { state: consent, disclosure_version: more.version ?? 1 },
  link: { state: link, ready: more.ready ?? link === 'linked', available: more.available ?? true },
  ...(more.guest ? { guest: more.guest } : {})
})

const ok = <T>(value: T, round?: number) => ({ status: 'ok' as const, value, ...(round === undefined ? {} : { round }) })

const connection = (state: MatrixAppConnection['state'], extra: Partial<MatrixAppConnection> = {}): MatrixAppConnection => ({
  state,
  connectionRequired: true,
  available: true,
  readiness: state === 'linked' ? 'ready' : 'not_linked',
  ...extra
})

const record = (extra: Partial<DisconnectRecord> = {}): DisconnectRecord => ({
  unlink: 'unlinked',
  proxyCleanup: 'complete',
  localCleanup: 'complete',
  connection: connection('unlinked', { cleanup: 'complete' }),
  observedAfter: true,
  announce: true,
  ...extra
})

const base = { connection: null, record: undefined, busy: false }

describe('the Atum connection rows (plan §4.5)', () => {
  it('is hidden for an app that declares no connection', () => {
    expect(accountView({ ...base, app: app({ mode: 'none', state: 'never_linked' }), status: ok(status('accepted')) })).toEqual({
      kind: 'hidden'
    })
  })

  it('loads, then says it cannot check, and never draws a failed read as not connected', () => {
    expect(accountView({ ...base, app: app(), status: { status: 'loading' } }).kind).toBe('loading')
    expect(accountView({ ...base, app: app(), status: { status: 'failed' } })).toEqual({ kind: 'cantCheck' })
  })

  it('shows a cached state as stale after a failed read, with no destructive action', () => {
    const view = accountView({ ...base, app: app(), status: { status: 'failed', cached: status('accepted') } })

    expect(view).toMatchObject({ kind: 'state', state: 'connected', stale: true, disconnectOffered: false })
  })

  it.each([
    ['ready', { ready: true }, 'connected'],
    ['pending', { ready: false }, 'finishing'],
    ['unavailable', { available: false }, 'needsAttention']
  ] as const)('offers Disconnect in the linked %s row', (_name, link, state) => {
    expect(accountView({ ...base, app: app(), status: ok(status('accepted', 'linked', link)) })).toMatchObject({
      kind: 'state',
      state,
      disconnectOffered: true
    })
  })

  it.each([
    ['never linked', 'never_linked', {}, 'notConnected'],
    ['never linked on a Bot API app', 'never_linked', { transport_mode: 'bot_api' }, 'notConnectedBotApi'],
    ['unlinked', 'unlinked', {}, 'disconnected']
  ] as const)('offers no action when %s', (_name, link, botExtra, state) => {
    expect(
      accountView({ ...base, app: app({ mode: 'external_account', state: link }, botExtra), status: ok(status('required', link)) })
    ).toMatchObject({ kind: 'state', state, disconnectOffered: false })
  })

  it('shows guest use once consent is current, linked or not before', () => {
    const guest = { guest: { enabled: true, state: 'ready' as const } }

    for (const link of ['never_linked', 'unlinked'] as const) {
      expect(
        accountView({ ...base, app: app({ mode: 'external_account', state: link }, { guest_enabled: true }), status: ok(status('accepted', link, guest)) })
      ).toMatchObject({ kind: 'state', state: 'guest', disconnectOffered: false })
    }

    // Consent to an older disclosure is not current: not guest.
    expect(
      accountView({
        ...base,
        app: app({ mode: 'external_account', state: 'unlinked' }, { guest_enabled: true }),
        status: ok(status('accepted', 'unlinked', { ...guest, version: 0 }))
      })
    ).toMatchObject({ state: 'disconnected' })
  })

  it('draws the provider receipt from the connection read: finishing and not confirmed differ', () => {
    for (const cleanup of ['pending', 'unconfirmed'] as const) {
      const view = accountView({
        app: app({ mode: 'external_account', state: 'unlinked' }),
        status: ok(status('required', 'unlinked')),
        connection: ok(connection('unlinked', { cleanup })),
        record: record({ connection: connection('unlinked', { cleanup }) }),
        busy: false
      })

      expect(view).toMatchObject({ kind: 'state', state: 'disconnected', receipt: cleanup })
    }
  })

  it('never picks one of two fresh reads of the same check that disagree about the link', () => {
    expect(
      accountView({
        app: app(),
        status: ok(status('accepted', 'linked'), 7),
        connection: ok(connection('unlinked', { cleanup: 'complete' }), 7),
        record: record(),
        busy: false
      })
    ).toMatchObject({ kind: 'unknown' })
  })

  // Review R1 P1-1: reads from different moments are not a disagreement; the connection read wins.
  it('compares only reads from the same check, and takes the link from the connection read', () => {
    expect(
      accountView({
        app: app(),
        status: ok(status('accepted', 'linked'), 8),
        connection: ok(connection('unlinked', { cleanup: 'complete' }), 7),
        record: undefined,
        busy: false
      })
    ).toMatchObject({ kind: 'state', state: 'disconnected' })
  })

  it('draws a dead-lettered receipt (linked, unavailable, available) as needing attention, not finishing', () => {
    const flattened = { ...status('accepted', 'linked'), link: { state: 'linked' as const, ready: false, available: true } }

    expect(
      accountView({
        app: app(),
        status: ok(flattened, 3),
        connection: ok(connection('linked', { readiness: 'unavailable', available: true }), 3),
        record: undefined,
        busy: false
      })
    ).toMatchObject({ kind: 'state', state: 'needsAttention', disconnectOffered: true })
  })

  it('shows nothing from the status while the connection read is under way, and never acts on a partial view', () => {
    const fresh = ok(status('accepted', 'linked'))

    expect(accountView({ app: app(), status: fresh, connection: { status: 'loading' }, record: undefined, busy: false })).toEqual({
      kind: 'loading'
    })
    expect(
      accountView({ app: app(), status: fresh, connection: { status: 'failed' }, record: undefined, busy: false })
    ).toMatchObject({ kind: 'state', state: 'connected', stale: true, disconnectOffered: false })
  })

  it('reads an app without a bot from the catalog the workspace keeps', () => {
    expect(accountView({ ...base, app: app({ mode: 'external_account', state: 'linked' }, null), status: null })).toMatchObject({
      kind: 'state',
      state: 'connected',
      disconnectOffered: true
    })
  })
})

describe('Disconnect outcomes (plan §4.2, R3-B)', () => {
  it('confirms only a committed POST answer; anything else is unknown, never "not done"', () => {
    expect(disconnectOutcome({ unlink: 'unlinked' })).toBe('confirmed')
    expect(disconnectOutcome({ unlink: 'never_linked' })).toBe('confirmed')
    expect(disconnectOutcome({ unlink: 'unknown' })).toBe('unknown')
  })

  it('says "couldn’t confirm" until something has been read after the attempt', () => {
    expect(accountView({ ...base, app: app(), status: ok(status('accepted')), record: unknownDisconnect() })).toEqual({
      kind: 'unknown',
      cleanup: 'pending'
    })
  })

  it('POST unconfirmed + GET complete: shows the observed state and announces no success', () => {
    const view = accountView({
      app: app({ mode: 'external_account', state: 'unlinked' }),
      status: ok(status('required', 'unlinked')),
      connection: ok(connection('unlinked', { cleanup: 'complete' })),
      record: disconnectRecord({
        unlink: 'unknown',
        receipt: 'complete',
        proxyCleanup: 'unknown',
        localCleanup: 'complete',
        connection: connection('unlinked', { cleanup: 'complete' })
      }),
      busy: false
    })

    expect(view).toMatchObject({ kind: 'state', state: 'disconnected', outcome: null, receipt: null, cleanup: 'pending' })
  })

  it('lost POST + a successful read still showing the link: "couldn’t confirm, still connected", and Disconnect again', () => {
    const view = accountView({
      ...base,
      app: app(),
      status: ok(status('accepted', 'linked')),
      record: { ...unknownDisconnect(), observedAfter: true }
    })

    expect(view).toMatchObject({ kind: 'state', state: 'connected', outcome: 'notDone', disconnectOffered: true })
  })

  it('describes only the clean-up actually confirmed', () => {
    expect(cleanupLine(record())).toBe('confirmed')
    expect(cleanupLine(record({ proxyCleanup: 'not_reported' }))).toBeNull()
    expect(cleanupLine(record({ localCleanup: 'unconfirmed' }))).toBe('pending')

    for (const proxyCleanup of ['pending', 'unconfirmed', 'unknown'] as const) {
      expect(cleanupLine(record({ proxyCleanup }))).toBe('pending')
    }
  })

  it('keeps unknown proxy clean-up pending across a successful connection read', () => {
    const pending = record({ proxyCleanup: 'unknown', unlink: 'unlinked' })

    const view = accountView({
      app: app({ mode: 'external_account', state: 'unlinked' }),
      status: ok(status('required', 'unlinked')),
      connection: ok(connection('unlinked', { cleanup: 'complete' })),
      record: pending,
      busy: false
    })

    // Only a read-only Check again: nothing is re-sent from here (review R1 P1-2).
    expect(view).toMatchObject({ kind: 'state', receipt: null, cleanup: 'pending', recheck: true, outcome: 'done' })
    expect(view).not.toHaveProperty('cleanupRetry')
  })

  it('lets a later attempt confirm clean-up, but never lets an answer that reports nothing clear it', () => {
    const earlier = record({ proxyCleanup: 'unknown' })

    expect(mergeDisconnect(earlier, record({ proxyCleanup: 'not_reported' })).proxyCleanup).toBe('unknown')
    expect(mergeDisconnect(earlier, record({ proxyCleanup: 'complete' })).proxyCleanup).toBe('complete')
    expect(mergeDisconnect(record({ localCleanup: 'unconfirmed' }), record()).localCleanup).toBe('complete')
  })

  it('announces nothing for a record restored after a remount', () => {
    const view = accountView({
      ...base,
      app: app({ mode: 'external_account', state: 'unlinked' }),
      status: ok(status('required', 'unlinked')),
      record: { ...record({ proxyCleanup: 'unknown' }), announce: false }
    })

    expect(view).toMatchObject({ outcome: null, cleanup: 'pending' })
  })
})

describe('the chat permission rows (plan §4.5, §4.3)', () => {
  const quiet = { record: undefined, busy: false }

  // Review R3: a Withdraw whose answer was lost and whose clean-up failed keeps the clean-up line
  // while the consent is unknown or cannot be checked.
  it('keeps the clean-up line while the consent is unknown or cannot be checked', () => {
    const lost = { outcome: 'unknown' as const, observedAfter: false, localCleanup: 'unconfirmed' as const }
    expect(permissionView({ ...quiet, app: app(), status: { status: 'failed' }, record: lost })).toEqual({ kind: 'unknown', cleanup: 'pending' })
    expect(
      permissionView({ ...quiet, app: app(), status: { status: 'failed' }, record: { ...lost, observedAfter: true } })
    ).toEqual({ kind: 'cantCheck', cleanup: 'pending' })
  })

  it('is hidden without a bot', () => {
    expect(permissionView({ ...quiet, app: app(undefined, null), status: null })).toEqual({ kind: 'hidden' })
  })

  it('loads, cannot check, and keeps a cached answer only as stale', () => {
    expect(permissionView({ ...quiet, app: app(), status: { status: 'loading' } }).kind).toBe('loading')
    expect(permissionView({ ...quiet, app: app(), status: { status: 'failed' } })).toEqual({ kind: 'cantCheck', cleanup: null })
    expect(permissionView({ ...quiet, app: app(), status: { status: 'failed', cached: status('accepted') } })).toMatchObject({
      state: 'allowed',
      stale: true,
      withdrawOffered: false
    })
  })

  it.each([
    ['accepted at the current disclosure', status('accepted'), 'allowed', true],
    ['accepted at an older disclosure', status('accepted', 'linked', { version: 0 }), 'notGiven', false],
    ['required', status('required'), 'notGiven', false],
    ['revoked', status('revoked'), 'withdrawn', false]
  ] as const)('offers Withdraw only when %s is allowed', (_name, value, state, offered) => {
    expect(permissionView({ ...quiet, app: app(), status: ok(value) })).toMatchObject({ state, withdrawOffered: offered })
  })

  it('shows a Bot API app’s permission without the Withdraw action until 0630 is verified live', () => {
    expect(BOT_API_WITHDRAW_ENFORCED).toBe(false)
    expect(permissionView({ ...quiet, app: app(undefined, { transport_mode: 'bot_api' }), status: ok(status('accepted')) })).toMatchObject({
      state: 'allowed',
      transport: 'bot_api',
      withdrawOffered: false
    })
  })

  it('confirms a withdrawal only from a status that is no longer accepted', () => {
    expect(withdrawOutcome(status('revoked'))).toBe('confirmed')
    expect(withdrawOutcome(status('accepted'))).toBe('unknown')
    expect(withdrawOutcome(null)).toBe('unknown')
    expect(permissionView({ ...quiet, app: app(), status: ok(status('accepted')), record: { outcome: 'unknown', observedAfter: false } })).toEqual({
      kind: 'unknown',
      cleanup: null
    })
    expect(
      permissionView({ ...quiet, app: app(), status: ok(status('accepted')), record: { outcome: 'unknown', observedAfter: true } })
    ).toMatchObject({ outcome: 'notDone', withdrawOffered: true })
    expect(
      permissionView({ ...quiet, app: app(), status: ok(status('revoked')), record: { outcome: 'confirmed', observedAfter: true } })
    ).toMatchObject({ state: 'withdrawn', outcome: 'done', withdrawOffered: false })
  })
})

describe('no per-app branching', () => {
  it('gives two apps with the same declarations and reads the same answer', () => {
    const one = app()
    const two = { ...app(), app: 'another-never-seen' }

    for (const read of [ok(status('accepted')), { status: 'failed' as const }, ok(status('revoked', 'unlinked'))]) {
      expect(accountView({ ...base, app: one, status: read })).toEqual(accountView({ ...base, app: two, status: read }))
      expect(permissionView({ app: one, status: read, record: undefined, busy: false })).toEqual(
        permissionView({ app: two, status: read, record: undefined, busy: false })
      )
    }
  })

  it('names no app in the sections’ code or copy', () => {
    for (const file of ['account-state.ts', 'manage-sections.tsx']) {
      const source = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots', file), 'utf8')

      expect(source).not.toMatch(/\b(moon|andy|skinexa|river|zephyr|orchid|demoza|acme)\b/iu)
    }

    const copy = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel-copy.ts'), 'utf8')
    const manage = copy.slice(copy.indexOf('export interface ManageWords'))

    expect(manage).not.toMatch(/\b(moon|andy|skinexa|river|zephyr|orchid|demoza|acme)\b/iu)
  })
})

describe('R3-A3: the v2 withdrawal sentence', () => {
  it('is never shown while the Bot API switch is off (0630 not yet confirmed live)', () => {
    expect(BOT_API_WITHDRAW_ENFORCED).toBe(false)
    expect(withdrawnV2Shown({ transport: 'bot_api', launchV2: true })).toBe(false)
  })

  it.each([
    ['a confirmed v2 Bot API launch', 'bot_api', true, true],
    ['an unknown profile (no manifest read)', 'bot_api', undefined, false],
    ['a v1 Bot API launch', 'bot_api', false, false],
    ['a legacy-turn app', 'legacy_turn', true, false]
  ] as const)('with the switch on, %s -> %s', (_label, transport, launchV2, shown) => {
    expect(withdrawnV2Shown({ transport, launchV2, enforced: true })).toBe(shown)
  })
})
