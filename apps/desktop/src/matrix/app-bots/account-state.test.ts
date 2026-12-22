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

  it('offers Withdraw for a Bot API app once 0630 is live in production', () => {
    expect(BOT_API_WITHDRAW_ENFORCED).toBe(true)
    expect(permissionView({ ...quiet, app: app(undefined, { transport_mode: 'bot_api' }), status: ok(status('accepted')) })).toMatchObject({
      state: 'allowed',
      transport: 'bot_api',
      withdrawOffered: true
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
    for (const file of ['account-state.ts', 'manage-sections.tsx', 'setup-reach.ts']) {
      const source = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots', file), 'utf8')

      expect(source).not.toMatch(/\b(moon|andy|skinexa|river|zephyr|orchid|demoza|acme)\b/iu)
    }

    const copy = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel-copy.ts'), 'utf8')
    const manage = copy.slice(copy.indexOf('export interface ManageWords'))

    expect(manage).not.toMatch(/\b(moon|andy|skinexa|river|zephyr|orchid|demoza|acme)\b/iu)
  })
})

describe('R3-A3: the v2 withdrawal sentence', () => {
  it('is enabled by default once 0630 is live, and never shown when enforced is false', () => {
    expect(BOT_API_WITHDRAW_ENFORCED).toBe(true)
    expect(withdrawnV2Shown({ transport: 'bot_api', launchV2: true })).toBe(true)
    expect(withdrawnV2Shown({ transport: 'bot_api', launchV2: true, enforced: false })).toBe(false)
  })

  it.each([
    ['a confirmed v2 Bot API launch', 'bot_api', true, true],
    ['an unknown profile (no manifest read)', 'bot_api', undefined, false],
    ['a v1 Bot API launch', 'bot_api', false, false],
    ['a legacy-turn app', 'legacy_turn', true, false]
  ] as const)('with the switch on, %s -> %s', (_label, transport, launchV2, shown) => {
    expect(withdrawnV2Shown({ transport, launchV2 })).toBe(shown)
  })
})

