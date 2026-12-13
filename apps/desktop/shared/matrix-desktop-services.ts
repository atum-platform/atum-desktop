import type { DesktopUpdateState } from '../vendor/t3-updates/packages/contracts/src/desktopUpdates'

import type { DiagnosticError, ReportingStatus } from './atum-observability'
import type { AtumUpdateChannel, AtumUpdateStatus } from './atum-update-flow'

export const MATRIX_DESKTOP_SERVICES = {
  status: 'matrix:desktop-services:status',
  enabled: 'matrix:desktop-services:enabled',
  feedback: 'matrix:desktop-services:feedback',
  active: 'matrix:desktop-services:active',
  ready: 'matrix:desktop-services:ready',
  error: 'matrix:desktop-services:error',
  check: 'matrix:desktop-services:check',
  channel: 'matrix:desktop-services:channel',
  download: 'matrix:desktop-services:update-download',
  restart: 'matrix:desktop-services:restart',
  restartCancel: 'matrix:desktop-services:restart-cancel',
  changed: 'matrix:desktop-services:changed'
} as const

export interface MatrixDesktopServicesStatus {
  reporting: ReportingStatus
  update: AtumUpdateStatus
  desktopUpdate?: DesktopUpdateState
  version: string
  /** An account write in flight (sign-in, security, device isolation): the only local state that holds a restart. */
  busy: boolean
  /**
   * A security write in flight (recovery key, cross-signing, device isolation): a pending Restart says "Finishing
   * security setup…" and restarts by itself when it is done, or names a failure with Retry (restart-refusal.ts).
   */
  securityBusy?: boolean
  /**
   * Something running that a restart interrupts: a turn in this process, a Drive task granting files, or a send in
   * flight. Never a refusal; every Restart entry point shows T3 Code's warning first (copy.ts `restartInterrupts`).
   */
  interruptible?: boolean
  /**
   * The coded cause of the last refused update restart (restart-refusal.ts, Work's `work_*` codes), cleared by the next
   * Restart. The window says it in words (copy.ts `restartRefusal`); never "finish current work".
   */
  restartRefusal?: string | null
  /**
   * Open work the last Restart found (restart-refusal.ts `prepareUpdateRestart`): a warning, never a refusal. The window
   * names it ("1 terminal open, 1 download in progress") and offers Restart anyway. Cleared by the next Restart.
   */
  restartOpenWork?: readonly MatrixRestartOpenWork[] | null
  /**
   * Why the last update didn't install, when the quit before it was not clean (runtime-drain.ts `matrixShutdownCause`:
   * `turn`, `work`, `drive`, ...). The window says it on this launch and offers Retry (t3-updates/service.ts).
   */
  installFailureCause?: string | null
}

/** Open work a restart closes, by kind and how many (copy: shared/restart-warnings-copy.ts). */
export interface MatrixRestartOpenWork {
  kind: 'terminal' | 'download' | 'browser' | 'document' | 'work_terminal'
  count: number
}

/** Main owns events and identity. Renderers can only signal shell activity/errors. */
export interface MatrixDesktopServicesBridge {
  status(): Promise<MatrixDesktopServicesStatus>
  setEnabled(enabled: boolean): Promise<MatrixDesktopServicesStatus>
  feedback(message: string): Promise<{ sent: boolean }>
  active(): void
  ready(): void
  error(error: DiagnosticError): void
  setUpdateChannel(channel: AtumUpdateChannel): Promise<boolean>
  checkUpdates(): Promise<boolean>
  downloadUpdate?(): Promise<boolean>
  /** `anyway`: Restart anyway after a warning; only refusals Restart anyway can't get past still hold it. */
  restart(expectedVersion?: string, options?: { anyway?: boolean }): Promise<boolean>
  /** Later while Restart waits on a sign-in or security write: it stops waiting and does not restart. */
  cancelRestart?(): Promise<boolean>
  onChanged(callback: (status: MatrixDesktopServicesStatus) => void): () => void
}

declare global {
  interface Window {
    atumDesktopServices?: MatrixDesktopServicesBridge
    atumDiagnostics?: Pick<MatrixDesktopServicesBridge, 'error'>
  }
}
