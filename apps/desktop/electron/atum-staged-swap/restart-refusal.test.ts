import { describe, expect, it, vi } from 'vitest'

import { drainMatrixRuntimes, matrixShutdownCause } from '../matrix/runtime-drain'
import { WorkSessionError } from '../work/session/redact'

import {
  admitRestart,
  prepareUpdateRestart,
  RESTART_REFUSAL,
  type RestartAttempt,
  RestartOpenWorkError,
  type RestartPreflight,
  restartRefusalLine,
  type RestartWrites,
  settleRestart,
  UPDATE_RESTART_ACCOUNT_WAIT_MS,
  UPDATE_RESTART_SECURITY_CEILING_MS,
  updateRestartGate,
  waitForRestartWrites,
  WORK_TERMINAL_ACTIVE
} from './restart-refusal'

describe('restartRefusalLine', () => {
  it('names the phase, the coded cause and the error class of every refused update restart', () => {
    expect(restartRefusalLine('work', new Error('work_update_pin_incompatible')))
      .toBe('[updates] restart refused phase=work cause=work_update_pin_incompatible class=Error')
    expect(restartRefusalLine('work', new WorkSessionError('work_pin_unverified')))
      .toBe('[updates] restart refused phase=work cause=work_pin_unverified class=WorkSessionError')
    expect(restartRefusalLine('work', new WorkSessionError('work_update_rolled_back', 'work_trial_deadline')))
      .toBe('[updates] restart refused phase=work cause=work_update_rolled_back cause=work_trial_deadline class=WorkSessionError')
    expect(restartRefusalLine('local_work', new RestartOpenWorkError([{ kind: 'terminal', count: 1 }, { kind: 'download', count: 2 }])))
      .toBe('[updates] restart refused phase=local_work cause=update_restart_open_work cause=terminal_1_download_2 class=RestartOpenWorkError')
    expect(restartRefusalLine('recheck', new Error(RESTART_REFUSAL.ownerChanged)))
      .toBe('[updates] restart refused phase=recheck cause=update_restart_owner_changed class=Error')
    expect(restartRefusalLine('admit', new Error(RESTART_REFUSAL.accountBusy)))
      .toBe('[updates] restart refused phase=admit cause=update_restart_account_busy class=Error')
  })

  it('never writes a message, path or identifier: only a plain code, or unexpected_error with the class', () => {
    for (const [error, kind] of [
      [new Error('ENOENT: no such file, open \'/workspace/session/update.json\''), 'Error'],
      [new TypeError('Cannot read properties of undefined (reading \'pid\')'), 'TypeError'],
      ['synthetic-owner-id', 'string'],
      [{ message: 'work_update_pin_incompatible' }, 'object'],
      [undefined, 'undefined']
    ] as const) {
      expect(restartRefusalLine('work', error)).toBe(`[updates] restart refused phase=work cause=unexpected_error class=${kind}`)
    }
  })
})

/** An invocation slot as main.ts holds it for a room turn (`agentRuntime.invocation`). */
function invocationSlot(settleOnAbort: boolean) {
  const abort = new AbortController()

  const pending = new Promise<void>((_resolve, reject) => {
    if (settleOnAbort) {abort.signal.addEventListener('abort', () => reject(new Error('aborted')))}
  })

  return { abort, roomId: '!room:test', pending }
}

function drainTarget(invocation: ReturnType<typeof invocationSlot>) {
  return {
    operation: false,
    invocation,
    lease: { drain: vi.fn(() => true), release: vi.fn(async () => {}) },
    listener: { drainAndStop: vi.fn() }
  }
}

