import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, $workActive, resetWorkStoreForTests } from '@/app/work/store'
import { $matrixSettingsRequest, $workSettingsTrip, endWorkSettingsTrip } from '@/matrix/settings-requests'

import { ACCOUNT_CONNECTIONS_FIXTURE, type AccountConnectionsView } from '../../../shared/account-connections'
import type { MatrixWorkPlanConsent, WorkAccountConsentRecord } from '../../../shared/matrix-work'

import {
  $accountConnect,
  $accountConnections,
  $accountConnectProgress,
  $workAccountConsent,
  ACCOUNT_CONNECT_POLL_MS,
  ACCOUNT_CONNECT_WAIT_MS,
  accountConnectOrigin,
  beginWorkAccountConsentRead,
  completeAccountSignInOnly,
  completePendingRelaySelection,
  continueAccountConnect,
  grantAccountPlanUse,
  grantWorkAccountConsent,
  loadAccountConnections,
  openAccountConnect,
  pauseWorkPlanConsent,
  refreshWorkAccountConsent,
  resetAccountConnections,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord
} from './store'

const THIS_MAC = ACCOUNT_CONNECTIONS_FIXTURE.thisDevice!
const RIN = '00000000-0000-4000-8000-00000000b001'
const LUNA = '00000000-0000-4000-8000-00000000b002'

const NOTHING: AccountConnectionsView = {
  ...ACCOUNT_CONNECTIONS_FIXTURE,
  connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row => (row.kind === 'plan' ? { ...row, status: 'not_connected', devices: [] } : row))
}

const CONSENT: MatrixWorkPlanConsent = {
  state: 'off',
  agents: [],
  eligible: [RIN, LUNA],
  macs: [{ id: THIS_MAC, thisMac: true, named: false }],
  alsoWhenScheduled: false
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function bridge(reads: AccountConnectionsView[]) {
  let index = 0

  return {
    readConnections: vi.fn(async () => reads[Math.min(index++, reads.length - 1)] ?? null),
    openPlanConnect: vi.fn(async () => {}),
    readPlanConsent: vi.fn(async () => CONSENT),
    setPlanConsent: vi.fn(async (): Promise<Pick<MatrixWorkPlanConsent, 'state'>> => ({ state: 'on' })),
  }
}

it('keeps an all-owner grant intact during automatic Connect consent', async () => {
  const b = bridge([])
  b.readPlanConsent.mockResolvedValue({ ...CONSENT, state: 'on', allOwnerAgents: true })
  await expect(grantAccountPlanUse(b, 'codex')).resolves.toBe(true)
  expect(b.setPlanConsent).not.toHaveBeenCalled()
})

it('requires the grant acknowledgment to be on and still belong to this attempt', async () => {
  const b = bridge([])
  b.setPlanConsent.mockResolvedValueOnce({ state: 'off' })
  await expect(grantAccountPlanUse(b, 'codex')).resolves.toBe(false)

  const pending = deferred<Pick<MatrixWorkPlanConsent, 'state'>>()
  b.setPlanConsent.mockReturnValueOnce(pending.promise)
  let current = true
  const granting = grantAccountPlanUse(b, 'codex', CONSENT, () => current)
  current = false
  pending.resolve({ state: 'on' })
  await expect(granting).resolves.toBe(false)
})

it('finishes Allow with an existing all-owner grant', async () => {
  const b = bridge([])
  b.readPlanConsent.mockResolvedValue({ ...CONSENT, state: 'on', allOwnerAgents: true })

  await continueAccountConnect({ plan: 'codex', mode: 'allow' }, b)

  expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })
  expect(b.setPlanConsent).not.toHaveBeenCalled()
})


beforeEach(() => {
  vi.useFakeTimers()
  resetAccountConnections()
  resetWorkStoreForTests()
})

afterEach(() => {
  resetAccountConnections()
  vi.useRealTimers()
})

