import type { IpcMain, IpcMainInvokeEvent } from 'electron'

import type { ProviderUpdateAction, ProviderUpdatePlan, ProviderUpdatesSnapshot } from '../../../shared/matrix-provider-updates'
import { MATRIX_WORK_IPC, parseMatrixWorkRequest } from '../../../shared/matrix-work'
import { type WorkOwnerMacsResult, workRelayPriorityFailure, type WorkRelayPriorityResult } from '../../../shared/matrix-work-priority'

import type { WorkSurface } from './surface'

/** Background AI plan updates (REQ-PROVIDER-AUTO-UPDATE-01): main's coordinator, read and manual fallback. */
export interface MatrixWorkProviderUpdates {
  snapshot(): ProviderUpdatesSnapshot | null
  act(action: ProviderUpdateAction, plan?: ProviderUpdatePlan): Promise<ProviderUpdatesSnapshot | null>
}

/** The owner's Mac order for AI plan turns, and the Macs it can name. */
export interface MatrixWorkRelayPriorityPort {
  read(): Promise<WorkRelayPriorityResult>
  set(expectedRevision: number, deviceOrder: readonly string[]): Promise<WorkRelayPriorityResult>
  macs(): Promise<WorkOwnerMacsResult>
}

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
    | 'closeSettings'
    | 'cancelSettingsTrip'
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
  requireUi: (event: IpcMainInvokeEvent) => void,
  providerUpdates?: MatrixWorkProviderUpdates,
  onActivity?: () => void,
  relayPriority?: MatrixWorkRelayPriorityPort
): void {
  ipc.handle(MATRIX_WORK_IPC.request, async (event, value: unknown) => {
    requireUi(event)
    const request = parseMatrixWorkRequest(value)

    if (!request) {
      throw new Error('matrix_work_request_invalid')
    }

    if (request.kind === 'read' || request.kind === 'readAgentPlans' || request.kind === 'readLocalPlans' ||
        request.kind === 'readConnections' || request.kind === 'open') {
      onActivity?.()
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


      case 'readRelayPriority':
        return relayPriority?.read() ?? workRelayPriorityFailure(503)

      case 'setRelayPriority':
        return relayPriority?.set(request.expectedRevision, request.deviceOrder) ?? workRelayPriorityFailure(503)

      case 'readOwnerMacs':
        return relayPriority?.macs() ?? { ok: false }

      case 'read':
        return surface.read()

      case 'open':
        return surface.open()

      case 'retry':
        return surface.retry()

      case 'setWork':
        return surface.setWork(request.on)

      case 'openPlanConnect':
        return request.trip === undefined ? surface.openPlanConnect(request.plan) : surface.openPlanConnect(request.plan, request.trip)

      case 'openSettings':
        return surface.openSettingsPage(request.page, {
          ...(request.instance ? { instance: request.instance } : {}),
          ...(request.trip === undefined ? {} : { trip: request.trip })
        })

      case 'leaveSettings':
        return surface.leaveSettings()

      case 'closeSettings':
        return surface.closeSettings()

      case 'cancelSettingsTrip':
        return surface.cancelSettingsTrip(request.serial)

      case 'readConnections':
        return surface.readConnections()

      case 'readPlanLabels':
        return surface.readPlanLabels()

      case 'readLocalPlans':
        return surface.readLocalPlans()

      case 'readProviderUpdates':
        return providerUpdates?.snapshot() ?? null

      case 'providerUpdateAction':
        return providerUpdates ? providerUpdates.act(request.action, request.plan) : null

      case 'localPlanAction':
        return request.trip === undefined
          ? surface.localPlanAction(request.plan, request.action)
          : surface.localPlanAction(request.plan, request.action, request.trip)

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
