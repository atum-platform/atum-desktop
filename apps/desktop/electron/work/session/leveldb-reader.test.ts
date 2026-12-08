import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { WORK_VIEW_STATE_KEYS, WORK_VIEW_STATE_MAX_CANDIDATE_BYTES } from '../sidecar/view-state-contract'

import { crc32c, decompressSnappy, maskCrc32c, readChromiumLoopbackViewState } from './leveldb-reader'

const dirs: string[] = []
const CHROMIUM_WINDOWS_EPOCH_US = 11_644_473_600_000_000n

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'work-leveldb-fixture-'))
  dirs.push(dir)

  return dir
}

function encodeVarint32(value: number): Buffer {
  const out: number[] = []
  let v = value >>> 0
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)

  return Buffer.from(out)
}

function encodeVarint64(value: bigint): Buffer {
  const out: number[] = []
  let v = value
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n))
    v >>= 7n
  }
  out.push(Number(v))

  return Buffer.from(out)
}

function encodeSnappyBlock(raw: Buffer): Buffer {
  // Emit a valid Snappy stream with literal + back-reference copy tokens to exercise both paths.
  const chunks: Buffer[] = [encodeVarint32(raw.length)]
  let pos = 0

  while (pos < raw.length) {
    // Try a simple match against the last 64 bytes for copy-1 / copy-2 coverage.
    let matchOffset = 0
    let matchLen = 0
    const windowStart = Math.max(0, pos - 2000)
    for (let candidate = pos - 1; candidate >= windowStart; candidate--) {
      let len = 0
      while (len < 64 && pos + len < raw.length && raw[candidate + len] === raw[pos + len]) {
        len++
      }
      if (len >= 4 && len > matchLen) {
        matchLen = len
        matchOffset = pos - candidate
        if (len >= 11) {break}
      }
    }

    if (matchLen >= 4 && matchOffset <= 2047 && matchLen <= 11) {
      const tag = 1 | ((matchLen - 4) << 2) | ((matchOffset >>> 8) << 5)
      chunks.push(Buffer.from([tag, matchOffset & 0xff]))
      pos += matchLen
    } else if (matchLen >= 4) {
      const tag = 2 | ((matchLen - 1) << 2)
      const hdr = Buffer.allocUnsafe(3)
      hdr[0] = tag
      hdr.writeUInt16LE(matchOffset, 1)
      chunks.push(hdr)
      pos += matchLen
    } else {
      const litStart = pos
      pos += 1
      while (pos < raw.length && pos - litStart < 60) {
        pos++
      }
      const lit = raw.subarray(litStart, pos)
      chunks.push(Buffer.from([((lit.length - 1) << 2) | 0]), lit)
    }
  }

  return Buffer.concat(chunks)
}

function encodeMetaValue(unixMs: number, sizeBytes = 128): Buffer {
  const chromiumUs = CHROMIUM_WINDOWS_EPOCH_US + BigInt(unixMs) * 1000n

  return Buffer.concat([
    Buffer.from([0x08]), encodeVarint64(chromiumUs),
    Buffer.from([0x10]), encodeVarint64(BigInt(sizeBytes))
  ])
}

function encodeChromiumKey(origin: string, key: string, utf16 = false): Buffer {
  return Buffer.concat([
    Buffer.from(`_${origin}\0`, 'ascii'),
    utf16 ? Buffer.concat([Buffer.from([0x00]), Buffer.from(key, 'utf16le')])
      : Buffer.concat([Buffer.from([0x01]), Buffer.from(key, 'latin1')])
  ])
}

function encodeChromiumValue(value: string, utf16 = false): Buffer {
  return utf16
    ? Buffer.concat([Buffer.from([0x00]), Buffer.from(value, 'utf16le')])
    : Buffer.concat([Buffer.from([0x01]), Buffer.from(value, 'latin1')])
}