describe('S3: the opener’s origin decides whether a trip starts', () => {
  it.each(['aiPlans', null] as const)('restores the origin %s when provider navigation rejects, without polling or granting', async pane => {
    const port = bridge([ACCOUNT_CONNECTIONS_FIXTURE])
    port.openPlanConnect.mockRejectedValueOnce(new Error('provider unavailable'))
    const origin = accountConnectOrigin(pane)
    const before = $matrixSettingsRequest.get()

    await completeAccountSignInOnly('codex', port, origin)

    expect($workSettingsTrip.get()).toBeNull()
    expect($workActive.get()).toBe(false)

    if (pane) {
      expect($matrixSettingsRequest.get()).toEqual({ pane, serial: (before?.serial ?? 0) + 1 })
    } else {
      expect($matrixSettingsRequest.get()).toBe(before)
    }

    expect($accountConnectProgress.get()).toMatchObject({
      phase: 'failed', retry: { plan: 'codex', origin, skipConsentGrant: true }
    })
    expect(port.readConnections).not.toHaveBeenCalled()
    expect(port.setPlanConsent).not.toHaveBeenCalled()
  })

  it('does not reopen Connections over a newer provider when the first request rejects late', async () => {
    const port = bridge([NOTHING])
    port.openPlanConnect.mockRejectedValueOnce(new Error('old view closed'))
    const before = $matrixSettingsRequest.get()
    const first = completeAccountSignInOnly('codex', port, accountConnectOrigin('aiPlans'))
    const second = completeAccountSignInOnly('claude', port, accountConnectOrigin(null))
    const next = $workSettingsTrip.get()
    await Promise.all([first, second])

    expect($workSettingsTrip.get()).toBe(next)
    expect($workActive.get()).toBe(true)
    expect($matrixSettingsRequest.get()).toBe(before)
    expect($accountConnectProgress.get()).toEqual({ plan: 'claude', phase: 'signing_in' })
  })

  it('starts a trip back to the opener’s section only when an origin is given, captured before Work is shown', async () => {
    const port = bridge([NOTHING])

    openAccountConnect('claude', 'connect', { origin: accountConnectOrigin('aiPlans') })
    expect($accountConnect.get()?.origin).toEqual({ returnTo: { pane: 'aiPlans' }, workBefore: false })
    await continueAccountConnect($accountConnect.get()!, port)

    const trip = $workSettingsTrip.get()
    expect(trip).toEqual({ workBefore: false, returnTo: { pane: 'aiPlans' }, serial: expect.any(Number) })
    expect(port.openPlanConnect).toHaveBeenCalledExactlyOnceWith('claude', trip!.serial)
  })

  it('a caller without an origin stays in Work with no trip to restore', async () => {
    endWorkSettingsTrip()
    const port = bridge([NOTHING])

    await continueAccountConnect({ plan: 'codex', mode: 'connect' }, port, { skipConsentGrant: true })
    expect($workSettingsTrip.get()).toBeNull()
    expect(port.openPlanConnect).toHaveBeenCalledExactlyOnceWith('codex')
  })

  it('the sign-in-only path keeps the origin the sheet was opened with', async () => {
    const port = bridge([NOTHING])

    await completeAccountSignInOnly('antigravity', port, { returnTo: { pane: null }, workBefore: true })
    expect($workSettingsTrip.get()).toMatchObject({ workBefore: true, returnTo: { pane: null } })
    expect(port.openPlanConnect).toHaveBeenCalledWith('antigravity', $workSettingsTrip.get()!.serial)
  })
})

