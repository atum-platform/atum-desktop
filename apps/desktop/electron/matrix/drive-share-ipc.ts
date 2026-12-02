import { closeSync, existsSync, openSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import path from 'node:path'

import type { IpcMain, IpcMainInvokeEvent } from 'electron'

import {
  type DriveShareReceipt,
  isDriveShareUuid,
  MATRIX_DRIVE_SHARE_IPC,
  type MatrixDriveShareResult,
  type MatrixDriveShareView
} from '../../shared/matrix-drive-share'

import {
  matrixDriveShareFailure,
  type MatrixDriveShares,
  type MatrixDriveShareSink,
  streamMatrixDriveShare
} from './drive-share'

const ROOM = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const USER = /^@[!-9;-~]{1,255}:[!-~]{1,255}$/u

export interface MatrixDriveShareIpcPorts {
  /** `/me` advertises `Atum-Identity-Forward: 1` now; null when it is not known. */
  available(): Promise<boolean | null>
  shares(): MatrixDriveShares
  /** Main-only: a Drive row's contract item ID, resolved and rechecked at this Drive revision. */
  itemId(rowId: string, driveRevision: number): Promise<string>
  /** Main-only: the room is a two-person chat whose other member is this person. */
  directWith(roomId: string, recipientMatrixUser: string): boolean
  /** Main-only: send a plain copy of one Drive row as an ordinary file message. */
  sendCopy(rowId: string, roomId: string): Promise<string>
  contentUrl(grantId: string): URL
  downloads(): string
  openPath(file: string): Promise<string>
}

const exact = (value: Record<string, unknown>, names: string) => Object.keys(value).sort().join(',') === names

/** A free name in the folder: `name.pdf`, then `name (2).pdf`, … */
export function freeDownloadName(folder: string, name: string, exists: (file: string) => boolean = existsSync): string {
  const extension = path.extname(name)
  const stem = name.slice(0, name.length - extension.length) || name

  for (let index = 1; index < 1_000; index += 1) {
    const candidate = path.join(folder, index === 1 ? name : `${stem} (${index})${extension}`)

    if (!exists(candidate)) {
      return candidate
    }
  }

  throw new Error('matrix_drive_share_unavailable')
}

/** Stream one share to Downloads in ranges, then open it with the system's app. */
export async function saveMatrixDriveShare(
  ports: Pick<MatrixDriveShareIpcPorts, 'shares' | 'contentUrl' | 'downloads' | 'openPath'>,
  grantId: string,
  signal: AbortSignal
): Promise<MatrixDriveShareResult<{ name: string }>> {
  const shares = ports.shares()
  let partial: string | undefined
  let handle: number | undefined

  try {
    const opened = await shares.open(grantId, signal)
    // The display name already refuses separators and control characters; basename is belt and braces.
    const name = path.basename(opened.item.name)
    const target = freeDownloadName(ports.downloads(), name)
    partial = `${target}.atum-part`
    handle = openSync(partial, 'wx', 0o600)
    const fd = handle

    const sink: MatrixDriveShareSink = {
      write: async bytes => {
        let written = 0

        while (written < bytes.byteLength) {
          written += writeSync(fd, bytes, written)
        }
      }
    }

    await streamMatrixDriveShare({
      url: ports.contentUrl(grantId),
      opened,
      reopen: () => shares.open(grantId, signal),
      sink,
      signal
    })
    closeSync(fd)
    handle = undefined
    renameSync(partial, target)
    partial = undefined
    await ports.openPath(target)

    return { ok: true, value: { name } }
  } catch (error) {
    return { ok: false, failure: matrixDriveShareFailure(error) }
  } finally {
    if (handle !== undefined) {
      closeSync(handle)
    }

    if (partial) {
      try {
        unlinkSync(partial)
      } catch {
        // Already gone.
      }
    }
  }
}

export function registerMatrixDriveShareIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  allowed: (event: IpcMainInvokeEvent) => boolean,
  ports: MatrixDriveShareIpcPorts
): void {
  ipcMain.handle(MATRIX_DRIVE_SHARE_IPC, async (event, value: unknown) => {
    if (!allowed(event) || !value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('matrix_drive_share_invalid')
    }

    const request = value as Record<string, unknown>

    if (request.kind === 'available' && exact(request, 'kind')) {
      return ports.available()
    }

    // Everything else exists only while the platform advertises the capability.
    if ((await ports.available()) !== true) {
      throw new Error('matrix_drive_share_unavailable')
    }

    const signal = AbortSignal.timeout(10 * 60_000)

    if (request.kind === 'share' && exact(request, 'driveRevision,kind,recipientMatrixUser,roomId,rowId')) {
      const { rowId, driveRevision, roomId, recipientMatrixUser } = request

      if (typeof rowId !== 'string' || !isDriveShareUuid(rowId) || !Number.isSafeInteger(driveRevision) ||
          typeof roomId !== 'string' || !ROOM.test(roomId) ||
          typeof recipientMatrixUser !== 'string' || !USER.test(recipientMatrixUser)) {
        throw new Error('matrix_drive_share_invalid')
      }

      if (!ports.directWith(roomId, recipientMatrixUser)) {
        return { ok: false, failure: 'not_direct' } satisfies MatrixDriveShareResult<never>
      }

      let itemId: string

      try {
        itemId = await ports.itemId(rowId, driveRevision as number)
      } catch {
        return { ok: false, failure: 'item_unavailable' } satisfies MatrixDriveShareResult<never>
      }

      return ports.shares().share({ roomId, recipientMatrixUser, itemId }, signal)
    }

    if (request.kind === 'sendCopy' && exact(request, 'kind,roomId,rowId')) {
      if (typeof request.rowId !== 'string' || !isDriveShareUuid(request.rowId) ||
          typeof request.roomId !== 'string' || !ROOM.test(request.roomId)) {
        throw new Error('matrix_drive_share_invalid')
      }

      try {
        return { ok: true, value: { eventId: await ports.sendCopy(request.rowId, request.roomId) } }
      } catch {
        return { ok: false, failure: 'unavailable' } satisfies MatrixDriveShareResult<never>
      }
    }

    if (request.kind === 'sharedByMe' && exact(request, 'kind')) {
      return ports.shares().sharedByMe(signal) satisfies Promise<MatrixDriveShareResult<DriveShareReceipt[]>>
    }

    if (!['receipt', 'open', 'revoke'].includes(String(request.kind)) || !exact(request, 'grantId,kind') ||
        !isDriveShareUuid(request.grantId)) {
      throw new Error('matrix_drive_share_invalid')
    }

    const grantId = request.grantId as string

    if (request.kind === 'receipt') {
      return ports.shares().receipt(grantId, signal) satisfies Promise<MatrixDriveShareView>
    }

    return request.kind === 'open'
      ? saveMatrixDriveShare(ports, grantId, signal)
      : ports.shares().revoke(grantId, signal)
  })
}