describe('updateRestartGate: what may hold an update restart', () => {
  const quiet = { accountWrite: false, agents: [], verification: undefined }

  it('goes ahead with nothing in flight', () => {
    expect(updateRestartGate(quiet)).toBeNull()
  })

  it('never holds for runs: a running turn, a stale invocation, a turn waiting on another Mac’s lease, a remote run', () => {
    expect(updateRestartGate({
      ...quiet,
      agents: [
        // A turn running here: the quit drain waits for it (runtime-drain.ts), then it is checkpointed.
        { invocation: { roomId: '!room' }, operation: true, executionPending: true },
        // A stale invocation slot whose promise never settled.
        { invocation: invocationSlot(false) },
        // A durable local turn waiting while another Mac holds the answering lease: it resumes after the restart.
        { executionPending: true },
        // An agent whose runs are all on another Mac: nothing of it is in this process.
        {}
      ]
    })).toBeNull()
  })

  it('admits a stale invocation, then the quit drain judges it: settled after the abort updates, never settled does not', async () => {
    vi.useFakeTimers()
    const clean = [['sdk', { status: 'fulfilled', value: undefined }]] as const

    try {
      for (const [settleOnAbort, cause] of [[true, null], [false, 'turn']] as const) {
        const slot = invocationSlot(settleOnAbort)
        expect(updateRestartGate({ ...quiet, agents: [{ invocation: slot, operation: true, executionPending: true }] })).toBeNull()

        const draining = drainMatrixRuntimes([drainTarget(slot)], { holdOperations: true, reason: 'cancelled', timeoutMs: 15_000 })
        await vi.advanceTimersByTimeAsync(15_000)
        const drained = await draining
        expect(drained.timedOut).toBe(true)
        expect(slot.abort.signal.aborted).toBe(true)

        const judged = matrixShutdownCause(drained, clean, 5_000)
        await vi.advanceTimersByTimeAsync(5_000)
        await expect(judged).resolves.toBe(cause)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('never holds for a verification waiting on another device', () => {
    expect(updateRestartGate({ ...quiet, verification: 'requested' })).toBeNull()
  })

  it('holds, with its own cause, only for an account or security write in flight', () => {
    expect(updateRestartGate({ ...quiet, accountWrite: true })).toBe(RESTART_REFUSAL.accountBusy)
    expect(updateRestartGate({ ...quiet, securityWrite: true })).toBe(RESTART_REFUSAL.securityBusy)
    expect(updateRestartGate({ ...quiet, accountWrite: true, securityWrite: true })).toBe(RESTART_REFUSAL.securityBusy)
  })
})

describe('waitForRestartWrites: one attempt, one deadline; a security write is never cut off (Sol R1 P1 #1-#3)', () => {
  /** A fake monotonic clock; `at` runs each scheduled change once its time is reached. */
  function clock(changes: Record<number, () => void> = {}) {
    let at = 0
    const sleeps: number[] = []

    return {
      now: () => at,
      sleeps,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        at += ms

        for (const [time, change] of Object.entries(changes)) {
          if (at >= Number(time)) {
            change()
            delete changes[Number(time)]
          }
        }
      },
      pollMs: 300
    }
  }

  const attempt = (anyway = false): RestartAttempt => ({ anyway, startedAt: 0, cancelled: false })

  function writes(initial: Partial<RestartWrites> = {}) {
    const value: RestartWrites = { gate: null, failures: 0, ...initial }

    return { value, read: () => ({ ...value }) }
  }

  it('a sign-in that clears within the deadline goes ahead by itself', async () => {
    const state = writes({ gate: RESTART_REFUSAL.accountBusy })
    const time = clock({ 1_200: () => {state.value.gate = null} })

    await expect(waitForRestartWrites(attempt(), state.read, 0, time)).resolves.toBeNull()
    expect(time.now()).toBeLessThan(UPDATE_RESTART_ACCOUNT_WAIT_MS)
  })

  it('a sign-in past the deadline is named, at the deadline exactly: the last sleep is capped by the time left', async () => {
    const time = clock()

    await expect(waitForRestartWrites(attempt(), writes({ gate: RESTART_REFUSAL.accountBusy }).read, 0, time))
      .resolves.toBe(RESTART_REFUSAL.accountBusy)
    expect(time.now()).toBe(UPDATE_RESTART_ACCOUNT_WAIT_MS)
    expect(time.sleeps.at(-1)).toBe(UPDATE_RESTART_ACCOUNT_WAIT_MS % 300)
  })

  it('every wait in the attempt shares one deadline: admission, its recheck and the quit recheck never get a fresh 5 s', async () => {
    const state = writes({ gate: RESTART_REFUSAL.accountBusy })
    const time = clock({ 4_000: () => {state.value.gate = null} })
    const once = attempt()

    // Admission waits 4 s; then a second sign-in write starts before the quit recheck.
    await expect(waitForRestartWrites(once, state.read, 0, time)).resolves.toBeNull()
    state.value.gate = RESTART_REFUSAL.accountBusy

    await expect(waitForRestartWrites(once, state.read, 0, time)).resolves.toBe(RESTART_REFUSAL.accountBusy)
    expect(time.now()).toBe(UPDATE_RESTART_ACCOUNT_WAIT_MS)
  })

  it('Restart anyway never gets past a sign-in or security write', async () => {
    const time = clock()

    await expect(waitForRestartWrites(attempt(true), writes({ gate: RESTART_REFUSAL.accountBusy }).read, 0, time))
      .resolves.toBe(RESTART_REFUSAL.accountBusy)
    await expect(waitForRestartWrites(attempt(true), writes({ gate: RESTART_REFUSAL.securityBusy }).read, 0, clock()))
      .resolves.toBe(RESTART_REFUSAL.securityTimeout)
  })

  it('a security write that completes within the ceiling: keeps waiting past 5 s, then restarts by itself', async () => {
    const state = writes({ gate: RESTART_REFUSAL.securityBusy })
    const time = clock({ 20_000: () => {state.value.gate = null} })

    await expect(waitForRestartWrites(attempt(), state.read, 0, time)).resolves.toBeNull()
    expect(time.now()).toBeGreaterThanOrEqual(20_000)
    expect(time.now()).toBeLessThan(UPDATE_RESTART_SECURITY_CEILING_MS)
  })

  it('a security write that fails: named as a failure, and Atum does not restart', async () => {
    const state = writes({ gate: RESTART_REFUSAL.securityBusy, failures: 2 })
    // The write ends in failure: it no longer holds, but it failed since the attempt began.
    const time = clock({ 3_000: () => {state.value.gate = null; state.value.failures = 3} })

    await expect(waitForRestartWrites(attempt(), state.read, 2, time)).resolves.toBe(RESTART_REFUSAL.securityFailed)
    expect(time.now()).toBe(3_000)
  })

  it('a security write past the one-minute ceiling: named, at the ceiling exactly, and Atum does not restart', async () => {
    const time = clock()

    await expect(waitForRestartWrites(attempt(), writes({ gate: RESTART_REFUSAL.securityBusy }).read, 0, time))
      .resolves.toBe(RESTART_REFUSAL.securityTimeout)
    expect(time.now()).toBe(UPDATE_RESTART_SECURITY_CEILING_MS)
  })

  it('Later stops the wait without restarting', async () => {
    const once = attempt()
    const time = clock({ 2_000: () => {once.cancelled = true} })

    await expect(waitForRestartWrites(once, writes({ gate: RESTART_REFUSAL.securityBusy }).read, 0, time))
      .resolves.toBe(RESTART_REFUSAL.cancelled)
    expect(time.now()).toBe(2_100)
  })

  it('never waits when nothing is in flight', async () => {
    const time = clock()

    await expect(waitForRestartWrites(attempt(), writes().read, 0, time)).resolves.toBeNull()
    expect(time.now()).toBe(0)
  })
})

describe('settleRestart: the attempt stays bound to the account it started on (Sol R1 P1 #2)', () => {
  function account(initial: string) {
    let active = initial
    const started = active

    return { switchTo: (next: string) => {active = next}, currentOwner: () => active === started }
  }

  const sleepUntil = (changes: Map<number, () => void>) => {
    let at = 0

    return {
      now: () => at,
      sleep: async (ms: number) => {
        at += ms

        for (const [time, change] of changes) {if (at >= time) {change(); changes.delete(time)}}
      }
    }
  }

  it('a sign-in that lands while Restart waits is a changed account, never silently adopted', async () => {
    const owner = account('@a:atum')
    const state: RestartWrites = { gate: RESTART_REFUSAL.accountBusy, failures: 0 }
    // The write in flight was switching accounts: when it clears, a different account is active.
    const clock = sleepUntil(new Map([[1_000, () => {state.gate = null; owner.switchTo('@b:atum')}]]))
    const bound = { attempt: { anyway: false, startedAt: 0, cancelled: false }, currentOwner: owner.currentOwner, failuresBefore: 0 }

    await expect(settleRestart(bound, () => ({ ...state }), clock)).resolves.toBe(RESTART_REFUSAL.ownerChanged)
  })

  it('the quit recheck revalidates after its own wait: an account change during the final wait refuses teardown', async () => {
    const owner = account('@a:atum')
    const bound = { attempt: { anyway: true, startedAt: 0, cancelled: false }, currentOwner: owner.currentOwner, failuresBefore: 0 }

    // Admission: nothing in flight, same account.
    await expect(settleRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => 100 })).resolves.toBeNull()

    // Quit recheck: a sign-in write is in flight, and the account changes before it clears.
    const state: RestartWrites = { gate: RESTART_REFUSAL.accountBusy, failures: 0 }
    const clock = sleepUntil(new Map([[300, () => {owner.switchTo('@b:atum'); state.gate = null}]]))

    await expect(settleRestart(bound, () => ({ ...state }), clock)).resolves.toBe(RESTART_REFUSAL.ownerChanged)
  })

  it('goes ahead when the writes clear and the account is the one it started on', async () => {
    const owner = account('@a:atum')
    const bound = { attempt: { anyway: false, startedAt: 0, cancelled: false }, currentOwner: owner.currentOwner, failuresBefore: 0 }

    await expect(settleRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => 100 })).resolves.toBeNull()
  })

  it('an account that changed before the wait is named as the change, never as the sign-in that made it', async () => {
    const owner = account('@a:atum')
    const bound = { attempt: { anyway: false, startedAt: 0, cancelled: false }, currentOwner: owner.currentOwner, failuresBefore: 0 }

    owner.switchTo('@b:atum')
    // B's sign-in is still finishing, and the 5 s are long gone: still "The active account changed."
    await expect(settleRestart(bound, () => ({ gate: RESTART_REFUSAL.accountBusy, failures: 0 }), { now: () => 30_000 }))
      .resolves.toBe(RESTART_REFUSAL.ownerChanged)
  })
})