describe('the one connect flow', () => {
  it('Continue shows Work on the plan’s own screen, waits for this Mac to report it, then says it is connected and lets every assistant use it', async () => {
    const port = bridge([NOTHING, NOTHING, ACCOUNT_CONNECTIONS_FIXTURE])
    openAccountConnect('codex')

    await continueAccountConnect($accountConnect.get()!, port)
    expect($accountConnect.get()).toBeNull()
    expect($workActive.get()).toBe(true)
    expect(port.openPlanConnect).toHaveBeenCalledWith('codex')
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'signing_in' })

    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_POLL_MS * 2)
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })
    // Q1: the connect sentence is the consent: every assistant Work knows, this Mac, scheduled work too; this Mac's switch on.
    expect(port.setPlanConsent).toHaveBeenCalledWith({ agents: [RIN, LUNA], macs: [THIS_MAC], alsoWhenScheduled: true }, 'codex')

    await vi.advanceTimersByTimeAsync(3_000)
    expect($accountConnectProgress.get()).toBeNull()
  })

  it('Claude connection grants assistants and scheduled work without a separate opt-in', async () => {
    const port = bridge([ACCOUNT_CONNECTIONS_FIXTURE])

    const claudeHere: AccountConnectionsView = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row =>
        row.id === 'claude' && row.kind === 'plan'
          ? { ...row, devices: [{ ...row.devices[0]!, deviceServiceId: THIS_MAC, status: 'connected' }] }
          : row
      )
    }

    port.readConnections.mockResolvedValue(claudeHere)

    await continueAccountConnect({ plan: 'claude' }, port)
    await vi.advanceTimersByTimeAsync(0)

    expect(port.openPlanConnect).toHaveBeenCalledWith('claude')
    expect($accountConnectProgress.get()).toEqual({ plan: 'claude', phase: 'done' })
    expect(port.readPlanConsent).toHaveBeenCalledWith('claude')
    expect(port.setPlanConsent).toHaveBeenCalledWith({ agents: [RIN, LUNA], macs: [THIS_MAC], alsoWhenScheduled: true }, 'claude')
  })

  it('reconnect waits for this plan’s catalog to recover before granting consent', async () => {
    const empty: AccountConnectionsView = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row =>
        row.kind === 'plan' && row.id === 'codex' ? { ...row, models: [] } : row)
    }
    $accountConnections.set(empty)
    const port = bridge([empty, NOTHING, empty, ACCOUNT_CONNECTIONS_FIXTURE])
    await continueAccountConnect({ plan: 'codex', reconnect: true }, port)
    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_POLL_MS * 2)
    expect($accountConnectProgress.get()?.phase).toBe('signing_in')
    expect(port.setPlanConsent).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_POLL_MS)
    expect($accountConnectProgress.get()?.phase).toBe('done')
    expect(port.setPlanConsent).toHaveBeenCalledOnce()
  })

  it('bounds a stalled reconnect read and ignores a connection that arrives after timeout', async () => {
    const pending = deferred<AccountConnectionsView>()
    const port = bridge([])
    $accountConnections.set(NOTHING)
    port.readConnections.mockReturnValueOnce(pending.promise)
    await continueAccountConnect({ plan: 'codex', reconnect: true }, port)
    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_WAIT_MS)
    pending.resolve(ACCOUNT_CONNECTIONS_FIXTURE)
    await vi.advanceTimersByTimeAsync(0)
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'failed', reconnect: true })
    expect(port.setPlanConsent).not.toHaveBeenCalled()
  })

  it('a sign-in that never lands says so once, after the wait', async () => {
    const port = bridge([NOTHING])

    await continueAccountConnect({ plan: 'antigravity' }, port)
    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_WAIT_MS + ACCOUNT_CONNECT_POLL_MS)

    expect($accountConnectProgress.get()).toEqual({ plan: 'antigravity', phase: 'failed' })
  })

  it('reports a refused grant after Work confirms the native sign-in', async () => {
    const port = bridge([ACCOUNT_CONNECTIONS_FIXTURE])
    port.setPlanConsent.mockResolvedValueOnce({ state: 'off' })

    await continueAccountConnect({ plan: 'codex' }, port)
    await vi.advanceTimersByTimeAsync(0)

    expect(port.openPlanConnect).toHaveBeenCalledExactlyOnceWith('codex')
    expect(port.setPlanConsent).toHaveBeenCalledOnce()
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'failed' })
  })

  it('Allow (already connected) records the consent and finishes without opening a screen', async () => {
    const port = bridge([ACCOUNT_CONNECTIONS_FIXTURE])

    await continueAccountConnect({ plan: 'codex', mode: 'allow' }, port)

    expect(port.openPlanConnect).not.toHaveBeenCalled()
    expect(port.setPlanConsent).toHaveBeenCalledOnce()
    expect($accountConnectProgress.get()?.phase).toBe('done')
  })

  it('granting preserves named Macs and reports unavailable consent without throwing', async () => {
    const port = bridge([])
    port.readPlanConsent.mockResolvedValueOnce({
      ...CONSENT,
      state: 'on',
      agents: [RIN],
      macs: [{ id: THIS_MAC, thisMac: true, named: false }, { id: '33333333-3333-4333-8333-33333333abcd', thisMac: false, named: true }]
    })
    await grantAccountPlanUse(port, 'codex')
    expect(port.setPlanConsent).toHaveBeenCalledWith({
      agents: [RIN, LUNA],
      macs: ['33333333-3333-4333-8333-33333333abcd', THIS_MAC],
      alsoWhenScheduled: true
    }, 'codex')

    port.readPlanConsent.mockRejectedValueOnce(new Error('offline'))
    await expect(grantAccountPlanUse(port, 'codex')).resolves.toBe(false)
  })
})

