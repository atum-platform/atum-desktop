import type { IpcMain, IpcMainInvokeEvent } from 'electron'

import { MATRIX_WORK_IPC, parseMatrixWorkRequest } from '../../../shared/matrix-work'

import type { WorkSurface } from './surface'

/** The Matrix window's Work requests. `requireUi` is main's own check that the sender is the Matrix UI frame. */
export function registerMatrixWorkIpc(
  ipc: Pick<IpcMain, 'handle'>,
  surface: Pick<
    WorkSurface,
    | 'getSurfaceMode'
    | 'getSidebar'
    | 'getAttention'
    | 'runCommand'
    | 'openRelayApproval'
    | 'setSurfaceMode'
    | 'readAgentPlans'
    | 'selectRelay'
    | 'open'
    | 'openPlanConnect'
    | 'openSettingsPage'
    | 'leaveSettings'
    | 'read'
    | 'readConnections'
    | 'readPlanLabels'
    | 'readLocalPlans'
    | 'localPlanAction'
    | 'readPlanConsent'
    | 'retry'
    | 'revokePlanConsent'
    | 'setPlanConsent'
    | 'readAccountConsent'
    | 'setAccountConsent'
    | 'revokeAccountConsent'
    | 'setWork'
    | 'readPet'
    | 'writePet'
    | 'readPetCatalog'
    | 'publishGeneratedPet'
    | 'beginPetVisit'
    | 'openPetOverlay'
    | 'notifyPetChanged'
  >,
  requireUi: (event: IpcMainInvokeEvent) => void
): void {
  ipc.handle(MATRIX_WORK_IPC.request, async (event, value: unknown) => {
    requireUi(event)
    const request = parseMatrixWorkRequest(value)

    if (!request) {
      throw new Error('matrix_work_request_invalid')
    }

    switch (request.kind) {
      case 'getSurfaceMode': return surface.getSurfaceMode()

      case 'getSidebar': return surface.getSidebar()

      case 'getAttention': return surface.getAttention()

      case 'runCommand': return surface.runCommand(request.command)

      case 'openRelayApproval': return surface.openRelayApproval({ threadId: request.threadId, runId: request.runId })

      case 'setSurfaceMode': return surface.setSurfaceMode(request.projectId, request.mode)

      case 'readAgentPlans': return surface.readAgentPlans(request.principal)

      case 'selectRelay': return surface.selectRelay(request.principal, request.model, request.plan, request.effort, request.expectedRevision)


      case 'read':
        return surface.read()

      case 'open':
        return surface.open()

      case 'retry':
        return surface.retry()

      case 'setWork':
        return surface.setWork(request.on)

      case 'openPlanConnect':
        return surface.openPlanConnect(request.plan)

      case 'openSettings':
        return surface.openSettingsPage(request.page)

      case 'leaveSettings':
        return surface.leaveSettings()

      case 'readConnections':
        return surface.readConnections()

      case 'readPlanLabels':
        return surface.readPlanLabels()

      case 'readLocalPlans':
        return surface.readLocalPlans()

      case 'localPlanAction':
        return surface.localPlanAction(request.plan, request.action)

      case 'readPlanConsent':
        return request.plan ? surface.readPlanConsent(request.plan) : surface.readPlanConsent()

      case 'setPlanConsent':
        return request.plan ? surface.setPlanConsent(request.consent, request.plan) : surface.setPlanConsent(request.consent)

      case 'revokePlanConsent':
        return request.plan ? surface.revokePlanConsent(request.plan) : surface.revokePlanConsent()

      case 'readAccountConsent':
        return surface.readAccountConsent()

      case 'setAccountConsent':
        return surface.setAccountConsent(request.input)

      case 'revokeAccountConsent':
        return surface.revokeAccountConsent()

      case 'readPet':
        return surface.readPet()

      case 'writePet':
        return surface.writePet(request.revision, request.pet)

      case 'readPetCatalog':
        return surface.readPetCatalog()

      case 'publishGeneratedPet':
        return surface.publishGeneratedPet(request.input)

      case 'beginPetVisit':
        return surface.beginPetVisit()

      case 'openPetOverlay':
        return surface.openPetOverlay()

      case 'notifyPetChanged':
        return surface.notifyPetChanged()
    }
  })
}
