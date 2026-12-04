import { contextBridge, ipcRenderer } from 'electron'

import { WORK_LEARNING_CHANNEL } from '../../../shared/work-question'

import { WORK_DELIVERABLE_OPEN_CHANNEL, WORK_DELIVERABLE_STATUS_CHANNEL } from './deliverable-contract'
import { WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, WORK_PROVIDER_SIGN_IN_CHANNEL } from './provider-sign-in'

contextBridge.exposeInMainWorld('atumWork', {
  getConnectAssertion: () => ipcRenderer.invoke('atum:work:connect-assertion'),
  reportStartupPhase: (phase: unknown) => ipcRenderer.invoke('atum:work:startup-phase', phase),
  reportSurfaceMode: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:surface-mode-changed', snapshot),
  reportSidebar: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:sidebar-changed', snapshot),
  reportAttention: (snapshot: unknown) => ipcRenderer.invoke('matrix:work:attention-changed', snapshot),
  readModelAccess: () => ipcRenderer.invoke('atum:work:read-model-access'),
  openProtons: () => ipcRenderer.invoke('atum:work:open-protons'),
  openProviderSignIn: (provider: unknown, url: unknown) => navigator.userActivation.isActive
    ? ipcRenderer.invoke(WORK_PROVIDER_SIGN_IN_CHANNEL, { provider, url })
    : Promise.resolve(false),
  copyAntigravitySignIn: (url: unknown) => navigator.userActivation.isActive
    ? ipcRenderer.invoke(WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, url)
    : Promise.resolve(false),
  submitLearning: (input: unknown) => ipcRenderer.invoke(WORK_LEARNING_CHANNEL, input),
  supportsLearningAttachments: true,
  // The title bar names the open thread from reportSidebar's `thread`, so the view drops its own breadcrumb row.
  hostsThreadTitle: true,
  getDeliverable: (identity: unknown) => ipcRenderer.invoke(WORK_DELIVERABLE_STATUS_CHANNEL, identity),
  openDeliverable: (identity: unknown) => ipcRenderer.invoke(WORK_DELIVERABLE_OPEN_CHANNEL, identity)
})