describe('slice 5: Connect, Reconnect and Agree again (plan §4.4)', () => {
  const reachable = { connect: true, consent: true }
  const unreachable = { connect: false, consent: false }

  it('offers Connect while never linked and Reconnect once disconnected, each only where the flow is reachable', () => {
    const neverLinked = app({ mode: 'external_account', state: 'never_linked' })
    const unlinked = app({ mode: 'external_account', state: 'unlinked' })

    expect(accountView({ ...base, app: neverLinked, status: ok(status('required', 'never_linked')), reach: reachable })).toMatchObject({
      state: 'notConnected',
      connect: { action: 'connect', reachable: true }
    })
    expect(accountView({ ...base, app: unlinked, status: ok(status('required', 'unlinked')), reach: reachable })).toMatchObject({
      state: 'disconnected',
      connect: { action: 'reconnect', reachable: true }
    })
    // Unreachable: the view still carries the action, so the screen draws the line, never a button.
    expect(accountView({ ...base, app: neverLinked, status: ok(status('required', 'never_linked')), reach: unreachable })).toMatchObject({
      connect: { action: 'connect', reachable: false }
    })
  })

  it('names the action from the link for a guest: Connect if never linked, Reconnect if disconnected', () => {
    const guest = { guest: { enabled: true, state: 'ready' as const } }

    for (const [link, action] of [['never_linked', 'connect'], ['unlinked', 'reconnect']] as const) {
      expect(
        accountView({
          ...base,
          app: app({ mode: 'external_account', state: link }, { guest_enabled: true }),
          status: ok(status('accepted', link, guest)),
          reach: reachable
        })
      ).toMatchObject({ state: 'guest', connect: { action, reachable: true } })
    }
  })

  it('keeps the Bot API sign-in line and says the connection cannot be made here in an ordinary Bot API room', () => {
    expect(
      accountView({
        ...base,
        app: app({ mode: 'external_account', state: 'never_linked' }, { transport_mode: 'bot_api' }),
        status: ok(status('required', 'never_linked')),
        reach: unreachable
      })
    ).toMatchObject({ state: 'notConnectedBotApi', connect: { action: 'connect', reachable: false } })
  })

  it('lets the panel connect a Bot API app itself, only from a fresh, confirmed, not-linked connection read', () => {
    const read = (state: 'never_linked' | 'linked' | 'unlinked') => ({
      status: 'ok' as const,
      value: { state, connectionRequired: false, available: true, readiness: state === 'linked' ? ('ready' as const) : ('not_linked' as const) }
    })

    const view = (link: 'never_linked' | 'linked' | 'unlinked', more: Partial<Parameters<typeof accountView>[0]> = {}) =>
      accountView({
        ...base,
        app: app({ mode: 'external_account', state: link }, { transport_mode: 'bot_api' }),
        status: ok(status('required', link)),
        connection: read(link),
        reach: unreachable,
        connectsHere: true,
        ...more
      })

    expect(view('never_linked')).toMatchObject({ connect: { action: 'connect', reachable: true, here: true } })
    expect(view('unlinked')).toMatchObject({ connect: { action: 'reconnect', reachable: true, here: true } })
    // The chat's permission is a separate thing: not given or withdrawn, the account can still be linked.
    expect(view('unlinked', { status: ok(status('revoked', 'unlinked')) })).toMatchObject({ connect: { here: true } })
    expect(view('linked')).toMatchObject({ connect: null })
    // A value kept from before, a failed read, or no connection read at all never starts a flow.
    expect(view('never_linked', { connection: { status: 'loading', cached: read('never_linked').value } })).toMatchObject({
      stale: true,
      connect: null
    })
    expect(view('never_linked', { connection: { status: 'failed', cached: read('never_linked').value } })).toMatchObject({
      stale: true,
      connect: null
    })
    expect(view('never_linked', { connection: { status: 'loading' } })).toEqual({ kind: 'loading' })
    expect(view('never_linked', { connection: null })).toMatchObject({ connect: { action: 'connect', reachable: false } })
    expect(view('never_linked', { record: record({ unlink: 'unknown', observedAfter: false }) })).toMatchObject({ kind: 'unknown' })
    // Two answers of one round that disagree about the link: nothing is offered.
    expect(
      view('never_linked', {
        connection: { ...read('never_linked'), round: 1 },
        status: { status: 'ok', value: status('required', 'linked'), round: 1 }
      })
    ).toMatchObject({ kind: 'unknown' })
  })

  it('never offers Connect while linked, loading, unable to check, stale, unknown or still reading the reach', () => {
    const neverLinked = app({ mode: 'external_account', state: 'never_linked' })

    expect(accountView({ ...base, app: app(), status: ok(status('accepted', 'linked')), reach: reachable })).toMatchObject({
      state: 'connected',
      connect: null
    })
    expect(
      accountView({ ...base, app: app(), status: ok(status('accepted', 'linked', { ready: false })), reach: reachable })
    ).toMatchObject({ state: 'finishing', connect: null })
    expect(
      accountView({ ...base, app: app(), status: ok(status('accepted', 'linked', { available: false })), reach: reachable })
    ).toMatchObject({ state: 'needsAttention', connect: null })
    expect(accountView({ ...base, app: neverLinked, status: { status: 'loading' }, reach: reachable })).toEqual({ kind: 'loading' })
    expect(accountView({ ...base, app: neverLinked, status: { status: 'failed' }, reach: reachable })).toEqual({ kind: 'cantCheck' })
    expect(
      accountView({
        ...base,
        app: neverLinked,
        status: { status: 'failed', cached: status('required', 'never_linked') },
        reach: reachable
      })
    ).toMatchObject({ stale: true, connect: null })
    expect(
      accountView({
        ...base,
        app: neverLinked,
        status: ok(status('required', 'never_linked')),
        record: record({ unlink: 'unknown', observedAfter: false }),
        reach: reachable
      })
    ).toMatchObject({ kind: 'unknown' })
    expect(accountView({ ...base, app: neverLinked, status: ok(status('required', 'never_linked')), busy: true, reach: reachable })).toEqual({
      kind: 'loading'
    })
    // The flow's reach is not known yet: nothing is drawn rather than a line that may be wrong.
    expect(accountView({ ...base, app: neverLinked, status: ok(status('required', 'never_linked')), reach: null })).toMatchObject({
      connect: null
    })
  })

  it('offers Agree again while not given, accepted only at an older version, or withdrawn', () => {
    const withdrawApp = app()

    expect(permissionView({ app: withdrawApp, status: ok(status('required')), record: undefined, busy: false, reach: reachable })).toMatchObject({
      state: 'notGiven',
      agreeAgain: { reachable: true }
    })
    expect(
      permissionView({ app: withdrawApp, status: ok(status('accepted', 'linked', { version: 0 })), record: undefined, busy: false, reach: reachable })
    ).toMatchObject({ state: 'notGiven', agreeAgain: { reachable: true } })
    expect(permissionView({ app: withdrawApp, status: ok(status('revoked')), record: undefined, busy: false, reach: reachable })).toMatchObject({
      state: 'withdrawn',
      agreeAgain: { reachable: true }
    })
    expect(permissionView({ app: withdrawApp, status: ok(status('revoked')), record: undefined, busy: false, reach: unreachable })).toMatchObject({
      state: 'withdrawn',
      agreeAgain: { reachable: false }
    })
  })

  it('never offers Agree again while allowed, loading, unable to check, stale, unknown or still reading the reach', () => {
    const withdrawApp = app()

    const view = (input: Partial<Parameters<typeof permissionView>[0]>) =>
      permissionView({ app: withdrawApp, status: ok(status('revoked')), record: undefined, busy: false, reach: reachable, ...input })

    expect(view({ status: ok(status('accepted')) })).toMatchObject({ state: 'allowed', agreeAgain: null })
    expect(view({ status: { status: 'loading' } })).toEqual({ kind: 'loading' })
    expect(view({ status: { status: 'failed' } })).toEqual({ kind: 'cantCheck', cleanup: null })
    expect(view({ status: { status: 'failed', cached: status('revoked') } })).toMatchObject({ stale: true, agreeAgain: null })
    expect(view({ status: { status: 'loading', cached: status('revoked') } })).toMatchObject({ stale: true, agreeAgain: null })
    expect(view({ record: { outcome: 'unknown', observedAfter: false } })).toEqual({ kind: 'unknown', cleanup: null })
    expect(view({ busy: true })).toEqual({ kind: 'loading' })
    expect(view({ reach: null })).toMatchObject({ state: 'withdrawn', agreeAgain: null })
  })

  it('retires a withdrawal’s line once the permission reads allowed again, or once the person agreed again from here', () => {
    const withdrawApp = app()
    const confirmed = { outcome: 'confirmed' as const, observedAfter: true }

    expect(permissionView({ app: withdrawApp, status: ok(status('accepted')), record: confirmed, busy: false })).toMatchObject({
      state: 'allowed',
      outcome: null
    })
    expect(
      permissionView({ app: withdrawApp, status: ok(status('revoked')), record: { ...confirmed, announce: false }, busy: false })
    ).toMatchObject({ state: 'withdrawn', outcome: null })
    expect(
      permissionView({
        app: withdrawApp,
        status: ok(status('accepted')),
        record: { outcome: 'unknown', observedAfter: true, announce: false },
        busy: false
      })
    ).toMatchObject({ state: 'allowed', outcome: null, withdrawOffered: true })
    // The clean-up fact still stands after the hand-off: only a later confirmation clears it.
    expect(
      permissionView({
        app: withdrawApp,
        status: ok(status('accepted')),
        record: { ...confirmed, localCleanup: 'unconfirmed', announce: false },
        busy: false
      })
    ).toMatchObject({ outcome: null, cleanup: 'pending' })
  })

  it('retires a disconnect’s line after Reconnect from here, keeping its clean-up facts', () => {
    expect(
      accountView({
        ...base,
        app: app(),
        status: ok(status('accepted', 'linked')),
        record: record({ unlink: 'unknown', proxyCleanup: 'unknown', announce: false }),
        reach: reachable
      })
    ).toMatchObject({ state: 'connected', outcome: null, cleanup: 'pending' })
  })
})