function buildBlock(entries: Array<{ key: Buffer; value: Buffer }>): Buffer {
  const parts: Buffer[] = []
  let prev: Buffer = Buffer.alloc(0)

  for (const { key, value } of entries) {
    let shared = 0
    while (shared < prev.length && shared < key.length && prev[shared] === key[shared]) {
      shared++
    }
    const nonShared = key.length - shared
    parts.push(
      encodeVarint32(shared),
      encodeVarint32(nonShared),
      encodeVarint32(value.length),
      key.subarray(shared),
      value
    )
    prev = key
  }

  // Single restart point at offset 0.
  const trailer = Buffer.alloc(8)
  trailer.writeUInt32LE(0, 0)
  trailer.writeUInt32LE(1, 4)
  parts.push(trailer)

  return Buffer.concat(parts)
}

function buildSstable(
  records: Array<{ userKey: Buffer; sequence: bigint; type: 0 | 1; value: Buffer }>,
  compress: boolean
): Buffer {
  const internalEntries = records
    .map(r => {
      const trailer = Buffer.allocUnsafe(8)
      trailer.writeBigUInt64LE((r.sequence << 8n) | BigInt(r.type), 0)

      return { key: Buffer.concat([r.userKey, trailer]), value: r.value }
    })
    .sort((a, b) => Buffer.compare(a.key, b.key))

  const rawDataBlock = buildBlock(internalEntries)
  const dataPayload = compress ? encodeSnappyBlock(rawDataBlock) : rawDataBlock
  const dataTrailer = Buffer.from([compress ? 1 : 0, 0, 0, 0, 0])

  const dataOffset = 0
  const dataSize = dataPayload.length
  const metaOffset = dataSize + dataTrailer.length
  const metaBlock = buildBlock([])
  const metaTrailer = Buffer.from([0, 0, 0, 0, 0])

  const indexOffset = metaOffset + metaBlock.length + metaTrailer.length
  const dataHandle = Buffer.concat([encodeVarint64(BigInt(dataOffset)), encodeVarint64(BigInt(dataSize))])
  const lastKey = internalEntries.at(-1)?.key ?? Buffer.from([0])
  const indexBlock = buildBlock([{ key: lastKey, value: dataHandle }])
  const indexTrailer = Buffer.from([0, 0, 0, 0, 0])

  const footer = Buffer.alloc(48)
  const handles = Buffer.concat([
    encodeVarint64(BigInt(metaOffset)),
    encodeVarint64(BigInt(metaBlock.length)),
    encodeVarint64(BigInt(indexOffset)),
    encodeVarint64(BigInt(indexBlock.length))
  ])
  handles.copy(footer, 0)
  footer.writeBigUInt64LE(0xdb4775248b80fb57n, 40)

  return Buffer.concat([dataPayload, dataTrailer, metaBlock, metaTrailer, indexBlock, indexTrailer, footer])
}

function buildLogFile(records: Buffer[]): Buffer {
  const BLOCK = 32_768
  const chunks: Buffer[] = []
  let blockRemaining = BLOCK

  for (const record of records) {
    let offset = 0
    let first = true
    while (offset < record.length || first) {
      if (blockRemaining < 7) {
        chunks.push(Buffer.alloc(blockRemaining))
        blockRemaining = BLOCK
      }
      const avail = blockRemaining - 7
      const take = Math.min(avail, record.length - offset)
      const last = offset + take >= record.length
      const type = first && last ? 1 : first ? 2 : last ? 4 : 3
      const header = Buffer.alloc(7)
      const slice = record.subarray(offset, offset + take)
      const crc = maskCrc32c(crc32c(Buffer.concat([Buffer.from([type]), slice])))
      header.writeUInt32LE(crc, 0)
      header.writeUInt16LE(take, 4)
      header[6] = type
      chunks.push(header, slice)
      offset += take
      blockRemaining -= 7 + take
      first = false
    }
  }

  return Buffer.concat(chunks)
}

function buildWriteBatch(
  baseSequence: bigint,
  ops: Array<{ type: 0 | 1; key: Buffer; value?: Buffer }>
): Buffer {
  const header = Buffer.allocUnsafe(12)
  header.writeBigUInt64LE(baseSequence, 0)
  header.writeUInt32LE(ops.length, 8)
  const parts: Buffer[] = [header]

  for (const op of ops) {
    parts.push(Buffer.from([op.type]))
    parts.push(encodeVarint32(op.key.length), op.key)
    if (op.type === 1) {
      const value = op.value ?? Buffer.alloc(0)
      parts.push(encodeVarint32(value.length), value)
    }
  }

  return Buffer.concat(parts)
}

