import type { IpcMainInvokeEvent } from 'electron'
import { expect, it, vi } from 'vitest'

import { MATRIX_DRIVE_IPC } from '../../shared/matrix-drive'

import type { MatrixDrive } from './drive'
import { registerMatrixDriveIpc } from './drive-ipc'

it('search accepts names and closed scopes only, and cancellation is UI-bound', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
  const ipc = { handle: vi.fn((_channel, callback) => (handler = callback)) }
  const drive = { search: vi.fn(), cancelSearch: vi.fn() }
  const requireUi = vi.fn()
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, requireUi)
  const event = {} as IpcMainInvokeEvent
  const requestId = '00000000-0000-4000-8000-11e594f48195'
  const request = { kind: 'search', query: 'report', scope: 'drive', requestId }
  await handler(event, request)
  await handler(event, { kind: 'cancelSearch', requestId })
  expect(drive.search).toHaveBeenCalledExactlyOnceWith('report', 'drive', requestId)
  expect(drive.cancelSearch).toHaveBeenCalledExactlyOnceWith(requestId)

  for (const invalid of [
    { ...request, root: '../outside' }, { ...request, scope: '../outside' }, { ...request, query: '../outside' },
    { ...request, path: '/outside' }, { ...request, requestId: '../outside' },
    { ...request, query: 'a'.repeat(257) }, { kind: 'cancelSearch', requestId, all: true }
  ]) {await expect(handler(event, invalid)).rejects.toThrow('invalid')}

  requireUi.mockImplementation(() => { throw new Error('caller denied') })
  await expect(handler(event, request)).rejects.toThrow('caller denied')
  await expect(handler(event, { kind: 'cancelSearch', requestId })).rejects.toThrow('caller denied')
  expect(drive.search).toHaveBeenCalledOnce()
})

it('import chooses only through main and accepts only a cached opaque intent id', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>

  const ipc = {
    handle: vi.fn((_channel, callback) => {
      handler = callback
    })
  }

  const requireUi = vi.fn()

  const importer = {
    importPlan: vi.fn(async () => ({ state: 'cancelled' as const })),
    importRun: vi.fn(async () => ({ state: 'completed' as const, added: 1 })),
    importCancel: vi.fn(async () => ({ state: 'cancelled' as const, added: 0 }))
  }

  registerMatrixDriveIpc(ipc, {} as MatrixDrive, requireUi, undefined, importer)
  const event = {} as IpcMainInvokeEvent
  const planId = '00000000-0000-4000-8000-11e594f48195'
  await handler(event, { kind: 'importPlan' })
  await handler(event, { kind: 'importRun', planId })
  await handler(event, { kind: 'importCancel', planId })
  expect(importer.importPlan).toHaveBeenCalledExactlyOnceWith()
  expect(importer.importRun).toHaveBeenCalledExactlyOnceWith(planId)
  expect(importer.importCancel).toHaveBeenCalledExactlyOnceWith(planId)

  for (const invalid of [
    { kind: 'importPlan', paths: ['/synthetic/private'] },
    { kind: 'importRun', planId, destination: '/synthetic/private' },
    { kind: 'importRun', planId: '../other' },
    { kind: 'importCancel', planId, mode: 'force' },
    { kind: 'importRun' }
  ]) {
    await expect(handler(event, invalid)).rejects.toThrow('matrix_drive_request_invalid')
  }

  requireUi.mockImplementation(() => {
    throw new Error('caller denied')
  })
  await expect(handler(event, { kind: 'importRun', planId })).rejects.toThrow('caller denied')
  expect(importer.importRun).toHaveBeenCalledOnce()
})

