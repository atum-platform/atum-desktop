import { z } from 'zod'

import type {
  MatrixBackgroundSweepSaveResult,
  MatrixBackgroundSweepSetting,
  MatrixBackgroundSweepSettingWrite
} from '../../shared/background-sweep'
import { MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE } from '../../shared/background-sweep'
import { strictWireObject } from '../../shared/strict-wire-object'

import { fetchDomainJson, type FetchDomainJsonResult } from './domain-http'

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u
const RESPONSE_BYTES = 8 * 1024
const CALL_TIMEOUT_MS = 15_000

const BackgroundSweepSettingSchema = strictWireObject({
  profile: z.literal(MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE),
  assistantId: z.string().regex(UUID),
  enabled: z.boolean(),
  revision: z.int().min(1),
  activeForOwner: z.boolean()
})

const BackgroundSweepWriteSchema = strictWireObject({
  profile: z.literal(MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE),
  requestId: z.string().regex(UUID),
  expectedRevision: z.int().min(1),
  enabled: z.boolean()
})

/** A setting snapshot from the frozen 0.7.47 contract, or null. */
export function parseMatrixBackgroundSweepSetting(value: unknown): MatrixBackgroundSweepSetting | null {
  const parsed = BackgroundSweepSettingSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function validMatrixBackgroundSweepWrite(value: unknown): value is MatrixBackgroundSweepSettingWrite {
  return BackgroundSweepWriteSchema.safeParse(value).success
}

async function request(
  resource: string,
  accessToken: string,
  assistantId: string,
  signal: AbortSignal,
  write?: MatrixBackgroundSweepSettingWrite
): Promise<MatrixBackgroundSweepSetting | MatrixBackgroundSweepSaveResult> {
  if (!UUID.test(assistantId) || (write !== undefined && !validMatrixBackgroundSweepWrite(write))) {
    throw new Error('matrix_background_sweep_invalid')
  }

  const bounded = AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)])
  let result: FetchDomainJsonResult

  try {
    result = await fetchDomainJson({
      url: `${resource}/agents/${encodeURIComponent(assistantId)}/background-sweep`,
      method: write ? 'POST' : 'GET',
      token: accessToken,
      ...(write ? { body: write } : {}),
      cache: 'no-store',
      credentials: 'omit',
      signal: bounded,
      maxBytes: RESPONSE_BYTES,
      readStatuses: 'any',
      swallowJsonError: true
    })
  } catch {
    signal.throwIfAborted()
    throw new Error('matrix_background_sweep_unavailable')
  }

  signal.throwIfAborted()

  if (result.status === 401 || result.status === 403) {
    throw new Error('matrix_background_sweep_denied')
  }

  if (!result.okJson) {
    throw new Error('matrix_background_sweep_unavailable')
  }

  const { status, value } = result

  if (status === 200) {
    const setting = parseMatrixBackgroundSweepSetting(value)

    if (!setting || setting.assistantId !== assistantId) {
      throw new Error('matrix_background_sweep_invalid')
    }

    return write ? { status: 'saved', setting } : setting
  }

  if (write && status === 409 && value && typeof value === 'object' && !Array.isArray(value)) {
    const current =
      parseMatrixBackgroundSweepSetting(value) ??
      parseMatrixBackgroundSweepSetting((value as { current?: unknown }).current)

    if (current?.assistantId === assistantId) {
      return { status: 'conflict', setting: current }
    }
  }

  throw new Error('matrix_background_sweep_unavailable')
}

export function readMatrixBackgroundSweepSetting(
  resource: string,
  accessToken: string,
  assistantId: string,
  signal: AbortSignal
): Promise<MatrixBackgroundSweepSetting> {
  return request(resource, accessToken, assistantId, signal) as Promise<MatrixBackgroundSweepSetting>
}

export function writeMatrixBackgroundSweepSetting(
  resource: string,
  accessToken: string,
  assistantId: string,
  write: MatrixBackgroundSweepSettingWrite,
  signal: AbortSignal
): Promise<MatrixBackgroundSweepSaveResult> {
  return request(resource, accessToken, assistantId, signal, write) as Promise<MatrixBackgroundSweepSaveResult>
}
