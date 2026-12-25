import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_PAGES_IPC } from '../../shared/matrix-pages'

const handlers = vi.hoisted(() => new Map<string, (event: any, ...args: any[]) => unknown>())

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (event: any, ...args: any[]) => unknown) => handlers.set(channel, listener),
    removeHandler: (channel: string) => handlers.delete(channel)
  }
}))

import { MatrixPagesController } from './pages-controller'

const UI_URL = 'atum-matrix://ui/matrix.html'

function setup() {
  const ui = {
    mainFrame: { url: UI_URL },
    getURL: () => UI_URL
  }

  const controller = new MatrixPagesController({
    uiContents: () => ui as any,
    uiUrl: UI_URL
  })

  controller.register()

  return { controller, ui, event: { sender: ui, senderFrame: ui.mainFrame } }
}

beforeEach(() => {
  handlers.clear()
})

describe('MatrixPagesController stub', () => {
  it('rejects open with pages_agent_cloud for valid chat callers and rejects forged senders', () => {
    const { controller, event } = setup()

    expect(handlers.get(MATRIX_PAGES_IPC.open)!(event)).toEqual({ error: 'pages_agent_cloud' })
    expect(handlers.get(MATRIX_PAGES_IPC.close)!(event)).toEqual({ error: 'matrix_pages_view_invalid' })
    expect(handlers.get(MATRIX_PAGES_IPC.open)!({ sender: { getURL: () => 'https://evil.example' }, senderFrame: {} })).toEqual({
      error: 'matrix_pages_sender_invalid'
    })
    expect(handlers.get(MATRIX_PAGES_IPC.api)!(event)).toEqual({ error: 'matrix_pages_sender_invalid' })
    expect(controller.acceptsDiagnostics(event)).toBe(false)

    controller.dispose()
    expect(handlers.size).toBe(0)
  })
})
