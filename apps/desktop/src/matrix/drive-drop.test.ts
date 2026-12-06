import { describe, expect, it } from 'vitest'

import {
  DriveDropError,
  hasDraggedFiles,
  isEditableTarget,
  readDroppedDriveItems,
  readPastedDriveItems
} from './drive-drop'

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function fileEntry(name: string, content = name): FileSystemFileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name,
    file: (resolve: (file: File) => void) => resolve(new File([content], name))
  } as unknown as FileSystemFileEntry
}

function folderEntry(name: string, children: FileSystemEntry[], batch = 2): FileSystemDirectoryEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      let at = 0

      return {
        readEntries: (resolve: (entries: FileSystemEntry[]) => void) => {
          resolve(children.slice(at, at + batch))
          at += batch
        }
      }
    }
  } as unknown as FileSystemDirectoryEntry
}

function transfer({
  entries,
  files = [],
  types = ['Files']
}: {
  entries?: FileSystemEntry[]
  files?: File[]
  types?: string[]
}) {
  return {
    types,
    files,
    items: entries
      ? entries.map(entry => ({ kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => null }))
      : files.map(file => ({ kind: 'file', getAsFile: () => file }))
  } as unknown as DataTransfer
}

describe('drive drop', () => {
  it('counts only outside file drags', () => {
    expect(hasDraggedFiles({ types: ['Files'] })).toBe(true)
    expect(hasDraggedFiles({ types: ['text/plain', 'text/uri-list'] })).toBe(false)
    expect(hasDraggedFiles({ types: ['application/x-hermes-paths'] })).toBe(false)
    expect(hasDraggedFiles(null)).toBe(false)
  })

  it('reads dropped files and folders recursively, skipping hidden files, as plain segments', async () => {
    const read = await readDroppedDriveItems(
      transfer({
        entries: [
          fileEntry('notes.txt', 'n'),
          folderEntry('Trip', [
            fileEntry('.DS_Store'),
            fileEntry('a.jpg', 'a'),
            folderEntry('Day 1', [fileEntry('b.jpg', 'b'), fileEntry('c.jpg', 'c'), fileEntry('d.jpg', 'd')]),
            folderEntry('.git', [fileEntry('config')])
          ])
        ]
      })
    )

    expect(read.items.map(item => item.pathSegments)).toEqual([
      ['notes.txt'],
      ['Trip', 'a.jpg'],
      ['Trip', 'Day 1', 'b.jpg'],
      ['Trip', 'Day 1', 'c.jpg'],
      ['Trip', 'Day 1', 'd.jpg']
    ])
    expect(read.items.map(item => text(item.bytes))).toEqual(['n', 'a', 'b', 'c', 'd'])
    expect(read.items.every(item => item.bytes instanceof Uint8Array)).toBe(true)
    expect(read.skipped).toBe(2)
  })

  it('falls back to the plain files without webkitGetAsEntry, and NFC-normalizes names', async () => {
    const read = await readDroppedDriveItems(
      transfer({ files: [new File(['x'], 'Ảnh.png'.normalize('NFD')), new File(['y'], '.hidden')] })
    )

    expect(read.items.map(item => item.pathSegments)).toEqual([['Ảnh.png'.normalize('NFC')]])
    expect(read.skipped).toBe(1)
  })

  it('skips folders past the depth limit and refuses too many or too large before reading bytes', async () => {
    let deep: FileSystemEntry = fileEntry('deep.txt')

    for (let level = 10; level >= 1; level--) {
      deep = folderEntry(`L${level}`, [deep])
    }

    const shallow = await readDroppedDriveItems(transfer({ entries: [deep, fileEntry('top.txt')] }))
    expect(shallow.items.map(item => item.pathSegments)).toEqual([['top.txt']])
    expect(shallow.skipped).toBe(1)

    const many = Array.from({ length: 101 }, (_, index) => fileEntry(`f${index}.txt`))
    await expect(readDroppedDriveItems(transfer({ entries: [folderEntry('Many', many, 50)] }))).rejects.toEqual(
      new DriveDropError('too_many')
    )

    const huge = new File([''], 'huge.bin')
    Object.defineProperty(huge, 'size', { value: 50 * 1024 * 1024 + 1 })
    Object.defineProperty(huge, 'arrayBuffer', { value: () => Promise.reject(new Error('read')) })
    await expect(readDroppedDriveItems(transfer({ files: [huge] }))).rejects.toMatchObject({ problem: 'too_large' })
  })

  it('names a pasted screenshot by its type and keeps a copied file’s own name', async () => {
    const screenshot = new File(['png'], 'image.png', { type: 'image/png' })
    const copied = new File(['pdf'], 'Report.pdf', { type: 'application/pdf' })
    const read = await readPastedDriveItems(transfer({ files: [screenshot, copied] }), 'Pasted image')
    expect(read?.items.map(item => item.pathSegments)).toEqual([['Pasted image.png'], ['Report.pdf']])

    const jpeg = await readPastedDriveItems(
      {
        files: [] as unknown as FileList,
        items: [{ kind: 'file', getAsFile: () => new File(['j'], '', { type: 'image/jpeg' }) }]
      } as unknown as DataTransfer,
      'Ảnh đã dán'
    )

    expect(jpeg?.items.map(item => item.pathSegments)).toEqual([['Ảnh đã dán.jpg']])
  })

  it('leaves a text paste alone', async () => {
    const clipboard = { files: [], items: [{ kind: 'string', getAsFile: () => null }] } as unknown as DataTransfer
    expect(await readPastedDriveItems(clipboard, 'Pasted image')).toBeNull()
    expect(await readPastedDriveItems(null, 'Pasted image')).toBeNull()
  })

  it('treats fields as text targets', () => {
    const host = document.createElement('div')
    host.innerHTML =
      '<input id="search"><textarea id="note"></textarea><div contenteditable="true"><span id="rich"></span></div><div id="row" tabindex="0"></div>'
    document.body.append(host)

    for (const id of ['search', 'note', 'rich']) {
      expect(isEditableTarget(document.getElementById(id))).toBe(true)
    }

    expect(isEditableTarget(document.getElementById('row'))).toBe(false)
    expect(isEditableTarget(document.body)).toBe(false)
    host.remove()
  })
})
