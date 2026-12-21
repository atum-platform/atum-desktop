/**
 * Trusted Electron IPC registration for native macOS Apple PIM (`atum.apple-mac/1`).
 * Exposes the 4 IPC methods consumed by Slice 2B Settings UI:
 *   - `appleMacStatus`
 *   - `appleMacSetSourceEnabled`
 *   - `appleMacRequestPermission`
 *   - `appleMacOpenSettings`
 */
import type { IpcMain, IpcMainInvokeEvent } from 'electron'

import {
  APPLE_MAC_SETTINGS_URLS,
  type AppleMacOpenSettingsResult,
  type AppleMacPermissionRequestResult,
  type AppleMacSource,
  type AppleMacStatusSnapshot,
  isAppleMacSource,
  MATRIX_APPLE_MAC_IPC
} from '../../../../shared/matrix-apple-mac'

import { isAllowlistedSettingsUrl } from './contract'

export interface MatrixAppleMacIpcDeps {
  readonly assertTrusted: (event: IpcMainInvokeEvent) => void
  readonly status: () => Promise<AppleMacStatusSnapshot>
  readonly setSourceEnabled: (
    source: AppleMacSource,
    enabled: boolean,
    options?: { readonly requestPermission?: boolean }
  ) => Promise<AppleMacStatusSnapshot>
  readonly requestPermission: (source: AppleMacSource) => Promise<AppleMacPermissionRequestResult>
  readonly openExternal: (url: string) => Promise<void>
}

export function registerMatrixAppleMacIpc(
  ipc: Pick<IpcMain, 'handle'>,
  deps: MatrixAppleMacIpcDeps
): void {
  ipc.handle(MATRIX_APPLE_MAC_IPC.status, async event => {
    deps.assertTrusted(event)

    return deps.status()
  })

  ipc.handle(
    MATRIX_APPLE_MAC_IPC.setSourceEnabled,
    async (event, source: unknown, enabled: unknown, options?: unknown) => {
      deps.assertTrusted(event)

      if (!isAppleMacSource(source) || typeof enabled !== 'boolean') {
        throw new Error('matrix_apple_mac_invalid_request')
      }

      let requestPermission = false

      if (options !== undefined) {
        if (!options || typeof options !== 'object' || Array.isArray(options)) {
          throw new Error('matrix_apple_mac_invalid_request')
        }

        const keys = Object.keys(options)

        if (keys.some(k => k !== 'requestPermission')) {
          throw new Error('matrix_apple_mac_invalid_request')
        }

        const flag = (options as { requestPermission?: unknown }).requestPermission

        if (flag !== undefined && typeof flag !== 'boolean') {
          throw new Error('matrix_apple_mac_invalid_request')
        }

        requestPermission = flag === true
      }

      return deps.setSourceEnabled(source, enabled, { requestPermission })
    }
  )

  ipc.handle(MATRIX_APPLE_MAC_IPC.requestPermission, async (event, source: unknown) => {
    deps.assertTrusted(event)

    if (!isAppleMacSource(source)) {
      throw new Error('matrix_apple_mac_invalid_request')
    }

    return deps.requestPermission(source)
  })

  ipc.handle(MATRIX_APPLE_MAC_IPC.openSettings, async (event, source: unknown): Promise<AppleMacOpenSettingsResult> => {
    deps.assertTrusted(event)

    if (!isAppleMacSource(source)) {
      throw new Error('matrix_apple_mac_invalid_request')
    }

    const url = APPLE_MAC_SETTINGS_URLS[source]

    if (!isAllowlistedSettingsUrl(source, url)) {
      throw new Error('matrix_apple_mac_settings_url_forbidden')
    }

    await deps.openExternal(url)

    return { opened: true, url }
  })
}
