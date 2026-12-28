/** Isolated atum.panel/1 relay: cosmetics, and the page's own word on what is open. No host capabilities or tokens. */
import { ipcRenderer } from 'electron'

import { APP_PANEL_GUEST_PROFILE, isAppPanelGuestHello, parseAppPanelGuestContext } from '../../shared/app-panel-context-helpers'

/** A page that outpaces this is not debouncing. Its last word is then no word at all. */
const MAX_CONTEXT_MESSAGES_PER_SECOND = 20

const nonce = process.argv.find(arg => arg.startsWith('--atum-panel-nonce='))?.split('=')[1]

if (nonce && window.top === window) {
  /** The document generation main last announced. Never proof of anything: it only dates a message. */
  let contextNonce: string | null = null
  let second = 0
  let used = 0
  let overflowCleared = false

  const withinBudget = () => {
    const at = Math.floor(Date.now() / 1_000)

    if (at !== second) {
      second = at
      used = 0
      overflowCleared = false
    }

    return ++used <= MAX_CONTEXT_MESSAGES_PER_SECOND
  }

  // Main checks every one of these again; the view nonce is what lets it tell this relay apart.
  const relay = (type: string, rest: Record<string, unknown> = {}) =>
    ipcRenderer.send('atum:panel:guest', { profile: APP_PANEL_GUEST_PROFILE, type, nonce, ...rest })

  const relayContext = (body: unknown) => {
    if (contextNonce === null || (body as { nonce?: unknown }).nonce !== contextNonce) {return}

    const message = withinBudget() ? parseAppPanelGuestContext(body) : null

    if (message) {
      relay('context', { message })
    } else if (!overflowCleared) {
      // Only an overflow exhausts this second's clears. A malformed update within budget
      // can still be followed by valid focus and then a clear beyond the limit.
      overflowCleared = used > MAX_CONTEXT_MESSAGES_PER_SECOND
      relay('context-refused', { contextNonce })
    }
  }

  const ready = () => window.postMessage({ profile: 'atum.panel/1', type: 'ready', nonce }, window.location.origin)
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== window.location.origin || event.origin === 'null') {return}
    const body = event.data

    if (!body || typeof body !== 'object' || body.profile !== 'atum.panel/1') {return}

    if (body.type === 'context') {
      relayContext(body)

      return
    }

    if (body.type === 'hello') {
      if (isAppPanelGuestHello(body) && withinBudget()) {relay('hello')}

      return
    }

    if (Object.keys(body).length !== 3 || body.nonce !== nonce || (body.type !== 'ready' && body.type !== 'ack')) {return}

    ipcRenderer.send('atum:panel:guest', body)
  })
  ipcRenderer.on('atum:panel:host', (_event, body) => {
    if (body?.profile === 'atum.panel/1' && body.type === 'host-context' && body.nonce === nonce) {
      window.postMessage(body, window.location.origin)
    }
  })
  // Sent by main to this exact guest, so it needs no second proof; the page sees only the context nonce.
  ipcRenderer.on('atum:panel:context-ready', (_event, body) => {
    if (body?.profile === 'atum.panel/1' && body.type === 'context-ready' && typeof body.nonce === 'string') {
      contextNonce = body.nonce
      window.postMessage({ profile: 'atum.panel/1', type: 'context-ready', nonce: contextNonce }, window.location.origin)
    }
  })
  window.addEventListener('DOMContentLoaded', ready, { once: true })
}