function buildManifest(liveTables: number[], minLogNumber: number): Buffer {
  const parts: Buffer[] = [
    encodeVarint32(2), encodeVarint64(BigInt(minLogNumber))
  ]

  for (const table of liveTables) {
    parts.push(
      encodeVarint32(7),
      encodeVarint32(0),
      encodeVarint64(BigInt(table)),
      encodeVarint64(100n),
      encodeVarint32(1), Buffer.from('a'),
      encodeVarint32(1), Buffer.from('z')
    )
  }

  return buildLogFile([Buffer.concat(parts)])
}

describe('offline Chromium Local Storage LevelDB copy reader', () => {
  it('decompresses Snappy blocks accurately including overlapping copies', () => {
    const sample = Buffer.from('{"version":2,"state":{"tab":"' + 'abc123'.repeat(40) + '"}}', 'utf8')
    const compressed = encodeSnappyBlock(sample)
    expect(decompressSnappy(compressed)?.equals(sample)).toBe(true)
  })

  it('copies offline without touching LOCK, reads Snappy .ldb + .log + UTF-16LE + META timestamps, filters non-view keys, and orders newest-first', () => {
    const dir = makeDir()
    const lockPath = join(dir, 'LOCK')
    writeFileSync(lockPath, 'do-not-touch')

    const originOld = 'http://127.0.0.1:50237'
    const originMid = 'http://127.0.0.1:54165'
    const originNew = 'http://127.0.0.1:56420'
    const originDeleted = 'http://127.0.0.1:54300'
    const originForeign = 'https://evil.example:443'

    const oldPanel = JSON.stringify({ version: 2, state: { threads: ['t-old'] } })
    const midPanel = JSON.stringify({ version: 2, state: { threads: ['t-mid'], title: 'Báo cáo quý 4 🎯' } })
    const newPanelInitial = JSON.stringify({ version: 2, state: { threads: ['t-stale'] } })
    const newPanelUpdated = JSON.stringify({ version: 2, state: { threads: ['t-fresh'] } })
    const newSlide = JSON.stringify({ version: 1, state: { slides: { 't-fresh:deck.pptx': 7 } } })

    const sstable = buildSstable([
      { userKey: Buffer.from(`META:${originOld}`), sequence: 1n, type: 1, value: encodeMetaValue(1_765_100_000_000) },
      { userKey: encodeChromiumKey(originOld, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 2n, type: 1, value: encodeChromiumValue(oldPanel) },
      // Non-view-state keys must NEVER be returned.
      { userKey: encodeChromiumKey(originOld, 't3code:ui-state:v1'), sequence: 3n, type: 1, value: encodeChromiumValue('{"secret":"no"}') },
      // Foreign origin must NEVER be returned.
      { userKey: Buffer.from(`META:${originForeign}`), sequence: 4n, type: 1, value: encodeMetaValue(1_765_900_000_000) },
      { userKey: encodeChromiumKey(originForeign, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 5n, type: 1, value: encodeChromiumValue('{"version":2}') },
      // UTF-16LE key/value (Vietnamese + emoji) in Snappy-compressed table.
      { userKey: Buffer.from(`META:${originMid}`), sequence: 6n, type: 1, value: encodeMetaValue(1_765_200_000_000) },
      { userKey: encodeChromiumKey(originMid, WORK_VIEW_STATE_KEYS.rightPanel, true), sequence: 7n, type: 1, value: encodeChromiumValue(midPanel, true) },
      // Newest origin — will be superseded by WAL record below.
      { userKey: Buffer.from(`META:${originNew}`), sequence: 8n, type: 1, value: encodeMetaValue(1_765_300_000_000) },
      { userKey: encodeChromiumKey(originNew, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 9n, type: 1, value: encodeChromiumValue(newPanelInitial) },
      // Origin deleted later in WAL.
      { userKey: Buffer.from(`META:${originDeleted}`), sequence: 10n, type: 1, value: encodeMetaValue(1_765_250_000_000) },
      { userKey: encodeChromiumKey(originDeleted, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 11n, type: 1, value: encodeChromiumValue('{"deleted":true}') }
    ], true)

    // WAL overrides originNew, adds slide state, and deletes originDeleted.
    const wal = buildLogFile([
      buildWriteBatch(20n, [
        { type: 1, key: encodeChromiumKey(originNew, WORK_VIEW_STATE_KEYS.rightPanel), value: encodeChromiumValue(newPanelUpdated) },
        { type: 1, key: encodeChromiumKey(originNew, WORK_VIEW_STATE_KEYS.presentationSlide), value: encodeChromiumValue(newSlide) },
        { type: 0, key: encodeChromiumKey(originDeleted, WORK_VIEW_STATE_KEYS.rightPanel) }
      ])
    ])

    // Stale unreferenced table (not in MANIFEST) must be ignored.
    const obsoleteTable = buildSstable([
      { userKey: encodeChromiumKey('http://127.0.0.1:59999', WORK_VIEW_STATE_KEYS.rightPanel), sequence: 99n, type: 1, value: encodeChromiumValue('{"obsolete":true}') }
    ], false)

    writeFileSync(join(dir, 'CURRENT'), 'MANIFEST-000001\n')
    writeFileSync(join(dir, 'MANIFEST-000001'), buildManifest([5], 4))
    writeFileSync(join(dir, '000005.ldb'), sstable)
    writeFileSync(join(dir, '000004.log'), wal)
    writeFileSync(join(dir, '000002.ldb'), obsoleteTable)

    const beforeFiles = readdirSync(dir).sort()
    const candidates = readChromiumLoopbackViewState(dir)

    // Source directory was never mutated.
    expect(readdirSync(dir).sort()).toEqual(beforeFiles)
    expect(existsSync(lockPath)).toBe(true)

    expect(candidates).toEqual([
      {
        origin: originNew,
        lastModifiedMs: 1_765_300_000_000,
        rightPanelState: newPanelUpdated,
        presentationSlideState: newSlide
      },
      {
        origin: originMid,
        lastModifiedMs: 1_765_200_000_000,
        rightPanelState: midPanel
      },
      {
        origin: originOld,
        lastModifiedMs: 1_765_100_000_000,
        rightPanelState: oldPanel
      }
    ])
  })

  it('skips oversized (> 1 MiB) and malformed JSON candidates while keeping valid candidates', () => {
    const dir = makeDir()
    const originValid = 'http://127.0.0.1:51001'
    const originMalformed = 'http://127.0.0.1:51002'
    const originOversized = 'http://127.0.0.1:51003'
    const originArrayJson = 'http://127.0.0.1:51004'

    const validJson = JSON.stringify({ version: 2, state: { ok: true } })
    const hugeJson = JSON.stringify({ data: 'x'.repeat(WORK_VIEW_STATE_MAX_CANDIDATE_BYTES + 100) })

    const wal = buildLogFile([
      buildWriteBatch(1n, [
        { type: 1, key: Buffer.from(`META:${originValid}`), value: encodeMetaValue(1_765_100_000_000) },
        { type: 1, key: encodeChromiumKey(originValid, WORK_VIEW_STATE_KEYS.rightPanel), value: encodeChromiumValue(validJson) },
        { type: 1, key: Buffer.from(`META:${originMalformed}`), value: encodeMetaValue(1_765_200_000_000) },
        { type: 1, key: encodeChromiumKey(originMalformed, WORK_VIEW_STATE_KEYS.rightPanel), value: encodeChromiumValue('{broken json') },
        { type: 1, key: Buffer.from(`META:${originOversized}`), value: encodeMetaValue(1_765_300_000_000) },
        { type: 1, key: encodeChromiumKey(originOversized, WORK_VIEW_STATE_KEYS.rightPanel), value: encodeChromiumValue(hugeJson) },
        { type: 1, key: Buffer.from(`META:${originArrayJson}`), value: encodeMetaValue(1_765_400_000_000) },
        { type: 1, key: encodeChromiumKey(originArrayJson, WORK_VIEW_STATE_KEYS.rightPanel), value: encodeChromiumValue('[1,2,3]') }
      ])
    ])

    writeFileSync(join(dir, '000001.log'), wal)

    expect(readChromiumLoopbackViewState(dir)).toEqual([
      {
        origin: originValid,
        lastModifiedMs: 1_765_100_000_000,
        rightPanelState: validJson
      }
    ])
  })

  it('returns empty array cleanly when directory is missing or corrupt', () => {
    expect(readChromiumLoopbackViewState('/nonexistent/atum-work-leveldb-dir')).toEqual([])

    const dir = makeDir()
    writeFileSync(join(dir, '000001.ldb'), Buffer.from('not-an-sstable'))
    writeFileSync(join(dir, '000002.log'), Buffer.from([1, 2, 3]))
    expect(readChromiumLoopbackViewState(dir)).toEqual([])
  })

  it('rejects WAL frames with bad CRC32C checksums so corrupt tail tombstones never erase valid older state', () => {
    const dir = makeDir()
    const origin = 'http://127.0.0.1:52001'
    const validPanel = JSON.stringify({ version: 2, state: { tabs: ['deck.pptx'] } })

    const sstable = buildSstable([
      { userKey: Buffer.from(`META:${origin}`), sequence: 1n, type: 1, value: encodeMetaValue(1_765_100_000_000) },
      { userKey: encodeChromiumKey(origin, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 2n, type: 1, value: encodeChromiumValue(validPanel) }
    ], false)

    // WAL contains a tombstone with a corrupted CRC32C header byte.
    const corruptWal = buildLogFile([
      buildWriteBatch(10n, [
        { type: 0, key: encodeChromiumKey(origin, WORK_VIEW_STATE_KEYS.rightPanel) }
      ])
    ])
    corruptWal[0] = (corruptWal[0]! ^ 0xff) & 0xff

    writeFileSync(join(dir, 'CURRENT'), 'MANIFEST-000001\n')
    writeFileSync(join(dir, 'MANIFEST-000001'), buildManifest([5], 4))
    writeFileSync(join(dir, '000005.ldb'), sstable)
    writeFileSync(join(dir, '000004.log'), corruptWal)

    expect(readChromiumLoopbackViewState(dir)).toEqual([
      {
        origin,
        lastModifiedMs: 1_765_100_000_000,
        rightPanelState: validPanel
      }
    ])
  })

  it('validates entire WriteBatch atomically so a truncated batch starting with a tombstone cannot erase valid older state', () => {
    const dir = makeDir()
    const origin = 'http://127.0.0.1:52002'
    const validPanel = JSON.stringify({ version: 2, state: { tabs: ['deck.pptx', 'notes.md'] } })

    const sstable = buildSstable([
      { userKey: Buffer.from(`META:${origin}`), sequence: 1n, type: 1, value: encodeMetaValue(1_765_150_000_000) },
      { userKey: encodeChromiumKey(origin, WORK_VIEW_STATE_KEYS.rightPanel), sequence: 2n, type: 1, value: encodeChromiumValue(validPanel) }
    ], false)

    // Build a valid-CRC WAL record whose WriteBatch declares 2 ops:
    // op 1 is a tombstone deleting our valid key, op 2 is truncated mid-value.
    const keyBuf = encodeChromiumKey(origin, WORK_VIEW_STATE_KEYS.rightPanel)
    const truncatedHeader = Buffer.allocUnsafe(12)
    truncatedHeader.writeBigUInt64LE(20n, 0)
    truncatedHeader.writeUInt32LE(2, 8) // declares 2 operations
    const truncatedBatch = Buffer.concat([
      truncatedHeader,
      // Op 1: complete deletion tombstone for valid key
      Buffer.from([0]),
      encodeVarint32(keyBuf.length),
      keyBuf,
      // Op 2: put claiming a 100-byte key, but truncated after 3 bytes
      Buffer.from([1]),
      encodeVarint32(100),
      Buffer.from('abc')
    ])

    const wal = buildLogFile([truncatedBatch])

    writeFileSync(join(dir, 'CURRENT'), 'MANIFEST-000001\n')
    writeFileSync(join(dir, 'MANIFEST-000001'), buildManifest([5], 4))
    writeFileSync(join(dir, '000005.ldb'), sstable)
    writeFileSync(join(dir, '000004.log'), wal)

    expect(readChromiumLoopbackViewState(dir)).toEqual([
      {
        origin,
        lastModifiedMs: 1_765_150_000_000,
        rightPanelState: validPanel
      }
    ])
  })
})
