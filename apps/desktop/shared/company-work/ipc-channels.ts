/**
 * Pure IPC channel constants for Company Work (`D1-pane`).
 * Split from `./ipc` so Electron preload bundles do not pull Zod or protocol schemas.
 */
export const MATRIX_COMPANY_WORK_IPC = {
  request: 'matrix:company-work:request',
  changed: 'matrix:company-work:changed'
} as const
