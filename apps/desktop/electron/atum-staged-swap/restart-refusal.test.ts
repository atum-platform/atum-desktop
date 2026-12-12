import { describe, expect, it, vi } from 'vitest'

import { drainMatrixRuntimes, matrixShutdownCause } from '../matrix/runtime-drain'
import { WorkSessionError } from '../work/session/redact'

import {
  prepareUpdateRestart,
  RESTART_REFUSAL,
  RestartOpenWorkError,
  type RestartPreflight,
  restartRefusalLine,
  UPDATE_RESTART_ACCOUNT_WAIT_MS,
  updateRestartGate,
  waitForAccountWrite,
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

  it('holds, with its own cause, only for an account write in flight', () => {
    expect(updateRestartGate({ ...quiet, accountWrite: true })).toBe(RESTART_REFUSAL.accountBusy)
  })
})

describe('waitForAccountWrite: a bounded wait, then restart on its own or say why (owner ruling 2026-12-12)', () => {
  function clock() {
    let at = 0

    return { now: () => at, sleep: async (ms: number) => {at += ms} }
  }

  it('goes ahead by itself when the sign-in write clears within the bound', async () => {
    const time = clock()
    let busy = true
    const gate = () => (busy ? RESTART_REFUSAL.accountBusy : null)

    const waited = waitForAccountWrite(gate, {
      ...time,
      sleep: async ms => {
        await time.sleep(ms)

        if (time.now() >= 1_200) {busy = false}
      }
    })

    await expect(waited).resolves.toBeNull()
    expect(time.now()).toBeLessThan(UPDATE_RESTART_ACCOUNT_WAIT_MS)
  })

  it('stops at the bound and reports the cause, so the window offers Restart anyway or Later', async () => {
    const time = clock()

    await expect(waitForAccountWrite(() => RESTART_REFUSAL.accountBusy, time)).resolves.toBe(RESTART_REFUSAL.accountBusy)
    expect(time.now()).toBe(UPDATE_RESTART_ACCOUNT_WAIT_MS)
  })

  it('never waits when nothing is in flight', async () => {
    const time = clock()

    await expect(waitForAccountWrite(() => null, time)).resolves.toBeNull()
    expect(time.now()).toBe(0)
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

  it('names everything open at once ("1 terminal open, 1 download running")', async () => {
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