it('admits only the UI and opaque typed task intent at the actual Drive IPC handler', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>

  const ipc = {
    handle: vi.fn((channel, callback) => {
      expect(channel).toBe(MATRIX_DRIVE_IPC.request)
      handler = callback
    })
  }

  const requireUi = vi.fn()

  const task = {
    taskStatus: vi.fn(async () => ({ state: 'ready' as const })),
    sendTask: vi.fn(async () => ({ state: 'sent' as const, eventId: '$ack' }))
  }

  registerMatrixDriveIpc(ipc, {} as MatrixDrive, requireUi, task)
  const event = {} as IpcMainInvokeEvent
  await handler(event, { kind: 'taskStatus', roomId: '!private:test' })
  expect(task.taskStatus).toHaveBeenCalledWith('!private:test')

  const input = {
    roomId: '!private:test',
    body: 'Read this',
    revision: 1,
    selections: [{ id: '00000000-0000-4000-8000-11e594f48195', mode: 'read' }]
  }

  await handler(event, { kind: 'sendTask', input })
  expect(task.sendTask).toHaveBeenCalledExactlyOnceWith(input)

  for (const value of [
    { kind: 'sendTask', input, token: 'forged' },
    { kind: 'taskStatus', roomId: '!private:test', endpoint: 'https://elsewhere.test' },
    { kind: 'sendTask', input: { ...input, selections: [{ ...input.selections[0], resource: {} }] } }
  ]) {
    await expect(handler(event, value)).rejects.toThrow('invalid')
  }

  requireUi.mockImplementation(() => {
    throw new Error('caller denied')
  })
  await expect(handler(event, { kind: 'sendTask', input })).rejects.toThrow('caller denied')
  expect(task.sendTask).toHaveBeenCalledTimes(1)
})

it('admits preview leases only by opaque row and lease ids', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
  const ipc = { handle: vi.fn((_channel, callback) => (handler = callback)) }
  const drive = { preview: vi.fn(() => ({ token: 'lease', kind: 'unsupported' })), closePreview: vi.fn() }
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, vi.fn())
  const event = {} as IpcMainInvokeEvent
  const id = '00000000-0000-4000-8000-11e594f48195'
  const token = '00000000-0000-4000-8000-e79acd97ac88'

  await handler(event, { kind: 'preview', id })
  await handler(event, { kind: 'closePreview', token })
  expect(drive.preview).toHaveBeenCalledWith(id)
  expect(drive.closePreview).toHaveBeenCalledWith(token)

  for (const invalid of [
    { kind: 'preview', id: '/home/example/plan.pdf' },
    { kind: 'preview', id, path: '/home/example/plan.pdf' },
    { kind: 'closePreview', token: '/home/example/plan.pdf' }
  ]) {
    await expect(handler(event, invalid)).rejects.toThrow('matrix_drive_request_invalid')
  }
})

it('admits Choose another folder and Cancel as bare requests from the UI only, never with a path, URL or mode', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>

  const ipc = {
    handle: vi.fn((_channel, callback) => {
      handler = callback
    })
  }

  const view = { state: 'disconnected', revision: 1, rows: [], canGoBack: false, truncated: false }

  const drive = {
    connect: vi.fn(async () => view),
    chooseFolder: vi.fn(async () => view),
    cancelSignIn: vi.fn(async () => view),
    turnOff: vi.fn(async () => view),
    disconnect: vi.fn(async () => view)
  }

  const requireUi = vi.fn()
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, requireUi)
  const event = {} as IpcMainInvokeEvent

  await handler(event, { kind: 'chooseFolder' })
  await handler(event, { kind: 'cancelSignIn' })
  await handler(event, { kind: 'connect' })
  await handler(event, { kind: 'disconnect' })
  expect(drive.chooseFolder).toHaveBeenCalledExactlyOnceWith()
  expect(drive.cancelSignIn).toHaveBeenCalledExactlyOnceWith()
  // Turn on takes no mode from the window: it is always the person's own connect.
  expect(drive.connect).toHaveBeenCalledExactlyOnceWith()
  // Turn off from the window is the person's own: Drive stays off here (a sign-out's disconnect
  // is main's alone).
  expect(drive.turnOff).toHaveBeenCalledExactlyOnceWith()
  expect(drive.disconnect).not.toHaveBeenCalled()

  for (const value of [
    { kind: 'chooseFolder', id: '/home/example/Documents' },
    { kind: 'chooseFolder', root: '/home/example/Documents' },
    { kind: 'cancelSignIn', id: '00000000-0000-4000-8000-11e594f48195' },
    { kind: 'connect', mode: 'automatic' },
    { kind: 'choose' }
  ]) {
    await expect(handler(event, value)).rejects.toThrow('invalid')
  }

  // A browser sign-in is never reachable from the window: Drive is automatic, with the app's
  // credential, and the legacy Open again request is refused rather than opening a page.
  await expect(handler(event, { kind: 'reopenSignIn' })).rejects.toThrow('matrix_drive_request_invalid')
  expect(drive.chooseFolder).toHaveBeenCalledOnce()
  expect(drive.cancelSignIn).toHaveBeenCalledOnce()
  expect(drive.connect).toHaveBeenCalledOnce()

  requireUi.mockImplementation(() => {
    throw new Error('caller denied')
  })

  for (const kind of ['chooseFolder', 'cancelSignIn']) {
    await expect(handler(event, { kind })).rejects.toThrow('caller denied')
  }

  expect(drive.chooseFolder).toHaveBeenCalledOnce()
  expect(drive.cancelSignIn).toHaveBeenCalledOnce()
})

