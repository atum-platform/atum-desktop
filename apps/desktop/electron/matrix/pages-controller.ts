/**
 * Minimal stub for the retired bundled Hermes management pages controller
 * (kept until Wave 5 removes the legacy `matrix-pages` IPC/build contract).
 * Local management pages are no longer mounted; `open` rejects with
 * `pages_agent_cloud` for valid chat callers.
 */

import { ipcMain, type WebContents, type WebFrameMain } from 'electron'

import { MATRIX_PAGES_IPC } from '../../shared/matrix-pages'

export interface MatrixPagesControllerDeps {
  /** The one Matrix chat webContents allowed to invoke chat-side IPC. */
  uiContents: () => WebContents | undefined
  /** Exact local Matrix UI document expected in that chat main frame. */
  uiUrl: string
}

interface IpcEvent {
  sender: WebContents
  senderFrame: WebFrameMain
}

export class MatrixPagesController {
  private registered = false
  private disposed = false

  constructor(private readonly deps: MatrixPagesControllerDeps) {}

  acceptsDiagnostics(_event: { sender: unknown; senderFrame: unknown }): boolean {
    return false
  }

  register(): void {
    if (this.registered || this.disposed) {
      return
    }

    this.registered = true
    ipcMain.handle(MATRIX_PAGES_IPC.open, (event: IpcEvent) => this.rejectChat(event, 'pages_agent_cloud'))

    for (const channel of [
      MATRIX_PAGES_IPC.bounds,
      MATRIX_PAGES_IPC.visibility,
      MATRIX_PAGES_IPC.focus,
      MATRIX_PAGES_IPC.close
    ]) {
      ipcMain.handle(channel, (event: IpcEvent) => this.rejectChat(event, 'matrix_pages_view_invalid'))
    }

    for (const channel of [
      MATRIX_PAGES_IPC.context,
      MATRIX_PAGES_IPC.navigateConnections,
      MATRIX_PAGES_IPC.dismiss,
      MATRIX_PAGES_IPC.api,
      MATRIX_PAGES_IPC.media,
      MATRIX_PAGES_IPC.external
    ]) {
      ipcMain.handle(channel, () => ({ error: 'matrix_pages_sender_invalid' }))
    }
  }

  clearAll(): void {}

  clearAgent(_principal: string): void {}

  dispose(): void {
    if (this.disposed) {
      return
    }

    this.disposed = true

    if (this.registered) {
      for (const channel of Object.values(MATRIX_PAGES_IPC)) {
        ipcMain.removeHandler(channel)
      }

      this.registered = false
    }
  }

  private rejectChat(event: IpcEvent, error: string): { error: string } {
    const ui = this.deps.uiContents()

    if (
      this.disposed ||
      !ui ||
      event.sender !== ui ||
      event.senderFrame !== ui.mainFrame ||
      ui.mainFrame.url !== this.deps.uiUrl ||
      event.sender.getURL() !== this.deps.uiUrl
    ) {
      return { error: 'matrix_pages_sender_invalid' }
    }

    return { error }
  }
}
