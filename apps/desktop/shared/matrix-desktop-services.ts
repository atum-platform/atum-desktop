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
   * Something running that a restart interrupts: a turn in this process, a Drive task granting files, or a send in
   * flight. Never a refusal; every Restart entry point shows T3 Code's warning first (copy.ts `restartInterrupts`).
   */
  interruptible?: boolean
  /**
   * The coded cause of the last refused update restart (restart-refusal.ts, Work's `work_*` codes), cleared by the next
   * Restart. The window says it in words (copy.ts `restartRefusal`); never "finish current work".
   */
  restartRefusal?: string | null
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
  restart(expectedVersion?: string): Promise<boolean>
  onChanged(callback: (status: MatrixDesktopServicesStatus) => void): () => void
}

declare global {
  interface Window {
    atumDesktopServices?: MatrixDesktopServicesBridge
    atumDiagnostics?: Pick<MatrixDesktopServicesBridge, 'error'>
  }
}
