import { describe, expect, it } from 'vitest'

import { WorkSessionError } from '../work/session/redact'

import { RESTART_REFUSAL, restartRefusalCode, restartRefusalLine, updateRestartGate } from './restart-refusal'

describe('restartRefusalLine', () => {
  it('names the phase, the coded cause and the error class of every refused update restart', () => {
    expect(restartRefusalLine('work', new Error('work_update_pin_incompatible')))
      .toBe('[updates] restart refused phase=work cause=work_update_pin_incompatible class=Error')
    expect(restartRefusalLine('work', new WorkSessionError('work_pin_unverified')))
      .toBe('[updates] restart refused phase=work cause=work_pin_unverified class=WorkSessionError')
    expect(restartRefusalLine('work', new WorkSessionError('work_update_rolled_back', 'work_trial_deadline')))
      .toBe('[updates] restart refused phase=work cause=work_update_rolled_back cause=work_trial_deadline class=WorkSessionError')
    expect(restartRefusalLine('local_work', new Error(RESTART_REFUSAL.terminalOpen)))
      .toBe('[updates] restart refused phase=local_work cause=update_restart_terminal_open class=Error')
    expect(restartRefusalLine('local_work', new Error(RESTART_REFUSAL.browserBusy)))
      .toBe('[updates] restart refused phase=local_work cause=update_restart_browser_busy class=Error')
    expect(restartRefusalLine('recheck', new Error(RESTART_REFUSAL.ownerChanged)))
      .toBe('[updates] restart refused phase=recheck cause=update_restart_owner_changed class=Error')
    expect(restartRefusalLine('admit', new Error(RESTART_REFUSAL.accountBusy)))
      .toBe('[updates] restart refused phase=admit cause=update_restart_account_busy class=Error')
  })

  it('a document that could not be checkpointed is its own cause, not "unexpected"', () => {
    expect(restartRefusalCode('document', new Error('EACCES: /workspace/doc'))).toBe(RESTART_REFUSAL.documentUnsaved)
    expect(restartRefusalLine('document', new Error('EACCES: /workspace/doc')))
      .toBe('[updates] restart refused phase=document cause=update_restart_document_unsaved class=Error')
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

describe('updateRestartGate: what may hold an update restart', () => {
  const quiet = { accountWrite: false, browserDownloads: false, agents: [], verification: undefined }

  it('goes ahead with nothing in flight', () => {
    expect(updateRestartGate(quiet)).toBeNull()
  })

  it('never holds for runs: a running turn, a stale invocation, a turn waiting on another Mac’s lease, a remote run', () => {
    expect(updateRestartGate({
      ...quiet,
      agents: [
        // A turn running here: the quit drain waits for it (runtime-drain.ts), then it is checkpointed.
        { invocation: { roomId: '!room' }, operation: true, executionPending: true },
        // A stale invocation whose promise never settled.
        { invocation: { pending: new Promise(() => {}) } },
        // A durable local turn waiting while another Mac holds the answering lease: it resumes after the restart.
        { executionPending: true },
        // An agent whose runs are all on another Mac: nothing of it is in this process.
        {}
      ]
    })).toBeNull()
  })

  it('never holds for a verification waiting on another device', () => {
    expect(updateRestartGate({ ...quiet, verification: 'requested' })).toBeNull()
  })

  it('holds, with its own cause, only for an account write or a browser download in flight', () => {
    expect(updateRestartGate({ ...quiet, accountWrite: true })).toBe(RESTART_REFUSAL.accountBusy)
    expect(updateRestartGate({ ...quiet, browserDownloads: true })).toBe(RESTART_REFUSAL.browserDownload)
  })
})
