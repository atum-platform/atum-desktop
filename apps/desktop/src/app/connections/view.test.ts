import { describe, expect, it } from 'vitest'

import { ACCOUNT_CONNECTIONS_FIXTURE, type AccountConnectionsView, localAccountConnections } from '../../../shared/account-connections'

import { connectionsCopy } from './copy'
import {
  accountPickerPlans,
  accountPlanAction,
  accountPlanLine,
  accountPlanMacCount,
  accountPlanRow,
  accountPlanRows,
  accountPlanSetup,
  accountPlansRead,
  accountToolRows,
  homeHubName,
  localPlanActionMessage,
  localPlanReadErrorMessage
} from './view'

const en = connectionsCopy('en')
const vi = connectionsCopy('vi')

describe('account plan rows', () => {
  it('always lists the three plans: connected first, then last seen, then the ones to connect', () => {
    expect(accountPlanRows(ACCOUNT_CONNECTIONS_FIXTURE).map(row => [row.plan, row.state])).toEqual([
      ['codex', 'connected'],
      ['claude', 'stale'],
      ['antigravity', 'not_connected']
    ])
    expect(accountPlanRows(null).map(row => row.state)).toEqual(['not_connected', 'not_connected', 'not_connected'])
  })

  it('says where each plan runs, calling this Mac by its place, in English and Vietnamese', () => {
    expect(accountPlanLine(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'codex'), en)).toBe('Ready on this Mac · no Protons used')
    expect(accountPlanLine(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'claude'), en)).toBe('Last seen on Mac mini')
    expect(accountPlanLine(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'antigravity'), vi)).toBe('Chưa kết nối')
    expect(accountPlanLine(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'codex'), vi)).toBe('Sẵn sàng trên máy Mac này · không tốn Proton')
  })

  it('tells a signed-out client, a missing one and an expired sign-in apart, each with its own action', () => {
    const none = accountPlanRow(null, 'claude')
    const expired = { ...none, state: 'needs_attention' as const }

    const says = (row: typeof none, label?: { state: 'ready' | 'signed_out' | 'not_installed' }) =>
      [accountPlanLine(row, en, label), accountPlanAction(accountPlanSetup(row, label), en)]

    expect(says(none, { state: 'signed_out' })).toEqual(['Installed on this Mac · sign in to connect', 'Sign in'])
    expect(says(none, { state: 'not_installed' })).toEqual(['Not set up on this Mac yet', 'Connect'])
    expect(says(expired, { state: 'ready' })).toEqual(['Sign in again to keep using', 'Sign in again'])
    expect(accountPlanLine(none, en, { state: 'ready' })).toBe('Ready on this Mac · no Protons used')
    expect(accountPlanLine(none, vi, { state: 'signed_out' })).toBe('Đã cài trên máy Mac này · đăng nhập để kết nối')
  })

  it('never reads an unfinished or failed read as not connected', () => {
    const none = accountPlanRow(null, 'claude')

    expect(accountPlansRead(undefined, undefined, { view: 'ready' })).toBe('checking')
    expect(accountPlansRead(null, undefined, { view: 'starting', plansReady: false })).toBe('checking')
    expect(accountPlansRead(null, {}, { view: 'ready' })).toBe('unread')
    // Work off never finishes reading its plans: that is not "still checking".
    expect(accountPlansRead(null, undefined, { view: 'off', plansReady: false })).toBe('unread')
    expect(accountPlansRead(null, { claude: { state: 'signed_out' } }, { view: 'ready' })).toBe('known')
    expect(accountPlanLine(none, en, undefined, 'checking')).toBe(en.localPlans.checkingAvailability)
    expect(accountPlanLine(none, en, undefined, 'unread')).toBeUndefined()
    expect(accountPlanLine(none, en)).toBe('Not connected')
  })

  it('counts the Macs that hold a plan, each once', () => {
    expect(accountPlanMacCount(ACCOUNT_CONNECTIONS_FIXTURE)).toBe(2)
    expect(accountPlanMacCount(null)).toBe(0)
  })

  it('knows when a plan runs natively right here, and only then', () => {
    expect(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'codex').here).toBe(true)
    expect(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'claude').here).toBe(false)
  })

  it('reads a plan with no Mac left as not connected, whatever its status says', () => {
    const view: AccountConnectionsView = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row => (row.kind === 'plan' ? { ...row, devices: [] } : row))
    }

    expect(accountPlanRows(view).every(row => row.state === 'not_connected' && row.models.length === 0)).toBe(true)
  })
})