describe('loadAccountConnections', () => {
  it('discards a late account read without clearing the new account’s pending request', async () => {
    const old = deferred<AccountConnectionsView>()
    const fresh = deferred<AccountConnectionsView>()
    const port = bridge([])
    port.readConnections.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const first = loadAccountConnections(port)
    resetAccountConnections()
    const second = loadAccountConnections(port)
    old.resolve(ACCOUNT_CONNECTIONS_FIXTURE)
    expect(await first).toBeNull()
    expect($accountConnections.get()).toBeUndefined()
    expect(loadAccountConnections(port)).toBe(second)
    fresh.resolve(NOTHING)
    expect(await second).toEqual(NOTHING)
    expect(port.readConnections).toHaveBeenCalledTimes(2)
  })

  it('drops an old consent response after switching accounts', async () => {
    const old = deferred<MatrixWorkPlanConsent>()
    const port = bridge([])
    port.readPlanConsent.mockReturnValueOnce(old.promise)
    const first = continueAccountConnect({ plan: 'codex', mode: 'allow' }, port)
    resetAccountConnections()
    old.resolve(CONSENT)
    await first
    expect(port.setPlanConsent).not.toHaveBeenCalled()
    expect($accountConnectProgress.get()).toBeNull()
  })

  it.each(['off', 'unavailable'] as const)('cancels a pending provider read if Work goes %s, even if Work recovers before the reply', async view => {
    const pending = deferred<AccountConnectionsView>()
    const port = bridge([])
    port.readConnections.mockReturnValueOnce(pending.promise)
    $work.set({ view: 'ready', protons: 'ok' })
    await continueAccountConnect({ plan: 'codex', mode: 'connect' }, port)
    expect(port.readConnections).toHaveBeenCalledOnce()

    $work.set({ view, protons: 'ok' })
    expect($accountConnectProgress.get()?.phase).toBe('failed')
    $work.set({ view: 'ready', protons: 'ok' })
    pending.resolve(ACCOUNT_CONNECTIONS_FIXTURE)
    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_POLL_MS)

    expect(port.readPlanConsent).not.toHaveBeenCalled()
    expect(port.setPlanConsent).not.toHaveBeenCalled()
    expect(port.readConnections).toHaveBeenCalledOnce()
    expect($accountConnectProgress.get()?.phase).toBe('failed')
  })

  it('does not start a second poll when a superseded sign-in screen finally opens', async () => {
    const old = deferred<void>()
    const port = bridge([NOTHING])
    port.openPlanConnect.mockReturnValueOnce(old.promise)
    const first = continueAccountConnect({ plan: 'codex' }, port)
    await continueAccountConnect({ plan: 'claude' }, port)
    old.resolve()
    await first
    await vi.advanceTimersByTimeAsync(ACCOUNT_CONNECT_POLL_MS)
    expect(port.readConnections).toHaveBeenCalledTimes(2)
    expect($accountConnectProgress.get()).toEqual({ plan: 'claude', phase: 'signing_in' })
  })

  it('keeps the last good read when a later one fails, and answers null when nothing can be read', async () => {
    await loadAccountConnections({ readConnections: async () => ACCOUNT_CONNECTIONS_FIXTURE })
    await loadAccountConnections({ readConnections: async () => { throw new Error('offline') } })
    expect($accountConnections.get()).toEqual(ACCOUNT_CONNECTIONS_FIXTURE)

    resetAccountConnections()
    await loadAccountConnections({})
    expect($accountConnections.get()).toBeNull()
  })
})

