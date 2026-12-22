import { contextBridge, ipcRenderer } from 'electron'

import {
  MATRIX_SECURITY_SHEET_CHANNELS as channel,
  type MatrixSecuritySheetActionRequest,
  type MatrixSecuritySheetBridge,
  type MatrixSecuritySheetView
} from '../../shared/matrix-security-sheet'

/**
 * Minimal bundled preload for the isolated local security sheet (C4B-1 §3.1).
 *
 * Exposes ONLY the narrow `atumSecuritySheet` bridge for the sheet's own bound operation.
 * Never exposes `atumMatrix`, `matrixSdkHost`, desktop services, diagnostics, chat port,
 * or any generic command bridge. Top frame only.
 */
if (process.isMainFrame) {
  const bridge: MatrixSecuritySheetBridge = {
    read: () => ipcRenderer.invoke(channel.read),
    action: (request: MatrixSecuritySheetActionRequest) =>
      ipcRenderer.invoke(channel.action, {
        version: request?.version,
        token: request?.token,
        operationId: request?.operationId,
        action: request?.action
      }),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, view: MatrixSecuritySheetView | null) => {
        listener(view)
      }

      ipcRenderer.on(channel.changed, receive)

      return () => {
        ipcRenderer.removeListener(channel.changed, receive)
      }
    },
    close: (token?: string, operationId?: string) => ipcRenderer.invoke(channel.close, { token, operationId })
  }

  contextBridge.exposeInMainWorld('atumSecuritySheet', bridge)
}