describe('settleRestart: the press-time ceiling holds at every later check, not only admission (Sol R3 P1 #2)', () => {
  const bound = () => ({
    attempt: { anyway: false, startedAt: 0, cancelled: false } as RestartAttempt,
    currentOwner: () => true,
    failuresBefore: 0
  })

  it('admission at 59 s, then the stage recheck at 61 s: refused as expired, never admitted', async () => {
    const attempt = bound()

    await expect(admitRestart(attempt, () => ({ gate: null, failures: 0 }), { now: () => 59_000 })).resolves.toBeNull()
    await expect(settleRestart(attempt, () => ({ gate: null, failures: 0 }), { now: () => 61_000 }))
      .resolves.toBe(RESTART_REFUSAL.expired)
  })

  it('the final check before the quit, after a slow preparation, is past the ceiling: expired', async () => {
    await expect(settleRestart(bound(), () => ({ gate: null, failures: 0 }), { now: () => UPDATE_RESTART_SECURITY_CEILING_MS }))
      .resolves.toBe(RESTART_REFUSAL.expired)
    await expect(settleRestart(bound(), () => ({ gate: null, failures: 0 }), { now: () => UPDATE_RESTART_SECURITY_CEILING_MS - 1 }))
      .resolves.toBeNull()
  })

  it('a more specific cause still wins past the ceiling: a changed account, a failed or running security write', async () => {
    const after = { now: () => 61_000 }

    await expect(settleRestart({ ...bound(), currentOwner: () => false }, () => ({ gate: null, failures: 0 }), after))
      .resolves.toBe(RESTART_REFUSAL.ownerChanged)
    await expect(settleRestart(bound(), () => ({ gate: null, failures: 1 }), after)).resolves.toBe(RESTART_REFUSAL.securityFailed)
    await expect(settleRestart(bound(), () => ({ gate: RESTART_REFUSAL.securityBusy, failures: 0 }), after))
      .resolves.toBe(RESTART_REFUSAL.securityTimeout)
  })
})