it('plus menu: a folder or document takes one plain name, and an upload never takes a path from the window', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
  const ipc = { handle: vi.fn((_channel, callback) => (handler = callback)) }
  const drive = { create: vi.fn(), upload: vi.fn() }
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, vi.fn())
  const event = {} as IpcMainInvokeEvent

  await handler(event, { kind: 'create', entry: 'folder', name: 'untitled folder' })
  await handler(event, { kind: 'create', entry: 'document', name: 'Tài liệu mới' })
  await handler(event, { kind: 'upload', entry: 'files' })
  expect(drive.create.mock.calls).toEqual([['folder', 'untitled folder'], ['document', 'Tài liệu mới']])
  expect(drive.upload).toHaveBeenCalledExactlyOnceWith('files')

  for (const invalid of [
    { kind: 'create', entry: 'folder', name: '../outside' }, { kind: 'create', entry: 'folder', name: 'a/b' },
    { kind: 'create', entry: 'folder', name: '.hidden' }, { kind: 'create', entry: 'folder', name: 'a\u0000b' },
    { kind: 'create', entry: 'folder', name: 'x'.repeat(81) }, { kind: 'create', entry: 'script', name: 'x' },
    { kind: 'create', entry: 'folder', name: 'x', path: '/tmp' }, { kind: 'upload', entry: 'files', paths: ['/etc/passwd'] },
    { kind: 'upload', entry: 'disk' }
  ]) {await expect(handler(event, invalid)).rejects.toThrow('invalid')}

  expect(drive.create).toHaveBeenCalledTimes(2)
  expect(drive.upload).toHaveBeenCalledOnce()
})

it('folder panel Share: no path or id from the window; main resolves the open folder itself', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
  const ipc = { handle: vi.fn((_channel, callback) => (handler = callback)) }
  const drive = { share: vi.fn() }
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, vi.fn())
  const event = {} as IpcMainInvokeEvent

  await handler(event, { kind: 'share' })
  expect(drive.share).toHaveBeenCalledExactlyOnceWith()

  for (const invalid of [{ kind: 'share', path: '/etc' }, { kind: 'share', id: 'opaque-folder' }]) {
    await expect(handler(event, invalid)).rejects.toThrow('invalid')
  }

  expect(drive.share).toHaveBeenCalledOnce()
})

