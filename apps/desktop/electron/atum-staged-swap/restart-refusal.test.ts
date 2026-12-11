import { describe, expect, it } from 'vitest'

import { WorkSessionError } from '../work/session/redact'

import { RESTART_REFUSAL, restartRefusalLine } from './restart-refusal'

describe('restartRefusalLine', () => {
  it('names the phase and the coded cause of a refused update restart', () => {
    expect(restartRefusalLine('work', new Error('work_update_pin_incompatible')))
      .toBe('[updates] restart refused phase=work cause=work_update_pin_incompatible')
    expect(restartRefusalLine('work', new WorkSessionError('work_pin_unverified')))
      .toBe('[updates] restart refused phase=work cause=work_pin_unverified')
    expect(restartRefusalLine('local_work', new Error(RESTART_REFUSAL.terminalOpen)))
      .toBe('[updates] restart refused phase=local_work cause=update_restart_terminal_open')
    expect(restartRefusalLine('recheck', new Error(RESTART_REFUSAL.ownerChanged)))
      .toBe('[updates] restart refused phase=recheck cause=update_restart_owner_changed')
  })

  it('never writes a message, path or identifier: only a plain code or unexpected_error', () => {
    for (const error of [
      new Error('ENOENT: no such file, open \'/workspace/session/update.json\''),
      new Error('Restart postponed because the workspace could not be saved.'),
      'synthetic-owner-id',
      { message: 'work_update_pin_incompatible' },
      undefined
    ]) {
      expect(restartRefusalLine('document', error)).toBe('[updates] restart refused phase=document cause=unexpected_error')
    }
  })
})