describe('admitRestart: bound at the press, counted from the press, whatever the updater did first (Sol R2 P1 #3)', () => {
  function account(initial: string) {
    let active = initial
    const started = active

    return { switchTo: (next: string) => {active = next}, currentOwner: () => active === started }
  }

  const attempt = (): RestartAttempt => ({ anyway: false, startedAt: 0, cancelled: false })

  it('A → B while the updater refreshed its feed or waited on another action: refused as a changed account', async () => {
    // Bound at the press, to A (desktop-services.ts `restart`).
    const owner = account('@a:atum')
    const bound = { attempt: attempt(), currentOwner: owner.currentOwner, failuresBefore: 0 }

    // The updater's wait (DesktopUpdates.ts admitAfterActiveAction, up to 90 s): B signs in meanwhile.
    owner.switchTo('@b:atum')

    await expect(admitRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => 20_000 }))
      .resolves.toBe(RESTART_REFUSAL.ownerChanged)
  })

  it('a sign-in still running at admission gets what is left of 5 s from the press, not a fresh 5 s', async () => {
    let now = 4_000
    const sleep = vi.fn(async (ms: number) => {now += ms})
    const bound = { attempt: attempt(), currentOwner: () => true, failuresBefore: 0 }

    await expect(admitRestart(bound, () => ({ gate: RESTART_REFUSAL.accountBusy, failures: 0 }), { now: () => now, sleep, pollMs: 100 }))
      .resolves.toBe(RESTART_REFUSAL.accountBusy)
    expect(now).toBe(UPDATE_RESTART_ACCOUNT_WAIT_MS)
  })

  it('a security failure since the press refuses, even one from before admission', async () => {
    const bound = { attempt: attempt(), currentOwner: () => true, failuresBefore: 3 }

    await expect(admitRestart(bound, () => ({ gate: null, failures: 4 }), { now: () => 1_000 }))
      .resolves.toBe(RESTART_REFUSAL.securityFailed)
  })

  it('an updater wait past the one-minute ceiling ends the attempt with its own cause, never runs past it', async () => {
    const bound = { attempt: attempt(), currentOwner: () => true, failuresBefore: 0 }

    await expect(admitRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => UPDATE_RESTART_SECURITY_CEILING_MS }))
      .resolves.toBe(RESTART_REFUSAL.expired)
    await expect(admitRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => UPDATE_RESTART_SECURITY_CEILING_MS - 1 }))
      .resolves.toBeNull()
  })

  it('Later pressed while the updater waited: nothing to admit, nothing to say', async () => {
    const bound = { attempt: { ...attempt(), cancelled: true }, currentOwner: () => true, failuresBefore: 0 }

    await expect(admitRestart(bound, () => ({ gate: null, failures: 0 }), { now: () => 1 })).resolves.toBe(RESTART_REFUSAL.cancelled)
  })
})

