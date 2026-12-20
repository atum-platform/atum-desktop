import { contextBridge, ipcRenderer } from 'electron'

import { WORK_DELIVERABLE_OPEN_CHANNEL, WORK_DELIVERABLE_STATUS_CHANNEL } from './deliverable-contract'
import { WORK_PEER_ENVIRONMENTS_GET_CHANNEL, WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL } from './peer-contract'
import {
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL
} from './pet-contract'
import { WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, WORK_PROVIDER_SIGN_IN_CHANNEL } from './provider-sign-in'
import { WORK_OPEN_HOST_SETTINGS_CHANNEL, WORK_SETTINGS_CLOSED_CHANNEL } from './settings-contract'
import { workShellInfo } from './shell-contract'
import {
  WORK_VIEW_STATE_CONFIRM_CHANNEL,
  WORK_VIEW_STATE_GET_CHANNEL,
  WORK_VIEW_STATE_KEYS,
  WORK_VIEW_STATE_MIRROR_CHANNEL,
  type WorkViewStateImportPayload
} from './view-state-contract'

/**
 * Mirrors ONLY the two allowlisted Work view-state `localStorage` keys to main's JSON file
 * whenever they change, so state survives loopback port changes without reading Chromium LevelDB.
 */
function createViewStateMirror() {
  let lastRightPanel: string | null | undefined
  let lastPresentationSlide: string | null | undefined
  let importing = false

  const sync = (): void => {
    if (importing) {return}

    let rightPanelState: string | null
    let presentationSlideState: string | null

    try {
      rightPanelState = localStorage.getItem(WORK_VIEW_STATE_KEYS.rightPanel)
      presentationSlideState = localStorage.getItem(WORK_VIEW_STATE_KEYS.presentationSlide)
    } catch {
      return
    }

    if (rightPanelState === lastRightPanel && presentationSlideState === lastPresentationSlide) {
      return
    }

    // Missing on first paint is not a deletion. Only send a clear for a key seen in this page.
    const update = {
      ...(rightPanelState !== null || lastRightPanel != null ? { rightPanelState } : {}),
      ...(presentationSlideState !== null || lastPresentationSlide != null ? { presentationSlideState } : {})
    }
    if (!Object.keys(update).length) {return}
    lastRightPanel = rightPanelState
    lastPresentationSlide = presentationSlideState
    void ipcRenderer.invoke(WORK_VIEW_STATE_MIRROR_CHANNEL, update).catch(() => false).then(saved => {
      if (!saved && lastRightPanel === rightPanelState && lastPresentationSlide === presentationSlideState) {
        lastRightPanel = lastPresentationSlide = undefined
      }
    })
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('DOMContentLoaded', sync, { once: true })
    window.addEventListener('pagehide', sync)
    window.addEventListener('beforeunload', sync)
    window.addEventListener('blur', sync)

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          sync()
        }
      })
    }
  }

  return {
    async get() {
      importing = true
      const result: WorkViewStateImportPayload = await ipcRenderer.invoke(WORK_VIEW_STATE_GET_CHANNEL)
      if (result.candidates.length === 0) {
        importing = false
        sync()
      }
      return result
    },
    async confirm(origins: unknown) {
      const result = await ipcRenderer.invoke(WORK_VIEW_STATE_CONFIRM_CHANNEL, origins)
      if (result) {
        importing = false
        sync()
      }
      return result
    }
  }
}

const viewStateMirror = createViewStateMirror()

contextBridge.exposeInMainWorld('atumWork', {
  getPeerEnvironments: () => ipcRenderer.invoke(WORK_PEER_ENVIRONMENTS_GET_CHANNEL),
  refreshPeerEnvironments: () => ipcRenderer.invoke(WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL),
  getConnectAssertion: () => ipcRenderer.invoke('atum:work:connect-assertion'),
  reportStartupPhase: (phase: unknown) => ipcRenderer.invoke('atum:work:startup-phase', phase),
  reportSurfaceMode: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:surface-mode-changed', snapshot),
  reportSidebar: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:sidebar-changed', snapshot),
  reportAttention: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:attention-changed', snapshot),
  getPet: () => ipcRenderer.invoke(WORK_PET_GET_CHANNEL),
  writePet: (patch: unknown) => ipcRenderer.invoke(WORK_PET_WRITE_CHANNEL, patch),
  openPetStore: () => ipcRenderer.invoke(WORK_PET_OPEN_STORE_CHANNEL),
  openPetOverlay: () => ipcRenderer.invoke(WORK_PET_OPEN_OVERLAY_CHANNEL),
  readModelAccess: () => ipcRenderer.invoke('atum:work:read-model-access'),
  openProtons: () => ipcRenderer.invoke('atum:work:open-protons'),
  openProviderSignIn: (provider: unknown, url: unknown) => navigator.userActivation.isActive
    ? ipcRenderer.invoke(WORK_PROVIDER_SIGN_IN_CHANNEL, { provider, url })
    : Promise.resolve(false),
  copyAntigravitySignIn: (url: unknown) => navigator.userActivation.isActive
    ? ipcRenderer.invoke(WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, url)
    : Promise.resolve(false),
  // The title bar names the open thread from reportSidebar's `thread`, so the view drops its own breadcrumb row.
  hostsThreadTitle: true,
  // S1: Work's gear opens Atum's Settings › Work (a closed list of sections; only on a click or key press).
  openSettings: (target: unknown) => navigator.userActivation.isActive
    ? ipcRenderer.invoke(WORK_OPEN_HOST_SETTINGS_CHANNEL, target)
    : Promise.resolve(false),
  // S2: Atum draws the frame above Work's own pages ("Settings / Work / Work preferences") and owns the way back.
  hostsSettingsFrame: true,
  // REQ-WORK-CHATS-UNIFIED-SHELL-01 S1: static, read-only. The Kit shell contract version and the window's material
  // (main's launch argument), so the guest sets the same html[data-atum-vibrancy] the shared shell sheet reads.
  shell: workShellInfo(process.argv),
  reportSettingsClosed: () => ipcRenderer.invoke(WORK_SETTINGS_CLOSED_CHANNEL),
  getDeliverable: (identity: unknown) => ipcRenderer.invoke(WORK_DELIVERABLE_STATUS_CHANNEL, identity),
  openDeliverable: (identity: unknown) => ipcRenderer.invoke(WORK_DELIVERABLE_OPEN_CHANNEL, identity),
  getViewStateImport: viewStateMirror.get,
  confirmViewStateImport: viewStateMirror.confirm
})
