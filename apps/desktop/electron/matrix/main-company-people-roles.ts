import type { MatrixIdentity } from '../../shared/matrix'
import type {
  MatrixCompanyMemberDescriptionPatchResult,
  MatrixCompanyMemberDescriptionUpdateInput,
  MatrixCompanyPeopleRolesReadResult
} from '../../shared/matrix-company-people-roles'

import {
  matchesMatrixIdentity,
  parseMatrixCompanyPeopleRolesReadIpc,
  parseMatrixCompanyPeopleRolesUpdateIpc,
  requireMatrixCaller
} from './ipc-policy'

export interface MatrixCompanyPeopleRolesIpcContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  enabled: boolean
  closing: boolean
  isClosing?: () => boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_domain_signed_out'
}

function isClosed(context: MatrixCompanyPeopleRolesIpcContext): boolean {
  return context.closing || context.isClosing?.() === true
}

/** Closed IPC branch for `kind: 'company-people-roles-read'`. */
export async function handleMatrixCompanyPeopleRolesRead(
  rawRequest: unknown,
  context: MatrixCompanyPeopleRolesIpcContext & {
    read(
      companyId: string,
      expectedIdentity?: MatrixIdentity
    ): Promise<MatrixCompanyPeopleRolesReadResult>
  }
): Promise<MatrixCompanyPeopleRolesReadResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { companyId: string; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyPeopleRolesReadIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.read(parsed.companyId, parsed.identity)

    if (isClosed(context) || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC branch for `kind: 'company-people-roles-update'`. */
export async function handleMatrixCompanyPeopleRolesUpdate(
  rawRequest: unknown,
  context: MatrixCompanyPeopleRolesIpcContext & {
    updateDescription(
      input: MatrixCompanyMemberDescriptionUpdateInput,
      expectedIdentity?: MatrixIdentity
    ): Promise<MatrixCompanyMemberDescriptionPatchResult>
  }
): Promise<MatrixCompanyMemberDescriptionPatchResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { input: MatrixCompanyMemberDescriptionUpdateInput; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyPeopleRolesUpdateIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.updateDescription(parsed.input, parsed.identity)

    if (isClosed(context) || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}
