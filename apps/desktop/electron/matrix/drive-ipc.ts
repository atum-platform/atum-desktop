import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'

import { MATRIX_DRIVE_IPC, type MatrixDriveBridge } from '../../shared/matrix-drive'

import { type MatrixDrive, parseDriveUploadItems, validDriveEntryName } from './drive'
import type { MatrixDriveImport } from './drive-import'
import { validDriveSearchQuery } from './drive-search'
import { parseDriveTaskInput } from './drive-task'

/** Main's opaque ids (folder rows, the open folder) are lowercase random UUIDs. */
const DRIVE_UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const DRIVE_ID = /^[a-f0-9-]{36}$/u
const DRIVE_ROOM_ID = /^![!-~]{1,254}$/u

const driveUuidSchema = z.string().regex(DRIVE_UUID)
const driveIdSchema = z.string().regex(DRIVE_ID)

const driveRequestSchema = z.union([
  z.strictObject({
    kind: z.literal('search'),
    requestId: driveIdSchema,
    query: z.string().refine(validDriveSearchQuery),
    scope: z.enum(['drive', 'folder'])
  }),
  z.strictObject({ kind: z.literal('cancelSearch'), requestId: driveIdSchema }),
  z.strictObject({ kind: z.literal('importPlan') }),
  z.strictObject({ kind: z.enum(['importRun', 'importCancel']), planId: driveUuidSchema }),
  z.strictObject({ kind: z.literal('taskStatus'), roomId: z.string().regex(DRIVE_ROOM_ID) }),
  z.strictObject({ kind: z.literal('sendTask'), input: z.unknown() }),
  z.strictObject({
    kind: z.literal('create'),
    entry: z.enum(['folder', 'document']),
    name: z.string().refine(validDriveEntryName)
  }),
  z.strictObject({ kind: z.literal('upload'), entry: z.enum(['files', 'folder']) }),
  z.strictObject({ kind: z.literal('uploadItems'), items: z.unknown(), openFolderId: driveUuidSchema }),
  z.strictObject({ kind: z.literal('uploadItems'), items: z.unknown(), targetFolderId: driveUuidSchema }),
  z.strictObject({ kind: z.literal('closePreview'), token: driveIdSchema }),
  z.strictObject({ kind: z.enum(['enter', 'open', 'preview']), id: driveIdSchema }),
  z.strictObject({
    kind: z.enum(['read', 'connect', 'chooseFolder', 'cancelSignIn', 'disconnect', 'back', 'reveal', 'share'])
  })
])

export function registerMatrixDriveIpc(
  ipc: Pick<IpcMain, 'handle'>,
  drive: MatrixDrive,
  requireUi: (event: IpcMainInvokeEvent) => void,
  task?: Pick<MatrixDriveBridge, 'taskStatus' | 'sendTask'>,
  importer?: Pick<MatrixDriveImport, 'importPlan' | 'importRun' | 'importCancel'>
): void {
  ipc.handle(MATRIX_DRIVE_IPC.request, async (event, value: unknown) => {
    requireUi(event)

    const parsed = driveRequestSchema.safeParse(value)

    if (!parsed.success) {
      throw new Error('matrix_drive_request_invalid')
    }

    const request = parsed.data

    switch (request.kind) {
      case 'search':
        return drive.search(request.query, request.scope, request.requestId)

      case 'cancelSearch':
        return drive.cancelSearch(request.requestId)

      case 'importPlan':
        if (!importer) {
          throw new Error('matrix_drive_request_invalid')
        }

        return importer.importPlan()

      case 'importRun':
      case 'importCancel':
        if (!importer) {
          throw new Error('matrix_drive_request_invalid')
        }

        return importer[request.kind](request.planId)

      case 'taskStatus':
        if (!task) {
          throw new Error('matrix_drive_request_invalid')
        }

        return task.taskStatus(request.roomId)

      case 'sendTask':
        if (!task) {
          throw new Error('matrix_drive_request_invalid')
        }

        return task.sendTask(parseDriveTaskInput(request.input))

      // Drive's plus menu (layout r2 §4): a folder or document by the window's word for it, or an upload the
      // person picks in main's own dialog. No path ever comes from the window.
      case 'create':
        return drive.create(request.entry, request.name)

      case 'upload':
        return drive.upload(request.entry)

      // A drop or paste: bytes named by plain segments, into the open folder or one listed folder row by
      // its opaque id. Checked whole here and again in main's Drive before anything is written.
      case 'uploadItems': {
        const items = parseDriveUploadItems(request.items)

        return drive.uploadItems(
          items,
          'openFolderId' in request ? { openFolderId: request.openFolderId } : { targetFolderId: request.targetFolderId }
        )
      }

      case 'closePreview':
        return drive.closePreview(request.token)

      case 'enter':
        return drive.enter(request.id)

      case 'open':
        return drive.open(request.id)

      case 'preview':
        return drive.preview(request.id)

      case 'read':
        return drive.read()

      case 'connect':
        // Never a mode from the window: Turn on is always the person's own `manual` connect.
        return drive.connect()

      case 'chooseFolder':
        return drive.chooseFolder()

      case 'cancelSignIn':
        return drive.cancelSignIn()

      case 'disconnect':
        // The person's Turn off Drive: it also stays off here until their own Turn on.
        return drive.turnOff()

      case 'back':
        return drive.back()

      case 'reveal':
        return drive.reveal()

      case 'share':
        return drive.share()
    }
  })
}
