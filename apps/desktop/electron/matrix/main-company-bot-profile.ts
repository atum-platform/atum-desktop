import type { MatrixIdentity } from '../../shared/matrix'
import type { MatrixCompanyAvatarPhoto } from '../../shared/matrix-company'
import type { CompanyBotPresetId } from '../../shared/matrix-company-bot-presets'
import {
  companyBotHomeserver,
  isValidCompanyBotMxcForHomeserver,
  type MatrixCompanyBotAvatarUploadResult,
  type MatrixCompanyBotHandleCheckResult,
  type MatrixCompanyBotHandleSetInput,
  type MatrixCompanyBotHandleSetResult,
  type MatrixCompanyBotProfileReadResult,
  type MatrixCompanyBotProfileUpdateInput,
  type MatrixCompanyBotProfileWriteResult
} from '../../shared/matrix-company-bot-profile'

import {
  matchesMatrixIdentity,
  parseMatrixCompanyBotAvatarFileUploadIpc,
  parseMatrixCompanyBotHandleCheckIpc,
  parseMatrixCompanyBotHandleSetIpc,
  parseMatrixCompanyBotPresetAvatarUploadIpc,
  parseMatrixCompanyBotProfileReadIpc,
  parseMatrixCompanyBotProfileUpdateIpc,
  requireMatrixCaller
} from './ipc-policy'

export interface MatrixCompanyBotProfileIpcContext {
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

function isClosed(context: MatrixCompanyBotProfileIpcContext): boolean {
  return context.closing || context.isClosing?.() === true
}

/** Closed IPC branch for `kind: 'company-bot-profile-read'`. */
export async function handleMatrixCompanyBotProfileRead(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    read(companyId: string, expectedIdentity?: MatrixIdentity): Promise<MatrixCompanyBotProfileReadResult>
  }
): Promise<MatrixCompanyBotProfileReadResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { companyId: string; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotProfileReadIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.read(parsed.companyId, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC branch for `kind: 'company-bot-profile-update'`. */
export async function handleMatrixCompanyBotProfileUpdate(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    update(
      input: MatrixCompanyBotProfileUpdateInput,
      expectedIdentity?: MatrixIdentity
    ): Promise<MatrixCompanyBotProfileWriteResult>
  }
): Promise<MatrixCompanyBotProfileWriteResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { input: MatrixCompanyBotProfileUpdateInput; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotProfileUpdateIpc(rawRequest, companyBotHomeserver(context.currentIdentity()))
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.update(parsed.input, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC branch for `kind: 'company-bot-handle-check'`. */
export async function handleMatrixCompanyBotHandleCheck(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    check(
      companyId: string,
      handle: string,
      expectedIdentity?: MatrixIdentity
    ): Promise<MatrixCompanyBotHandleCheckResult>
  }
): Promise<MatrixCompanyBotHandleCheckResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { companyId: string; handle: string; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotHandleCheckIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.check(parsed.companyId, parsed.handle, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC branch for `kind: 'company-bot-handle-set'`. */
export async function handleMatrixCompanyBotHandleSet(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    set(
      input: MatrixCompanyBotHandleSetInput,
      expectedIdentity?: MatrixIdentity
    ): Promise<MatrixCompanyBotHandleSetResult>
  }
): Promise<MatrixCompanyBotHandleSetResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { input: MatrixCompanyBotHandleSetInput; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotHandleSetIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const result = await context.set(parsed.input, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    return result
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/**
 * Closed IPC branch for `kind: 'company-bot-preset-avatar-upload'`.
 * Reads deterministic preset portrait bytes and uploads them to the workspace's Matrix
 * homeserver returning a canonical `mxc://` URI (never a `file://` or `https://` URL).
 */
export async function handleMatrixCompanyBotPresetAvatarUpload(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    readPresetPhoto(presetId: CompanyBotPresetId): MatrixCompanyAvatarPhoto
    uploadAvatar(photo: MatrixCompanyAvatarPhoto): Promise<unknown>
  }
): Promise<MatrixCompanyBotAvatarUploadResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { companyId: string; presetId: CompanyBotPresetId; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotPresetAvatarUploadIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const photo = context.readPresetPhoto(parsed.presetId)
    const uploaded = await context.uploadAvatar(photo)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    const homeserver = companyBotHomeserver(currentIdentity)

    if (!isValidCompanyBotMxcForHomeserver(uploaded, homeserver)) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', avatarMxc: uploaded }
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/**
 * Closed IPC branch for `kind: 'company-bot-avatar-file-upload'`.
 * Validates raw image bytes + MIME magic header and uploads them to the workspace's Matrix
 * homeserver returning a canonical `mxc://` URI.
 */
export async function handleMatrixCompanyBotAvatarFileUpload(
  rawRequest: unknown,
  context: MatrixCompanyBotProfileIpcContext & {
    uploadAvatar(photo: MatrixCompanyAvatarPhoto): Promise<unknown>
  }
): Promise<MatrixCompanyBotAvatarUploadResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || isClosed(context)) {
    return { outcome: 'unavailable' }
  }

  let parsed: { companyId: string; photo: MatrixCompanyAvatarPhoto; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixCompanyBotAvatarFileUploadIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { outcome: 'unauthenticated' }
  }

  try {
    const uploaded = await context.uploadAvatar(parsed.photo)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { outcome: 'unavailable' }
    }

    const homeserver = companyBotHomeserver(currentIdentity)

    if (!isValidCompanyBotMxcForHomeserver(uploaded, homeserver)) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', avatarMxc: uploaded }
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}