it('drop and paste: only plain name segments and bytes, bounded, into the open folder or one opaque folder id', async () => {
  let handler!: (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
  const ipc = { handle: vi.fn((_channel, callback) => (handler = callback)) }
  const drive = { uploadItems: vi.fn() }
  const requireUi = vi.fn()
  registerMatrixDriveIpc(ipc, drive as unknown as MatrixDrive, requireUi)
  const event = {} as IpcMainInvokeEvent
  const targetFolderId = '00000000-0000-4000-8000-11e594f48195'
  const openFolderId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'
  const bytes = new Uint8Array([1, 2, 3])
  const file = { pathSegments: ['Pasted image.png'], bytes }
  const nested = { pathSegments: ['Trip', 'Day 1', 'Ảnh.jpg'], bytes }

  await handler(event, { kind: 'uploadItems', items: [file, nested], openFolderId })
  await handler(event, { kind: 'uploadItems', items: [file], targetFolderId })
  // Main's own Buffer is a Uint8Array too.
  await handler(event, { kind: 'uploadItems', items: [{ pathSegments: ['a.txt'], bytes: Buffer.from('a') }], openFolderId })
  expect(drive.uploadItems.mock.calls).toEqual([
    [[file, nested], { openFolderId }],
    [[file], { targetFolderId }],
    [[{ pathSegments: ['a.txt'], bytes: Buffer.from('a') }], { openFolderId }]
  ])

  const item = (pathSegments: unknown, value: unknown = bytes) => ({ kind: 'uploadItems', items: [{ pathSegments, bytes: value }], openFolderId })
  // Holes in a sparse array are refused, never skipped by an iterator.
  const sparseItems: unknown[] = new Array(3)
  sparseItems[0] = file
  sparseItems[2] = nested
  const sparseSegments: unknown[] = new Array(3)
  sparseSegments[0] = 'Trip'
  sparseSegments[2] = 'a.jpg'

  for (const invalid of [
    item(['..']), item(['.']), item(['Trip', '..', 'x']), item(['.ssh', 'id']), item(['.DS_Store']),
    item(['a/b']), item(['a\\b']), item(['a:b']), item(['a\u0000b']), item(['a\u0007b']), item(['a\u007fb']),
    item(['']), item([]), item(' padded'), item([' padded']), item(['x'.repeat(201)]), item(['é.txt']),
    item(['/etc/passwd']), item(['ok.txt'], 'not bytes'), item(['ok.txt'], [1, 2]), item(['ok.txt'], new ArrayBuffer(3)),
    item(Array.from({ length: 11 }, (_, index) => `d${index}`)),
    { kind: 'uploadItems', items: [{ pathSegments: ['R', 'x'], bytes }, { pathSegments: ['R', 'x', 'y'], bytes }], openFolderId },
    { kind: 'uploadItems', items: [], openFolderId }, { kind: 'uploadItems', items: 'x', openFolderId }, { kind: 'uploadItems', openFolderId },
    { kind: 'uploadItems', items: [{ ...file, path: '/etc/passwd' }], openFolderId },
    { kind: 'uploadItems', items: [file], openFolderId, path: '/tmp' },
    { kind: 'uploadItems', items: sparseItems, openFolderId },
    { kind: 'uploadItems', items: new Array(2), openFolderId },
    item(sparseSegments),
    item(new Array(1)),
    // A destination is always named: the open folder the window saw, or one folder row; never both.
    { kind: 'uploadItems', items: [file] },
    { kind: 'uploadItems', items: [file], openFolderId, targetFolderId },
    { kind: 'uploadItems', items: [file], targetFolderId: '../outside' },
    { kind: 'uploadItems', items: [file], targetFolderId: '/synthetic/Desktop' },
    { kind: 'uploadItems', items: [file], targetFolderId: 7 },
    { kind: 'uploadItems', items: [file], openFolderId: 7 },
    // Strict UUIDs: 36 characters of hex and dashes in the wrong shape, or in capitals, are not ids.
    { kind: 'uploadItems', items: [file], targetFolderId: '------------------------------------' },
    { kind: 'uploadItems', items: [file], targetFolderId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    { kind: 'uploadItems', items: [file], targetFolderId: '0000000000000-4000-8000-11e594f48195' },
    { kind: 'uploadItems', items: [file], targetFolderId: targetFolderId.toUpperCase() },
    { kind: 'uploadItems', items: [file], openFolderId: openFolderId.replace(/-/gu, 'a') }
  ]) {
    await expect(handler(event, invalid)).rejects.toThrow('matrix_drive_request_invalid')
  }

  const big = new Uint8Array(50 * 1024 * 1024 + 1)
  const half = new Uint8Array(40 * 1024 * 1024)

  for (const tooMuch of [
    { kind: 'uploadItems', items: Array.from({ length: 101 }, (_, index) => ({ pathSegments: [`f${index}.txt`], bytes })), openFolderId },
    { kind: 'uploadItems', items: [{ pathSegments: ['big.bin'], bytes: big }], openFolderId },
    { kind: 'uploadItems', items: [1, 2, 3].map(index => ({ pathSegments: [`h${index}.bin`], bytes: half })), openFolderId }
  ]) {
    await expect(handler(event, tooMuch)).rejects.toThrow('matrix_drive_upload_too_large')
  }

  expect(drive.uploadItems).toHaveBeenCalledTimes(3)

  requireUi.mockImplementation(() => {
    throw new Error('caller denied')
  })
  await expect(handler(event, { kind: 'uploadItems', items: [file], openFolderId })).rejects.toThrow('caller denied')
  expect(drive.uploadItems).toHaveBeenCalledTimes(3)
})