describe('$workAccountConsent state matrix & once-and-done grantAccountPlanUse', () => {
  const OFF: WorkAccountConsentRecord = { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
  const ON: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 1_700_000_000_000, pausedPlans: [] }
  const REVOKED: WorkAccountConsentRecord = {
    state: 'off', alsoWhenScheduled: false, revision: 2, grantedAt: 1_700_000_000_000, revokedAt: 1_700_000_100_000, pausedPlans: []
  }

  it('tracks idle -> loading -> ready and deduplicates concurrent reads', async () => {
    expect($workAccountConsent.get()).toEqual({ status: 'idle', record: null, error: null })

    const pending = deferred<WorkAccountConsentRecord>()
    const readAccountConsent = vi.fn(() => pending.promise)

    const first = refreshWorkAccountConsent({ readAccountConsent })
    const second = refreshWorkAccountConsent({ readAccountConsent })
    expect(second).toBe(first)
    expect($workAccountConsent.get()).toEqual({ status: 'loading', record: null, error: null })

    pending.resolve(ON)
    await expect(first).resolves.toEqual(ON)
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: ON, error: null })
    expect(readAccountConsent).toHaveBeenCalledOnce()
  })

  it('never collapses read, bad-reply, or unavailable errors into state: off', async () => {
    await expect(refreshWorkAccountConsent({})).resolves.toBeNull()
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: null, error: 'work_consent_unavailable' })

    await expect(
      refreshWorkAccountConsent({ readAccountConsent: async () => { throw new Error('device_services_503') } })
    ).resolves.toBeNull()
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: null, error: 'device_services_503' })

    await expect(
      refreshWorkAccountConsent({ readAccountConsent: async () => ({ state: 'off', alsoWhenScheduled: true, revision: 0, pausedPlans: [] }) })
    ).resolves.toBeNull()
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: null, error: 'work_consent_bad_reply' })

    // A later error preserves the last confirmed record rather than wiping it to off.
    await expect(refreshWorkAccountConsent({ readAccountConsent: async () => ON })).resolves.toEqual(ON)
    await expect(
      refreshWorkAccountConsent({ readAccountConsent: async () => { throw new Error('offline') } })
    ).resolves.toBeNull()
    expect($workAccountConsent.get()).toEqual({ status: 'error', record: ON, error: 'offline' })
  })

  it('grants, revokes, resets on account switch, and drops stale responses from departed accounts', async () => {
    const readAccountConsent = vi.fn(async () => OFF)
    const setAccountConsent = vi.fn(async () => ON)
    const revokeAccountConsent = vi.fn(async () => REVOKED)

    await expect(grantWorkAccountConsent({ alsoWhenScheduled: true }, { setAccountConsent })).resolves.toEqual(ON)
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: ON, error: null })

    await expect(revokeWorkAccountConsent({ revokeAccountConsent })).resolves.toEqual(REVOKED)
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })

    // Late read from departed account is discarded after resetAccountConnections().
    const stale = deferred<WorkAccountConsentRecord>()
    const inFlight = refreshWorkAccountConsent({ readAccountConsent: () => stale.promise })
    resetAccountConnections()
    expect($workAccountConsent.get()).toEqual({ status: 'idle', record: null, error: null })

    stale.resolve(ON)
    await expect(inFlight).resolves.toBeNull()
    expect($workAccountConsent.get()).toEqual({ status: 'idle', record: null, error: null })
    expect(readAccountConsent).not.toHaveBeenCalled()
  })

  it('uses setAccountConsent({ alsoWhenScheduled: true }) in grantAccountPlanUse and preserves alsoWhenScheduled when resuming a paused plan', async () => {
    const setAccountConsent = vi.fn(async input => ({ ...ON, alsoWhenScheduled: input.alsoWhenScheduled, revision: 2 }))
    const port = { ...bridge([]), setAccountConsent }

    await expect(grantAccountPlanUse(port, 'codex')).resolves.toBe(true)
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(port.readPlanConsent).not.toHaveBeenCalled()
    expect(port.setPlanConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: { ...ON, revision: 2 }, error: null })

    // Chats-only account with Claude paused: resuming Claude preserves alsoWhenScheduled: false.
    $workAccountConsent.set({
      status: 'ready',
      record: { ...ON, alsoWhenScheduled: false, revision: 3, pausedPlans: ['claude'] },
      error: null
    })
    setAccountConsent.mockResolvedValueOnce({ ...ON, alsoWhenScheduled: false, revision: 4, pausedPlans: [] })
    await expect(grantAccountPlanUse(port, 'claude')).resolves.toBe(true)
    expect(setAccountConsent).toHaveBeenLastCalledWith({ alsoWhenScheduled: false, resumePlan: 'claude' })
  })

  it('enforces monotonic reconciliation: delayed rev-1 read and delayed rev-1 grant never overwrite rev-2 revoke (P1-4)', async () => {
    const slowRead = deferred<WorkAccountConsentRecord>()
    const slowGrant = deferred<WorkAccountConsentRecord>()

    const reading = refreshWorkAccountConsent({ readAccountConsent: () => slowRead.promise })
    const granting = grantWorkAccountConsent({ alsoWhenScheduled: true }, { setAccountConsent: () => slowGrant.promise })

    // Revoke lands at revision 2 BEFORE the rev-1 read and rev-1 grant settle.
    await expect(revokeWorkAccountConsent({ revokeAccountConsent: async () => REVOKED })).resolves.toEqual(REVOKED)
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })

    // Delayed rev-1 read arrives: rejected as stale, store stays at rev-2 revoked.
    slowRead.resolve(ON)
    await reading
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })

    // Delayed rev-1 grant arrives: rejected with work_consent_stale, store stays at rev-2 revoked.
    slowGrant.resolve(ON)
    await expect(granting).rejects.toThrow('work_consent_stale')
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
  })

  it('sign-in-only completion (skipConsentGrant) never writes consent and disclosed sheet respects mid-sign-in revoke (P1-3)', async () => {
    const setAccountConsent = vi.fn(async () => ON)
    const readAccountConsent = vi.fn(async () => REVOKED)
    const port = { ...bridge([ACCOUNT_CONNECTIONS_FIXTURE]), readAccountConsent, setAccountConsent }

    await completeAccountSignInOnly('codex', port)
    await vi.advanceTimersByTimeAsync(0)
    expect(port.openPlanConnect).toHaveBeenCalledExactlyOnceWith('codex')
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(port.setPlanConsent).not.toHaveBeenCalled()
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })

    // Disclosed sheet confirmed at revision 0, but owner revoked (revision 2) mid-sign-in: NEVER undo the revoke!
    const delayedConnections = deferred<AccountConnectionsView>()
    port.readConnections.mockReturnValueOnce(delayedConnections.promise)
    $workAccountConsent.set({ status: 'ready', record: OFF, error: null })
    const connecting = continueAccountConnect({ plan: 'codex', mode: 'connect' }, port, { acceptedConsentRevision: 0 })
    await vi.advanceTimersByTimeAsync(0)
    readAccountConsent.mockResolvedValueOnce(REVOKED)
    delayedConnections.resolve(ACCOUNT_CONNECTIONS_FIXTURE)
    await connecting
    await vi.advanceTimersByTimeAsync(0)

    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })
  })

  it('completes a pending relay selection after explicit consent grant (including opencode-go + effort) (P1-1)', async () => {
    const setAccountConsent = vi.fn(async () => ON)
    const selectRelay = vi.fn(async () => ({
      provider: 'atum-work' as const,
      plan: 'opencode-go' as const,
      model: 'deepseek-v4.1-flash',
      effort: 'high' as const,
      revision: 3
    }))

    const result = await completePendingRelaySelection(
      { principal: RIN, plan: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'high' },
      { bridge: { setAccountConsent, selectRelay } }
    )

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(selectRelay).toHaveBeenCalledExactlyOnceWith(RIN, 'deepseek-v4.1-flash', 'opencode-go', 'high')
    expect(result.record).toEqual(ON)
    expect(result.selection.revision).toBe(3)
  })

  it('disclosed Connect ignores nothing on a rejected stale rev-0 read and never undoes a rev-2 revoke (P1-3)', async () => {
    const delayedFreshRead = deferred<WorkAccountConsentRecord>()
    const setAccountConsent = vi.fn(async () => ON)
    const readAccountConsent = vi.fn(() => delayedFreshRead.promise)
    const port = { ...bridge([ACCOUNT_CONNECTIONS_FIXTURE]), readAccountConsent, setAccountConsent }

    // User opened Connect sheet at rev 0; sign-in finishes and starts `readAccountConsent`.
    syncWorkAccountConsentRecord(OFF)
    const connecting = continueAccountConnect({ plan: 'codex', mode: 'connect' }, port, { acceptedConsentRevision: 0 })
    await vi.waitFor(() => expect(readAccountConsent).toHaveBeenCalledOnce())

    // Meanwhile the user revokes (rev 2) in Settings.
    await revokeWorkAccountConsent({ revokeAccountConsent: async () => REVOKED })
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })

    // Delayed rev-0 read resolves: syncWorkAccountConsentRecord rejects it, so disclosed Connect MUST
    // honor the newer rev-2 revoke in the store and NEVER call setAccountConsent!
    delayedFreshRead.resolve(OFF)
    await connecting
    await vi.advanceTimersByTimeAsync(0)

    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })

    // openAccountConnect exposes typed `skipConsentGrant` for sign-in-only flows.
    openAccountConnect('claude', 'connect', { skipConsentGrant: true })
    expect($accountConnect.get()).toEqual({ plan: 'claude', mode: 'connect', skipConsentGrant: true })
    await continueAccountConnect($accountConnect.get()!, port)
    await vi.advanceTimersByTimeAsync(0)
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('rejects a delayed read at the SAME account revision so per-plan pausedPlans is never cleared (P1-4)', async () => {
    const rev2Unpaused: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: true,
      revision: 2,
      grantedAt: 100,
      pausedPlans: []
    }
    const rev2ClaudePaused: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: true,
      revision: 2,
      grantedAt: 100,
      pausedPlans: ['claude']
    }

    // Case 1: Delayed read started BEFORE a per-plan pause (`pauseWorkPlanConsent`) at the same rev 2.
    const slowPrePauseRead = deferred<WorkAccountConsentRecord>()
    const reading = refreshWorkAccountConsent({ readAccountConsent: () => slowPrePauseRead.promise })

    const revokePlanConsent = vi.fn(async () => ({ ...CONSENT, state: 'off' as const }))
    await expect(
      pauseWorkPlanConsent('claude', {
        revokePlanConsent,
        readAccountConsent: async () => rev2ClaudePaused
      })
    ).resolves.toEqual(rev2ClaudePaused)
    expect($workAccountConsent.get().record).toEqual(rev2ClaudePaused)

    // Pre-pause read at the SAME revision 2 finally arrives with `pausedPlans: []` -> MUST be rejected!
    slowPrePauseRead.resolve(rev2Unpaused)
    await reading
    expect($workAccountConsent.get().record).toEqual(rev2ClaudePaused)

    // Case 2: Overlapping passive reads at the same revision — older read cannot clobber newer accepted read.
    resetAccountConnections()
    const olderToken = beginWorkAccountConsentRead()
    const newerToken = beginWorkAccountConsentRead()

    expect(
      syncWorkAccountConsentRecord(rev2ClaudePaused, {
        epoch: newerToken.epoch,
        isWrite: false,
        readSeq: newerToken.readSeq
      })
    ).toEqual(rev2ClaudePaused)
    expect(
      syncWorkAccountConsentRecord(rev2Unpaused, {
        epoch: olderToken.epoch,
        isWrite: false,
        readSeq: olderToken.readSeq
      })
    ).toBeNull()
    expect($workAccountConsent.get().record).toEqual(rev2ClaudePaused)
  })

  it('single-plan resume with empty cache inspects server state, preserves chats-only, and refuses revoked accounts (P1-5)', async () => {
    const chatsOnlyPaused: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: false,
      revision: 2,
      grantedAt: 100,
      pausedPlans: ['claude']
    }
    const chatsOnlyResumed: WorkAccountConsentRecord = {
      state: 'on',
      alsoWhenScheduled: false,
      revision: 3,
      grantedAt: 100,
      pausedPlans: []
    }

    // Empty renderer cache (`$workAccountConsent.record === null`) + chats-only account on server:
    // MUST read server first and send `alsoWhenScheduled: false` (never default `true`).
    expect($workAccountConsent.get().record).toBeNull()
    const readAccountConsent = vi.fn(async () => chatsOnlyPaused)
    const setAccountConsent = vi.fn(async () => chatsOnlyResumed)
    const selectRelay = vi.fn(async () => ({
      provider: 'atum-work' as const,
      plan: 'claude' as const,
      model: 'claude-opus-5-5',
      revision: 4
    }))

    const resumed = await completePendingRelaySelection(
      { principal: RIN, plan: 'claude', model: 'claude-opus-5-5' },
      { resumePlan: true, bridge: { readAccountConsent, setAccountConsent, selectRelay } }
    )

    expect(readAccountConsent).toHaveBeenCalledOnce()
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'claude' })
    expect(selectRelay).toHaveBeenCalledOnce()
    expect(resumed.record).toEqual(chatsOnlyResumed)

    // Revoked account on server (`state: 'off'`): MUST REFUSE single-plan resume and NEVER call setAccountConsent!
    resetAccountConnections()
    const readRevoked = vi.fn(async () => REVOKED)
    const setAfterRevoke = vi.fn(async () => ON)
    const selectAfterRevoke = vi.fn()

    await expect(
      completePendingRelaySelection(
        { principal: RIN, plan: 'claude', model: 'claude-opus-5-5' },
        { resumePlan: true, bridge: { readAccountConsent: readRevoked, setAccountConsent: setAfterRevoke, selectRelay: selectAfterRevoke } }
      )
    ).rejects.toThrow('work_consent_revoked')

    expect(setAfterRevoke).not.toHaveBeenCalled()
    expect(selectAfterRevoke).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
  })

  it('never adopts a post-tap revoke revision as acceptedRevision when Continue starts with empty cache (R4-1)', async () => {
    const delayedBaselineRead = deferred<WorkAccountConsentRecord>()
    const delayedConnections = deferred<AccountConnectionsView>()
    const readAccountConsent = vi
      .fn<() => Promise<WorkAccountConsentRecord>>()
      .mockReturnValueOnce(delayedBaselineRead.promise)
      .mockResolvedValueOnce(REVOKED)
    const setAccountConsent = vi.fn(async () => ON)
    const port = { ...bridge([ACCOUNT_CONNECTIONS_FIXTURE]), readAccountConsent, setAccountConsent }
    port.readConnections.mockReturnValueOnce(delayedConnections.promise)

    // 1. Empty consent cache -> user clicks Continue (no acceptedConsentRevision yet; starts baseline read).
    expect($workAccountConsent.get().record).toBeNull()
    const connecting = continueAccountConnect({ plan: 'codex', mode: 'connect' }, port)
    await vi.waitFor(() => expect(readAccountConsent).toHaveBeenCalledTimes(1))

    // 2. While the baseline read is in flight, a concurrent revoke lands in the store (rev 2).
    await revokeWorkAccountConsent({ revokeAccountConsent: async () => REVOKED })
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })

    // 3. Delayed baseline read resolves stale (rev 0), then sign-in completes and final read returns rev 2 revoked.
    delayedBaselineRead.resolve(OFF)
    delayedConnections.resolve(ACCOUNT_CONNECTIONS_FIXTURE)
    await connecting
    await vi.advanceTimersByTimeAsync(0)

    // MUST NOT adopt rev 2 as acceptedRevision and MUST NOT call setAccountConsent!
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: REVOKED, error: null })
    expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' })
  })
})
