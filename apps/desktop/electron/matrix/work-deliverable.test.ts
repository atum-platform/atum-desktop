import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { afterEach, expect, it, vi } from 'vitest'

import { workSessionPaths } from '../work/session/paths'

import type { NativeWorkDriveTarget } from './drive-import-native'
import { parseWorkDeliverableResult, type WorkDeliverableResult, WorkDeliverables } from './work-deliverable'
import { WorkDeliverableHost } from './work-deliverable-host'

const python = process.env.WORK_DOCX_PYTHON ?? 'python3'
const native = it.skipIf(!['darwin', 'linux'].includes(process.platform))
const result: WorkDeliverableResult = { path: 'Memo.docx', format: 'docx', preview: null }
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {rmSync(root, { recursive: true, force: true })}
})

function setup(prepare = true) {
  const home = mkdtempSync(path.join(realpathSync(tmpdir()), 'work-deliverable-'))
  roots.push(home)
  const root = path.join(home, 'Drive')
  const output = path.join(home, 'output')
  const folder = path.join(root, 'Agents', 'Research', 'deliverables')
  const source = path.join(output, result.path)
  mkdirSync(folder, { recursive: true })
  mkdirSync(output)

  if (prepare) {
    execFileSync(python, ['-I', '-B', '-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as file:
    file.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    file.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    file.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>')
`, source])
  }

  const { dev, ino } = lstatSync(root)

  const target = vi.fn<() => NativeWorkDriveTarget | undefined>(() => ({
    root, dev, ino, ownerKey: 'owner:1', bindingKey: 'owner-drive'
  }))

  const remaining = vi.fn<() => number | undefined>()

  const manifestFor = vi.fn(async (paths: readonly string[]) => ({
    root,
    files: new Map(paths.map(relative => [relative, {
      etag: '"v1"',
      size: lstatSync(path.join(root, relative)).size,
      resource: { storage: 'storage', space: 'personal', opaque: 'resource' }
    }]))
  }))

  const workspace = vi.fn(async () => '/Agents/Research')
  const open = vi.fn(async () => {})
  const receiver = () => new WorkDeliverables(home, python, { workspace, target, remaining, manifestFor, open })
  const pin = async () => (await receiver().pin(randomUUID(), 'research-agent', output))!

  return { home, root, output, folder, source, target, remaining, manifestFor, workspace, open, receiver, pin }
}

native('places only under the enrolled assistant folder and uses a sibling on collision', async () => {
  const s = setup()
  writeFileSync(path.join(s.folder, 'Memo.docx'), 'original')
  const scope = await s.pin()
  expect(s.workspace).toHaveBeenCalledWith('research-agent')
  const receiver = s.receiver()

  expect(await receiver.receive(scope, result)).toEqual({ state: 'saved', name: 'Memo (2).docx', artifactId: scope.artifactId })
  expect(readFileSync(path.join(s.folder, 'Memo.docx'), 'utf8')).toBe('original')
  expect(readFileSync(path.join(s.folder, 'Memo (2).docx'))).toEqual(readFileSync(s.source))
  await receiver.open(scope, result)
  expect(s.open).toHaveBeenCalledWith('Agents/Research/deliverables/Memo (2).docx', expect.objectContaining({ ino: expect.any(Number) }))
})

native('refuses output symlinks and replaced assistant directories', async () => {
  const s = setup()
  const scope = await s.pin()
  const outside = path.join(s.home, 'outside.docx')
  renameSync(s.source, outside)
  symlinkSync(outside, s.source)
  expect((await s.receiver().receive(scope, result)).state).toBe('invalid')
  expect(readdirSync(s.folder)).toEqual([])

  const moved = s.folder + '-moved'
  renameSync(s.folder, moved)
  symlinkSync(moved, s.folder)
  expect((await s.receiver().receive(scope, result)).state).toBe('invalid')
  expect(readdirSync(moved)).toEqual([])
})

native('rejects a folder symlink at admission and a replacement during the native handoff', async () => {
  const s = setup()
  const scope = await s.pin()
  const moved = s.folder + '-moved'
  s.target.mockImplementationOnce(() => scope.target).mockImplementationOnce(() => {
    renameSync(s.folder, moved)
    mkdirSync(s.folder)

    return scope.target
  })
  expect((await s.receiver().receive(scope, result)).state).toBe('changed')
  expect(readdirSync(moved)).toEqual([])
  expect(readdirSync(s.folder)).toEqual([])

  renameSync(s.folder, s.folder + '-replacement')
  symlinkSync(moved, s.folder)
  await expect(s.pin()).rejects.toThrow('work_deliverable_directory_invalid')
})

native('refuses a different Drive owner generation or root identity', async () => {
  const s = setup()
  const scope = await s.pin()
  s.target.mockReturnValueOnce({ ...scope.target, ownerKey: 'owner:2' })
  expect((await s.receiver().receive(scope, result)).state).toBe('changed')

  const moved = s.root + '-moved'
  s.target.mockImplementationOnce(() => scope.target).mockImplementationOnce(() => {
    renameSync(s.root, moved)
    mkdirSync(s.folder, { recursive: true })

    return scope.target
  })
  expect((await s.receiver().receive(scope, result)).state).toBe('changed')
  expect(readdirSync(s.folder)).toEqual([])
  expect(readdirSync(path.join(moved, 'Agents/Research/deliverables'))).toEqual([])
})

native('keeps the prepared copy on quota refusal and reconciles a committed rename across receivers', async () => {
  const s = setup()
  const scope = await s.pin()
  s.remaining.mockReturnValueOnce(0)
  expect((await s.receiver().receive(scope, result)).state).toBe('no_room')
  expect(readdirSync(s.folder)).toEqual([])
  rmSync(s.source)

  s.manifestFor.mockResolvedValueOnce({ root: s.root, files: new Map() })
  expect((await s.receiver().receive(scope, result)).state).toBe('syncing')
  const restored = { ...scope, mainInstance: randomUUID() }
  s.target.mockReturnValue({ ...scope.target, ownerKey: 'owner:0' })
  expect((await s.receiver().receive(restored, result)).state).toBe('saved')
  expect(readdirSync(s.folder)).toEqual(['Memo.docx'])
  s.target.mockReturnValueOnce({ ...scope.target, ownerKey: 'different:0', bindingKey: 'other-drive' })
  expect((await s.receiver().status(restored, result)).state).toBe('changed')
  writeFileSync(path.join(s.folder, 'Memo.docx'), 'edited')
  expect((await s.receiver().receive(restored, result)).state).toBe('changed')
  expect(readdirSync(s.folder)).toEqual(['Memo.docx'])
})

native('cannot start a new placement from an earlier process without a durable intent', async () => {
  const s = setup()
  const scope = await s.pin()

  expect((await s.receiver().receive({ ...scope, mainInstance: randomUUID() }, result)).state).toBe('retry')
  expect(readdirSync(s.folder)).toEqual([])
})

native('rejects malformed output, traversal and a stopped placement', async () => {
  const s = setup()
  const scope = await s.pin()
  expect((await s.receiver().receive(scope, { ...result, path: '../Memo.docx' })).state).toBe('invalid')
  expect((await s.receiver().receive(scope, result, AbortSignal.abort())).state).toBe('cancelled')
  writeFileSync(s.source, 'not a Word archive')
  expect((await s.receiver().receive(scope, result)).state).toBe('invalid')
  expect(readdirSync(s.folder)).toEqual([])
})

function settlementFixture() {
  const s = setup()
  const owner = { key: 'owner', root: path.join(s.home, 'work-account') }
  const scratch = path.join(workSessionPaths(owner).home, 'scratch', 'weekly-memo')
  const id = { threadId: 'thread-1', runId: 'run-1', artifactId: randomUUID() }
  const outputRoot = path.join(scratch, `.work-output-${id.artifactId}`)
  mkdirSync(scratch, { recursive: true })
  mkdirSync(outputRoot, { mode: 0o700 })
  const contents = readFileSync(s.source)
  writeFileSync(path.join(outputRoot, result.path), contents)
  const pin = { ...id, type: 'work-deliverable-pin', outputRoot }
  const settle = { ...id, type: 'work-deliverable-settled', result }
  const agents = vi.fn(async () => ['research-agent'])
  const host = () => new WorkDeliverableHost(s.receiver(), agents)
  const signal = new AbortController().signal

  return { ...s, owner, contents, id, pin, settle, agents, host, signal }
}

native('places an authenticated Work settlement, acknowledges sync and replays without an extra file', async () => {
  const s = settlementFixture()
  const first = s.host()
  const send = (message: unknown) => first.message(s.owner, message, () => true, s.signal)
  const { artifactId } = s.id

  expect(await first.status(s.owner, s.id)).toBeNull()
  expect(await send(s.pin)).toEqual({ type: 'work-deliverable-pinned', artifactId, accepted: true })
  expect(s.workspace).toHaveBeenCalledExactlyOnceWith('research-agent')

  s.manifestFor.mockResolvedValueOnce({ root: s.root, files: new Map() })
  expect(await send(s.settle)).toEqual({
    type: 'work-deliverable-ack', artifactId, status: { state: 'syncing', artifactId, name: 'Memo.docx' }
  })
  expect(readFileSync(path.join(s.folder, 'Memo.docx'))).toEqual(s.contents)
  s.manifestFor.mockResolvedValueOnce({ root: s.root, files: new Map() })
  expect(await first.open(s.owner, s.id, () => true)).toBe(false)
  expect(s.open).not.toHaveBeenCalled()

  const restarted = s.host()
  const saved = { state: 'saved', artifactId, name: 'Memo.docx' }
  expect(await restarted.status(s.owner, s.id)).toEqual(saved)
  expect(await restarted.open(s.owner, s.id, () => true)).toBe(true)
  expect(s.open).toHaveBeenCalledWith('Agents/Research/deliverables/Memo.docx', expect.objectContaining({ ino: expect.any(Number) }))

  const replay = (message: unknown) => restarted.message(s.owner, message, () => true, s.signal)
  const acknowledgements = await Promise.all([replay(s.settle), replay(s.settle)])
  expect(acknowledgements).toEqual(Array(2).fill({ type: 'work-deliverable-ack', artifactId, status: saved }))
  expect(readdirSync(s.folder)).toEqual(['Memo.docx'])
  expect(await restarted.status(s.owner, { ...s.id, runId: 'unrelated-run' })).toBeNull()
  expect(await restarted.open({ ...s.owner, key: 'other' }, s.id, () => true)).toBe(false)
})

native('refuses unadmitted, out-of-Scratch, stale owner and ambiguous-assistant settlements', async () => {
  const s = settlementFixture()
  const host = s.host()
  const send = (message: unknown, current = () => true) => host.message(s.owner, message, current, s.signal)
  const { artifactId } = s.id
  const refusal = { type: 'work-deliverable-pinned', artifactId, accepted: false }

  expect(await send(s.settle)).toMatchObject({ status: { state: 'invalid' } })
  expect(await send({ ...s.pin, outputRoot: s.output })).toEqual(refusal)
  expect(await send(s.pin, () => false)).toEqual(refusal)
  expect(s.agents).not.toHaveBeenCalled()

  let active = true
  s.agents.mockImplementationOnce(async () => {
    active = false

    return ['research-agent']
  })
  expect(await send(s.pin, () => active)).toEqual(refusal)
  expect(s.workspace).not.toHaveBeenCalled()

  s.agents.mockResolvedValueOnce(['research-agent', 'another-agent'])
  expect(await send(s.pin)).toEqual(refusal)
  expect(await send(s.settle)).toMatchObject({ status: { state: 'drive_unavailable' } })
  expect(await host.open(s.owner, s.id, () => true)).toBe(false)
  expect(readdirSync(s.folder)).toEqual([])
})

it.skipIf(!process.env.WORK_DOCX_PYTHON)('dry-runs the actual runtime memo through placement and editable reopen', async () => {
  const s = setup(false)
  const memo = path.join(s.home, 'memo.json')
  writeFileSync(memo, JSON.stringify({
    title: 'Weekly operations memo',
    sections: [
      { heading: 'Summary', paragraphs: ['The team completed the inventory.'],
        table: { headers: ['Item', 'Status'], rows: [['Inventory', 'Complete']] } },
      { heading: 'Next steps', page_break: true, paragraphs: ['Confirm the next review date.'] }
    ]
  }))
  const script = fileURLToPath(new URL('../../scripts/work-memo.py', import.meta.url))
  execFileSync(python, ['-I', '-B', script, memo, s.source])

  if (process.env.WORK_DOCX_SOFFICE) {
    const profile = pathToFileURL(path.join(s.home, 'office-profile')).href
    execFileSync(process.env.WORK_DOCX_SOFFICE, [
      `-env:UserInstallation=${profile}`, '--headless', '--convert-to', 'pdf', '--outdir', s.home, s.source
    ], { timeout: 45_000 })

    const pages = execFileSync('pdftotext', ['-layout', path.join(s.home, 'Memo.pdf'), '-'], { encoding: 'utf8' })
      .split('\f').filter(page => page.trim())

    expect(pages).toHaveLength(2)
    expect(pages[0]).toContain('Weekly operations memo')
    expect(pages[0]).toContain('Complete')
    expect(pages[1]).toContain('Confirm the next review date.')
  }

  const scope = await s.pin()
  expect((await s.receiver().receive(scope, result)).state).toBe('saved')
  execFileSync(python, ['-I', '-B', '-c', `
import sys
from docx import Document
doc = Document(sys.argv[1])
assert [p.text for p in doc.paragraphs if p.style.name == 'Heading 1'] == ['Summary', 'Next steps']
assert doc.tables[0].cell(1, 1).text == 'Complete'
`, path.join(s.folder, result.path)])
}, 55_000)

interface ZipFixtureEntry {
  name: string
  content: string
  encoding?: 'utf8' | 'base64'
  repeat?: number
}

const onePixelPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD5sAAAAASUVORK5CYII='

function writeZipFixture(destination: string, entries: readonly ZipFixtureEntry[], compressed = true) {
  execFileSync(python, ['-I', '-B', '-c', `
import base64, json, sys, warnings, zipfile
warnings.simplefilter('ignore', UserWarning)
compression = zipfile.ZIP_DEFLATED if sys.argv[2] == '1' else zipfile.ZIP_STORED
entries = json.loads(sys.stdin.read())
with zipfile.ZipFile(sys.argv[1], 'w', compression=compression) as archive:
    for entry in entries:
        raw = base64.b64decode(entry['content']) if entry.get('encoding') == 'base64' else entry['content'].encode('utf-8')
        repeat = entry.get('repeat', 1)
        if repeat > 1:
            raw = raw * repeat
        archive.writestr(entry['name'], raw)
`, destination, compressed ? '1' : '0'], { input: JSON.stringify(entries) })
}

function validPptxEntries(): ZipFixtureEntry[] {
  return [
    {
      name: '[Content_Types].xml',
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Default Extension="svg" ContentType="image/svg+xml"/>' +
        '<Default Extension="emf" ContentType="image/x-emf"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
        '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
        '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'docProps/core.xml',
      content: '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>'
    },
    {
      name: 'ppt/presentation.xml',
      content: '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>'
    },
    {
      name: 'ppt/_rels/presentation.xml.rels',
      content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'ppt/slides/slide1.xml',
      content: '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sld>'
    },
    {
      name: 'ppt/slides/_rels/slide1.xml.rels',
      content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>' +
        '</Relationships>'
    },
    {
      name: 'ppt/slideLayouts/slideLayout1.xml',
      content: '<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sldLayout>'
    },
    { name: 'ppt/media/image1.png', content: onePixelPngBase64, encoding: 'base64' },
    { name: 'ppt/media/icon.svg', content: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>' },
    { name: 'ppt/media/vector.emf', content: 'AQAA', encoding: 'base64' }
  ]
}

function validXlsxEntries(): ZipFixtureEntry[] {
  return [
    {
      name: '[Content_Types].xml',
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>42</v></c></row></sheetData></worksheet>'
    },
    {
      name: 'xl/worksheets/_rels/sheet1.xml.rels',
      content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/drawings/drawing1.xml',
      content: '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>'
    },
    {
      name: 'xl/styles.xml',
      content: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>'
    },
    { name: 'xl/media/chart.png', content: onePixelPngBase64, encoding: 'base64' }
  ]
}

function replaceZipEntry(entries: ZipFixtureEntry[], name: string, content: string): ZipFixtureEntry[] {
  return entries.map(entry => (entry.name === name ? { ...entry, content } : entry))
}

it('parses pptx and xlsx results and rejects mismatched extensions or non-null previews', () => {
  expect(parseWorkDeliverableResult({ path: 'Quarterly.pptx', format: 'pptx', preview: null }))
    .toEqual({ path: 'Quarterly.pptx', format: 'pptx', preview: null })
  expect(parseWorkDeliverableResult({ path: 'reports/Budget.XLSX', format: 'xlsx', preview: null }))
    .toEqual({ path: 'reports/Budget.XLSX', format: 'xlsx', preview: null })
  expect(parseWorkDeliverableResult({ path: 'Deck.xlsx', format: 'pptx', preview: null })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: 'Budget.pptx', format: 'xlsx', preview: null })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: 'Macros.pptm', format: 'pptx', preview: null })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: 'Macros.xlsm', format: 'xlsx', preview: null })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: 'Quarterly.pptx', format: 'pptx', preview: 'preview.png' })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: '../Quarterly.pptx', format: 'pptx', preview: null })).toBeUndefined()
  expect(parseWorkDeliverableResult({ path: 'Notes.pdf', format: 'pdf', preview: null })).toBeUndefined()
})

native.each([
  ['pptx', 'Quarterly.pptx', 'Quarterly (2).pptx', validPptxEntries],
  ['xlsx', 'Budget.xlsx', 'Budget (2).xlsx', validXlsxEntries]
] as const)('places, probes, opens, suffixes collisions, and verifies Drive sync for %s without a preview companion', async (
  format, filename, collidedName, makeEntries
) => {
  const s = setup(false)
  const officeResult: WorkDeliverableResult = { path: filename, format, preview: null }
  const source = path.join(s.output, filename)
  writeZipFixture(source, makeEntries())
  writeFileSync(path.join(s.folder, filename), 'existing-file')

  const scope = await s.pin()
  const receiver = s.receiver()

  s.manifestFor.mockResolvedValueOnce({ root: s.root, files: new Map() })
  expect(await receiver.receive(scope, officeResult)).toEqual({
    state: 'syncing', name: collidedName, artifactId: scope.artifactId
  })
  expect(readFileSync(path.join(s.folder, filename), 'utf8')).toBe('existing-file')
  expect(readFileSync(path.join(s.folder, collidedName))).toEqual(readFileSync(source))
  expect(readdirSync(s.folder).sort()).toEqual([collidedName, filename].sort())

  expect(await receiver.status(scope, officeResult)).toEqual({
    state: 'saved', name: collidedName, artifactId: scope.artifactId
  })
  await receiver.open(scope, officeResult)
  expect(s.open).toHaveBeenCalledWith(
    `Agents/Research/deliverables/${collidedName}`,
    expect.objectContaining({ ino: expect.any(Number) })
  )
})

native.each([
  ['pptx', 'Deck.pptx', validPptxEntries],
  ['xlsx', 'Forecast.xlsx', validXlsxEntries]
] as const)('settles %s through WorkDeliverableHost with restart status, open, and replay idempotency', async (
  format, filename, makeEntries
) => {
  const s = setup(false)
  const owner = { key: 'owner', root: path.join(s.home, 'work-account') }
  const scratch = path.join(workSessionPaths(owner).home, 'scratch', `office-${format}`)
  const id = { threadId: 'thread-office', runId: 'run-office', artifactId: randomUUID() }
  const outputRoot = path.join(scratch, `.work-output-${id.artifactId}`)
  mkdirSync(scratch, { recursive: true })
  mkdirSync(outputRoot, { mode: 0o700 })

  const source = path.join(outputRoot, filename)
  writeZipFixture(source, makeEntries())
  const contents = readFileSync(source)
  const officeResult: WorkDeliverableResult = { path: filename, format, preview: null }
  const agents = vi.fn(async () => ['research-agent'])
  const host = () => new WorkDeliverableHost(s.receiver(), agents)
  const signal = new AbortController().signal

  const first = host()
  expect(await first.message(owner, { ...id, type: 'work-deliverable-pin', outputRoot }, () => true, signal))
    .toEqual({ type: 'work-deliverable-pinned', artifactId: id.artifactId, accepted: true })

  s.manifestFor.mockResolvedValueOnce({ root: s.root, files: new Map() })
  expect(await first.message(owner, { ...id, type: 'work-deliverable-settled', result: officeResult }, () => true, signal))
    .toEqual({
      type: 'work-deliverable-ack',
      artifactId: id.artifactId,
      status: { state: 'syncing', artifactId: id.artifactId, name: filename }
    })

  const restarted = host()
  const saved = { state: 'saved', artifactId: id.artifactId, name: filename }
  expect(await restarted.status(owner, id)).toEqual(saved)
  expect(await restarted.open(owner, id, () => true)).toBe(true)
  expect(s.open).toHaveBeenCalledWith(
    `Agents/Research/deliverables/${filename}`,
    expect.objectContaining({ ino: expect.any(Number) })
  )
  expect(readFileSync(path.join(s.folder, filename))).toEqual(contents)

  const replay = await restarted.message(owner, { ...id, type: 'work-deliverable-settled', result: officeResult }, () => true, signal)
  expect(replay).toEqual({ type: 'work-deliverable-ack', artifactId: id.artifactId, status: saved })
  expect(readdirSync(s.folder)).toEqual([filename])
})

native('allows a >8 MiB valid pptx within the 32 MiB Office cap while keeping docx capped at 8 MiB', async () => {
  const s = setup(false)
  const largePptxPath = path.join(s.output, 'LargeDeck.pptx')
  const largePptxResult: WorkDeliverableResult = { path: 'LargeDeck.pptx', format: 'pptx', preview: null }
  writeZipFixture(largePptxPath, [
    ...validPptxEntries(),
    { name: 'ppt/media/large.png', content: 'A'.repeat(1024), repeat: 9 * 1024 }
  ], false)
  expect(lstatSync(largePptxPath).size).toBeGreaterThan(8 * 1024 * 1024)

  const pptxScope = await s.pin()
  const receiver = s.receiver()
  expect(await receiver.receive(pptxScope, largePptxResult)).toEqual({
    state: 'saved', name: 'LargeDeck.pptx', artifactId: pptxScope.artifactId
  })
  expect(await receiver.status(pptxScope, largePptxResult)).toEqual({
    state: 'saved', name: 'LargeDeck.pptx', artifactId: pptxScope.artifactId
  })

  // Confirm docx remains capped at 8 MiB.
  const largeDocxPath = path.join(s.output, 'Oversized.docx')
  writeFileSync(largeDocxPath, Buffer.alloc(8 * 1024 * 1024 + 1))
  const docxScope = await s.pin()
  expect((await receiver.receive(docxScope, { path: 'Oversized.docx', format: 'docx', preview: null })).state).toBe('invalid')
  expect(readdirSync(s.folder)).toEqual(['LargeDeck.pptx'])
})

native.each([
  [
    'pptx missing main part',
    'pptx' as const,
    'MissingMain.pptx',
    () => validPptxEntries().filter(entry => entry.name !== 'ppt/presentation.xml'),
    true
  ],
  [
    'xlsx missing main part',
    'xlsx' as const,
    'MissingMain.xlsx',
    () => validXlsxEntries().filter(entry => entry.name !== 'xl/workbook.xml'),
    true
  ],
  [
    'pptx macro-enabled content type',
    'pptx' as const,
    'MacroType.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      '[Content_Types].xml',
      validPptxEntries()[0].content.replace(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
        'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'
      )
    ),
    true
  ],
  [
    'xlsx macro-enabled content type',
    'xlsx' as const,
    'MacroType.xlsx',
    () => replaceZipEntry(
      validXlsxEntries(),
      '[Content_Types].xml',
      validXlsxEntries()[0].content.replace(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
        'application/vnd.ms-excel.sheet.macroEnabled.main+xml'
      )
    ),
    true
  ],
  [
    'pptx vbaProject.bin',
    'pptx' as const,
    'MacroBin.pptx',
    () => [...validPptxEntries(), { name: 'ppt/vbaProject.bin', content: 'VBA' }],
    true
  ],
  [
    'xlsx vbaProject.bin',
    'xlsx' as const,
    'MacroBin.xlsx',
    () => [...validXlsxEntries(), { name: 'xl/vbaProject.bin', content: 'VBA' }],
    true
  ],
  [
    'pptx external relationship TargetMode=External',
    'pptx' as const,
    'ExternalMode.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      'ppt/slides/_rels/slide1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://evil.example/x" TargetMode="External"/>' +
      '</Relationships>'
    ),
    true
  ],
  [
    'xlsx external https target without TargetMode',
    'xlsx' as const,
    'ExternalUrl.xlsx',
    () => replaceZipEntry(
      validXlsxEntries(),
      'xl/worksheets/_rels/sheet1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="https://evil.example/drawing.xml"/>' +
      '</Relationships>'
    ),
    true
  ],
  [
    'pptx relationship traversal escaping ppt root',
    'pptx' as const,
    'RelEscape.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      'ppt/slides/_rels/slide1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../../docProps/core.xml"/>' +
      '</Relationships>'
    ),
    true
  ],
  [
    'pptx XXE DOCTYPE/ENTITY',
    'pptx' as const,
    'Xxe.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      'ppt/slides/slide1.xml',
      '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    ),
    true
  ],
  [
    'xlsx XXE DOCTYPE/ENTITY',
    'xlsx' as const,
    'Xxe.xlsx',
    () => replaceZipEntry(
      validXlsxEntries(),
      'xl/worksheets/sheet1.xml',
      '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>'
    ),
    true
  ],
  [
    'pptx embedded OLE object element',
    'pptx' as const,
    'OleElement.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:oleObj name="Evil"/></p:sld>'
    ),
    true
  ],
  [
    'xlsx externalLink element',
    'xlsx' as const,
    'ExternalElement.xlsx',
    () => replaceZipEntry(
      validXlsxEntries(),
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><externalReferences><externalReference/></externalReferences></workbook>'
    ),
    true
  ],
  [
    'pptx embeddings directory entry',
    'pptx' as const,
    'Embeddings.pptx',
    () => [...validPptxEntries(), { name: 'ppt/embeddings/embedded.xml', content: '<x/>' }],
    true
  ],
  [
    'xlsx activeX directory entry',
    'xlsx' as const,
    'ActiveX.xlsx',
    () => [...validXlsxEntries(), { name: 'xl/activeX/activeX1.xml', content: '<x/>' }],
    true
  ],
  [
    'xlsx externalLinks directory entry',
    'xlsx' as const,
    'ExternalLinksDir.xlsx',
    () => [...validXlsxEntries(), { name: 'xl/externalLinks/externalLink1.xml', content: '<x/>' }],
    true
  ],
  [
    'xlsx disallowed emf media',
    'xlsx' as const,
    'EmfMedia.xlsx',
    () => [...validXlsxEntries(), { name: 'xl/media/vector.emf', content: 'AQAA', encoding: 'base64' }],
    true
  ],
  [
    'pptx zip entry path traversal',
    'pptx' as const,
    'ZipTraversal.pptx',
    () => [...validPptxEntries(), { name: '../escape.xml', content: '<x/>' }],
    true
  ],
  [
    'xlsx duplicate zip entry',
    'xlsx' as const,
    'DuplicateEntry.xlsx',
    () => [...validXlsxEntries(), { name: 'xl/styles.xml', content: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>' }],
    true
  ],
  [
    'pptx exceeding 512 zip entries',
    'pptx' as const,
    'TooManyEntries.pptx',
    () => [
      ...validPptxEntries(),
      ...Array.from({ length: 505 }, (_, i) => ({
        name: `ppt/slides/extra${i}.xml`,
        content: '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
      }))
    ],
    true
  ],
  [
    'xlsx exceeding 64 MiB total uncompressed size',
    'xlsx' as const,
    'ZipBomb.xlsx',
    () => [
      ...validXlsxEntries(),
      { name: 'xl/media/bomb.png', content: '0'.repeat(1024 * 1024), repeat: 65 }
    ],
    true
  ],
  [
    'pptx exceeding 8 MiB single XML part cap',
    'pptx' as const,
    'HugeXml.pptx',
    () => replaceZipEntry(
      validPptxEntries(),
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><!-- ' + 'a'.repeat(8 * 1024 * 1024 + 16) + ' --></p:sld>'
    ),
    true
  ],
  [
    'extension mismatch: pptx archive submitted as xlsx',
    'xlsx' as const,
    'WrongArchive.xlsx',
    validPptxEntries,
    true
  ],
  [
    'extension mismatch: xlsx archive submitted as pptx',
    'pptx' as const,
    'WrongArchive.pptx',
    validXlsxEntries,
    true
  ]
])('refuses invalid office deliverable: %s', async (_label, format, filename, makeEntries, compressed) => {
  const s = setup(false)
  const source = path.join(s.output, filename)
  writeZipFixture(source, makeEntries(), compressed)
  const scope = await s.pin()

  expect((await s.receiver().receive(scope, { path: filename, format, preview: null })).state).toBe('invalid')
  expect(readdirSync(s.folder)).toEqual([])
})

native('refuses an office archive exceeding the 32 MiB file size cap', async () => {
  const s = setup(false)
  const source = path.join(s.output, 'TooLarge.pptx')
  writeFileSync(source, Buffer.alloc(32 * 1024 * 1024 + 1))
  const scope = await s.pin()

  expect((await s.receiver().receive(scope, { path: 'TooLarge.pptx', format: 'pptx', preview: null })).state).toBe('invalid')
  expect(readdirSync(s.folder)).toEqual([])
})