describe('prepareUpdateRestart: open work is a warning with Restart anyway, never a refusal', () => {
  function preflight(open: Partial<{ document: boolean; terminals: number; downloads: number; browserBusy: boolean; workTerminal: boolean }> = {}) {
    const prepareWork = vi.fn(async (allowTerminal: boolean) => {
      if (open.workTerminal && !allowTerminal) {throw new Error(WORK_TERMINAL_ACTIVE)}

      return { pin: '0.1.41' }
    })

    const value: RestartPreflight<{ pin: string }> = {
      saveDocuments: vi.fn(async () => {if (open.document) {throw new Error('MATRIX_DOCUMENT_CLOSE_REFUSED')}}),
      terminals: () => open.terminals ?? 0,
      downloads: () => open.downloads ?? 0,
      browserIdle: async () => !open.browserBusy,
      prepareWork
    }

    return { value, prepareWork }
  }

  const phase = () => {}

  it.each([
    ['an unsaved document', { document: true }, [{ kind: 'document', count: 1 }]],
    ['a running download', { downloads: 1 }, [{ kind: 'download', count: 1 }]],
    ['a terminal in Atum', { terminals: 2 }, [{ kind: 'terminal', count: 2 }]],
    ['a terminal attached to Work', { workTerminal: true }, [{ kind: 'work_terminal', count: 1 }]],
    ['the agent browser busy or with unsaved input', { browserBusy: true }, [{ kind: 'browser', count: 1 }]]
  ] as const)('%s: warns by name, and Restart anyway goes ahead', async (_name, open, warned) => {
    const first = preflight(open)
    const error = await prepareUpdateRestart(first.value, false, phase).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(RestartOpenWorkError)
    expect((error as RestartOpenWorkError).message).toBe(RESTART_REFUSAL.openWork)
    expect((error as RestartOpenWorkError).open).toEqual(warned)

    const anyway = preflight(open)
    await expect(prepareUpdateRestart(anyway.value, true, phase)).resolves.toEqual({ pin: '0.1.41' })
    expect(anyway.prepareWork).toHaveBeenCalledWith(true)
    // The checkpoint still saves what it can before the restart.
    expect(anyway.value.saveDocuments).toHaveBeenCalledOnce()
  })

  it('a running download never hides unsaved input in the agent browser: both are named (Sol R1 P2)', async () => {
    const { value } = preflight({ downloads: 1, browserBusy: true })
    const error = await prepareUpdateRestart(value, false, phase).catch((caught: unknown) => caught) as RestartOpenWorkError

    expect(error.open).toEqual([{ kind: 'download', count: 1 }, { kind: 'browser', count: 1 }])
  })

  it('names everything open at once ("1 terminal open, 1 download in progress")', async () => {
    const { value } = preflight({ terminals: 1, downloads: 1, workTerminal: true })
    const error = await prepareUpdateRestart(value, false, phase).catch((caught: unknown) => caught) as RestartOpenWorkError

    expect(error.open).toEqual([
      { kind: 'terminal', count: 1 },
      { kind: 'download', count: 1 },
      { kind: 'work_terminal', count: 1 }
    ])
  })

  it('goes ahead with no warning when nothing is open', async () => {
    await expect(prepareUpdateRestart(preflight().value, false, phase)).resolves.toEqual({ pin: '0.1.41' })
  })

  it('Work’s own refusals still refuse, even with Restart anyway, and win over warnings', async () => {
    const value: RestartPreflight<null> = {
      ...preflight({ terminals: 1 }).value,
      prepareWork: async () => {throw new Error('work_update_owner_busy')}
    }

    await expect(prepareUpdateRestart(value, false, phase)).rejects.toThrow('work_update_owner_busy')
    await expect(prepareUpdateRestart(value, true, phase)).rejects.toThrow('work_update_owner_busy')
  })
})