describe('the picker rule (relay plan §3.1)', () => {
  it('offers the observed Antigravity models before enrollment and Connect after sign-out', () => {
    const models = [{ id: 'gemini-test', displayName: 'Gemini Test' }]
    const ready = localAccountConnections({
      capabilities: { antigravity: { state: 'connected', models } }, deviceName: 'Mac', now: 1
    })

    expect(accountPlanRow(ready, 'antigravity')).toMatchObject({ here: true, state: 'connected' })
    expect(accountPickerPlans(ready)).toContainEqual({ plan: 'antigravity', kind: 'relay', models })
    const signedOut = localAccountConnections({
      capabilities: { antigravity: { state: 'disconnected' } }, deviceName: 'Mac', now: 2
    })

    expect(accountPickerPlans(signedOut)).toContainEqual({ plan: 'antigravity', kind: 'connect' })
  })

  it('a plan the relay carries follows the relay; one it does not is greyed in Work; one connected nowhere offers Connect', () => {
    expect(accountPickerPlans(ACCOUNT_CONNECTIONS_FIXTURE).map(pick => [pick.plan, pick.kind])).toEqual([
      ['codex', 'relay'],
      ['claude', 'relay'],
      ['antigravity', 'connect']
    ])
  })

  it('tells a plan whose sign-in expired apart from one never connected', () => {
    const expired: AccountConnectionsView = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(each =>
        each.id === 'claude' ? { ...each, status: 'needs_attention' as const } : each
      )
    }

    expect(accountPickerPlans(expired)).toContainEqual({ plan: 'claude', kind: 'reconnect' })
    expect(accountPickerPlans(expired)).toContainEqual({ plan: 'antigravity', kind: 'connect' })
  })

  it('never greys a plan because its Mac is asleep: a last-seen plan keeps its models', () => {
    const claude = accountPickerPlans(ACCOUNT_CONNECTIONS_FIXTURE).find(pick => pick.plan === 'claude')

    expect(claude?.kind === 'relay' && claude.models.map(model => model.id)).toEqual(['claude-sonnet-5-5'])
  })
})

describe('data and tools', () => {
  it('always lists your chats, and the home hubs the registry has', () => {
    expect(accountToolRows(ACCOUNT_CONNECTIONS_FIXTURE).map(row => row.id)).toEqual(['owner_chats', 'home_hub:strap'])
    expect(accountToolRows(null).map(row => row.id)).toEqual(['owner_chats'])
    expect(homeHubName('home_hub:situation-hub')).toBe('Situation hub')
  })
})

describe('local plan typed action and read-error copy', () => {
  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('maps every typed code in %s without raw English', locale => {
    const words = connectionsCopy(locale).localPlans
    const english = connectionsCopy('en').localPlans

    expect(localPlanActionMessage('cancelled', 'setup', false, words)).toBe(words.cancelled)
    expect(localPlanActionMessage('user_action_required', 'setup', false, words)).toBe(words.userActionRequired)
    expect(localPlanActionMessage('out_of_space', 'setup', false, words)).toBe(words.outOfSpace)
    expect(localPlanActionMessage('unavailable', 'setup', false, words)).toBe(words.unavailable)
    expect(localPlanActionMessage('failed', 'setup', true, words)).toBe(words.partial)
    expect(localPlanActionMessage('failed', 'setup', false, words)).toBe(words.setupFailed)
    expect(localPlanActionMessage('failed', 'logout', false, words)).toBe(words.signOutFailed)
    expect(localPlanReadErrorMessage('read_failed', words)).toBe(words.readFailed)
    expect(localPlanReadErrorMessage('unavailable', words)).toBe(words.unavailable)

    if (locale !== 'en') {
      for (const line of [
        words.cancelled,
        words.userActionRequired,
        words.outOfSpace,
        words.unavailable,
        words.readFailed
      ]) {
        expect(line).not.toBe(english.cancelled)
        expect(line).not.toBe(english.userActionRequired)
        expect(line).not.toBe(english.outOfSpace)
        expect(line).not.toBe(english.unavailable)
        expect(line).not.toBe(english.readFailed)
        expect(line).not.toMatch(/\bENOSPC\b|disk space|try again/iu)
      }
    }
  })
})
