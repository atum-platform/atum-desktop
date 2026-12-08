import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  isLoopbackWorkOrigin,
  WORK_VIEW_STATE_KEYS,
  WORK_VIEW_STATE_MAX_CANDIDATE_BYTES,
  WORK_VIEW_STATE_MAX_CANDIDATES,
  type WorkViewStateCandidate
} from '../sidecar/view-state-contract'

const LEVELDB_LOG_BLOCK_SIZE = 32_768
const LEVELDB_LOG_HEADER_SIZE = 7
const LEVELDB_TABLE_FOOTER_SIZE = 48
const LEVELDB_TABLE_MAGIC = 0xdb4775248b80fb57n
const MAX_SNAPPY_BLOCK_BYTES = 16 * 1024 * 1024
const MAX_RAW_VALUE_BYTES = WORK_VIEW_STATE_MAX_CANDIDATE_BYTES * 2 + 2
const CHROMIUM_WINDOWS_EPOCH_US = 11_644_473_600_000_000n

const ALLOWED_KEYS = new Set<string>([
  WORK_VIEW_STATE_KEYS.rightPanel,
  WORK_VIEW_STATE_KEYS.presentationSlide
])

interface VarintResult {
  value: number
  next: number
}

interface BigVarintResult {
  value: bigint
  next: number
}

function readVarint32(buf: Uint8Array, offset: number, end: number = buf.length): VarintResult | undefined {
  let result = 0
  let shift = 0
  let pos = offset

  while (pos < end && shift < 35) {
    const byte = buf[pos++]!
    result |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, next: pos }
    }
    shift += 7
  }

  return undefined
}

function readVarint64(buf: Uint8Array, offset: number, end: number = buf.length): BigVarintResult | undefined {
  let result = 0n
  let shift = 0n
  let pos = offset

  while (pos < end && shift < 70n) {
    const byte = buf[pos++]!
    result |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) {
      return { value: result, next: pos }
    }
    shift += 7n
  }

  return undefined
}

/** Pure-JS Snappy block decompressor for LevelDB `.ldb`/`.sst` data & index blocks (no native addon). */
export function decompressSnappy(input: Uint8Array, maxBytes: number = MAX_SNAPPY_BLOCK_BYTES): Buffer | undefined {
  const lenHeader = readVarint32(input, 0)
  if (!lenHeader || lenHeader.value > maxBytes) {
    return undefined
  }

  const out = Buffer.allocUnsafe(lenHeader.value)
  let inPos = lenHeader.next
  let outPos = 0

  while (inPos < input.length) {
    const tag = input[inPos++]!
    const tagType = tag & 0x03

    if (tagType === 0) {
      let length = tag >>> 2
      if (length < 60) {
        length += 1
      } else {
        const extraBytes = length - 59
        if (inPos + extraBytes > input.length) {
          return undefined
        }
        let encoded = 0
        for (let i = 0; i < extraBytes; i++) {
          encoded |= input[inPos++]! << (8 * i)
        }
        length = (encoded >>> 0) + 1
      }

      if (inPos + length > input.length || outPos + length > out.length) {
        return undefined
      }

      out.set(input.subarray(inPos, inPos + length), outPos)
      inPos += length
      outPos += length
    } else {
      let length = 0
      let offset = 0

      if (tagType === 1) {
        if (inPos >= input.length) {
          return undefined
        }
        length = ((tag >>> 2) & 0x07) + 4
        offset = ((tag & 0xe0) << 3) | input[inPos++]!
      } else if (tagType === 2) {
        if (inPos + 2 > input.length) {
          return undefined
        }
        length = (tag >>> 2) + 1
        offset = input[inPos]! | (input[inPos + 1]! << 8)
        inPos += 2
      } else {
        if (inPos + 4 > input.length) {
          return undefined
        }
        length = (tag >>> 2) + 1
        offset = (input[inPos]! | (input[inPos + 1]! << 8) | (input[inPos + 2]! << 16) | (input[inPos + 3]! << 24)) >>> 0
        inPos += 4
      }

      if (offset === 0 || offset > outPos || outPos + length > out.length) {
        return undefined
      }

      for (let i = 0; i < length; i++) {
        out[outPos] = out[outPos - offset]!
        outPos++
      }
    }
  }

  return outPos === out.length ? out : undefined
}

const CRC32C_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }

  return table
})()

const CRC_MASK_DELTA = 0xa282ead8

/** Castagnoli CRC32C used by LevelDB log records and table blocks. */
export function crc32c(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC32C_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  }

  return (~crc) >>> 0
}

/** Standard LevelDB CRC mask (`crc32c::Mask`). */
export function maskCrc32c(crc: number): number {
  return ((((crc >>> 15) | (crc << 17)) + CRC_MASK_DELTA) >>> 0)
}

/** Standard LevelDB CRC unmask (`crc32c::Unmask`). */
export function unmaskCrc32c(masked: number): number {
  const rot = (masked - CRC_MASK_DELTA) >>> 0

  return (((rot >>> 17) | (rot << 15)) >>> 0)
}

/**
 * Parse LevelDB 32 KiB framed log records (`.log` WAL and `MANIFEST-*`).
 * Verifies every frame's masked CRC32C checksum over `type || payload` and stops cleanly on any
 * corrupted or truncated frame so torn tail writes never corrupt earlier state.
 */
export function readLevelDbLogRecords(data: Buffer): Buffer[] {
  const records: Buffer[] = []
  let blockStart = 0
  let fragments: Buffer[] | undefined

  while (blockStart < data.length) {
    const blockEnd = Math.min(data.length, blockStart + LEVELDB_LOG_BLOCK_SIZE)
    let pos = blockStart

    while (pos + LEVELDB_LOG_HEADER_SIZE <= blockEnd) {
      const storedMaskedCrc = data.readUInt32LE(pos)
      const length = data.readUInt16LE(pos + 4)
      const type = data[pos + 6]!

      if (type === 0 && length === 0 && storedMaskedCrc === 0) {
        break
      }

      const payloadStart = pos + LEVELDB_LOG_HEADER_SIZE
      const payloadEnd = payloadStart + length

      if (payloadEnd > blockEnd || type < 1 || type > 4) {
        return records
      }

      // LevelDB computes CRC32C over the 1-byte type field followed by the payload bytes.
      const expectedCrc = crc32c(data.subarray(pos + 6, payloadEnd))
      if (unmaskCrc32c(storedMaskedCrc) !== expectedCrc) {
        return records
      }

      const payload = data.subarray(payloadStart, payloadEnd)
      pos = payloadEnd

      if (type === 1) {
        // kFullType
        if (fragments) {
          return records
        }
        records.push(payload)
      } else if (type === 2) {
        // kFirstType
        if (fragments) {
          return records
        }
        fragments = [payload]
      } else if (type === 3) {
        // kMiddleType
        if (!fragments) {
          return records
        }
        fragments.push(payload)
      } else {
        // kLastType (type === 4)
        if (!fragments) {
          return records
        }
        fragments.push(payload)
        records.push(Buffer.concat(fragments))
        fragments = undefined
      }
    }

    blockStart += LEVELDB_LOG_BLOCK_SIZE
  }

  return records
}

interface ManifestState {
  liveTableNumbers: Set<number>
  minLogNumber: number
  prevLogNumber: number
}

function readLengthPrefixed(buf: Buffer, offset: number): { value: Buffer; next: number } | undefined {
  const len = readVarint32(buf, offset)
  if (!len || len.next + len.value > buf.length) {
    return undefined
  }

  return { value: buf.subarray(len.next, len.next + len.value), next: len.next + len.value }
}

function parseManifest(dir: string): ManifestState | undefined {
  const currentPath = join(dir, 'CURRENT')
  if (!existsSync(currentPath)) {
    return undefined
  }

  const manifestName = readFileSync(currentPath, 'utf8').trim()
  if (!/^MANIFEST-\d+$/u.test(manifestName)) {
    return undefined
  }

  const manifestPath = join(dir, manifestName)
  if (!existsSync(manifestPath)) {
    return undefined
  }

  const records = readLevelDbLogRecords(readFileSync(manifestPath))
  const liveTableNumbers = new Set<number>()
  let minLogNumber = 0
  let prevLogNumber = 0
  let parsedAny = false

  for (const record of records) {
    let pos = 0
    while (pos < record.length) {
      const tag = readVarint32(record, pos)
      if (!tag) {
        break
      }
      pos = tag.next
      parsedAny = true

      if (tag.value === 1) {
        // kComparator
        const slice = readLengthPrefixed(record, pos)
        if (!slice) {break}
        pos = slice.next
      } else if (tag.value === 2) {
        // kLogNumber
        const num = readVarint64(record, pos)
        if (!num) {break}
        minLogNumber = Number(num.value)
        pos = num.next
      } else if (tag.value === 3 || tag.value === 4) {
        // kNextFileNumber / kLastSequence
        const num = readVarint64(record, pos)
        if (!num) {break}
        pos = num.next
      } else if (tag.value === 5) {
        // kCompactPointer
        const level = readVarint32(record, pos)
        if (!level) {break}
        const key = readLengthPrefixed(record, level.next)
        if (!key) {break}
        pos = key.next
      } else if (tag.value === 6) {
        // kDeletedFile
        const level = readVarint32(record, pos)
        if (!level) {break}
        const fileNum = readVarint64(record, level.next)
        if (!fileNum) {break}
        liveTableNumbers.delete(Number(fileNum.value))
        pos = fileNum.next
      } else if (tag.value === 7) {
        // kNewFile
        const level = readVarint32(record, pos)
        if (!level) {break}
        const fileNum = readVarint64(record, level.next)
        if (!fileNum) {break}
        const fileSize = readVarint64(record, fileNum.next)
        if (!fileSize) {break}
        const smallest = readLengthPrefixed(record, fileSize.next)
        if (!smallest) {break}
        const largest = readLengthPrefixed(record, smallest.next)
        if (!largest) {break}
        liveTableNumbers.add(Number(fileNum.value))
        pos = largest.next
      } else if (tag.value === 9) {
        // kPrevLogNumber
        const num = readVarint64(record, pos)
        if (!num) {break}
        prevLogNumber = Number(num.value)
        pos = num.next
      } else {
        break
      }
    }
  }

  return parsedAny ? { liveTableNumbers, minLogNumber, prevLogNumber } : undefined
}

type EntryVisitor = (userKey: Buffer, sequence: bigint, valueType: number, value: Buffer) => void

function readBlockHandle(buf: Buffer, offset: number): { offset: number; size: number; next: number } | undefined {
  const off = readVarint64(buf, offset)
  if (!off) {return undefined}
  const size = readVarint64(buf, off.next)
  if (!size) {return undefined}

  return { offset: Number(off.value), size: Number(size.value), next: size.next }
}

function readTableBlock(table: Buffer, offset: number, size: number): Buffer | undefined {
  if (offset < 0 || size < 0 || offset + size + 5 > table.length) {
    return undefined
  }

  const raw = table.subarray(offset, offset + size)
  const compression = table[offset + size]!

  if (compression === 0) {
    return raw
  }

  if (compression === 1) {
    return decompressSnappy(raw)
  }

  return undefined
}

function iterateBlockEntries(block: Buffer, onEntry: (key: Buffer, value: Buffer) => void): void {
  if (block.length < 4) {
    return
  }

  const numRestarts = block.readUInt32LE(block.length - 4)
  const entriesEnd = block.length - 4 - numRestarts * 4
  if (entriesEnd < 0 || entriesEnd > block.length - 4) {
    return
  }

  let pos = 0
  let prevKey: Buffer = Buffer.alloc(0)

  while (pos < entriesEnd) {
    const shared = readVarint32(block, pos, entriesEnd)
    if (!shared) {break}
    const nonShared = readVarint32(block, shared.next, entriesEnd)
    if (!nonShared) {break}
    const valueLen = readVarint32(block, nonShared.next, entriesEnd)
    if (!valueLen) {break}

    const keyStart = valueLen.next
    const keyEnd = keyStart + nonShared.value
    const valueEnd = keyEnd + valueLen.value

    if (shared.value > prevKey.length || valueEnd > entriesEnd) {
      break
    }

    const key = shared.value === 0
      ? block.subarray(keyStart, keyEnd)
      : Buffer.concat([prevKey.subarray(0, shared.value), block.subarray(keyStart, keyEnd)])
    const value = block.subarray(keyEnd, valueEnd)

    prevKey = key
    pos = valueEnd
    onEntry(key, value)
  }
}

function readTableEntries(table: Buffer, visit: EntryVisitor): void {
  if (table.length < LEVELDB_TABLE_FOOTER_SIZE) {
    return
  }

  const magic = table.readBigUInt64LE(table.length - 8)
  if (magic !== LEVELDB_TABLE_MAGIC) {
    return
  }

  const footerStart = table.length - LEVELDB_TABLE_FOOTER_SIZE
  const metaHandle = readBlockHandle(table, footerStart)
  if (!metaHandle) {
    return
  }

  const indexHandle = readBlockHandle(table, metaHandle.next)
  if (!indexHandle) {
    return
  }

  const indexBlock = readTableBlock(table, indexHandle.offset, indexHandle.size)
  if (!indexBlock) {
    return
  }

  iterateBlockEntries(indexBlock, (_indexKey, handleBytes) => {
    const dataHandle = readBlockHandle(handleBytes, 0)
    if (!dataHandle) {
      return
    }

    const dataBlock = readTableBlock(table, dataHandle.offset, dataHandle.size)
    if (!dataBlock) {
      return
    }

    iterateBlockEntries(dataBlock, (internalKey, value) => {
      if (internalKey.length < 8) {
        return
      }

      const trailer = internalKey.readBigUInt64LE(internalKey.length - 8)
      const valueType = Number(trailer & 0xffn)
      const sequence = trailer >> 8n
      const userKey = internalKey.subarray(0, internalKey.length - 8)
      visit(userKey, sequence, valueType, value)
    })
  })
}

function readWriteLogEntries(logData: Buffer, visit: EntryVisitor): void {
  const empty = Buffer.alloc(0)

  for (const record of readLevelDbLogRecords(logData)) {
    if (record.length < 12) {
      break
    }

    const baseSeq = record.readBigUInt64LE(0)
    const count = record.readUInt32LE(8)
    let pos = 12
    const staged: Array<{ key: Buffer; sequence: bigint; valueType: 0 | 1; value: Buffer }> = []
    let valid = true

    // Validate and stage the ENTIRE WriteBatch before applying ANY put or tombstone.
    for (let i = 0; i < count; i++) {
      if (pos >= record.length) {
        valid = false
        break
      }

      const valueType = record[pos++]!
      const key = readLengthPrefixed(record, pos)
      if (!key) {
        valid = false
        break
      }
      pos = key.next

      if (valueType === 1) {
        const value = readLengthPrefixed(record, pos)
        if (!value) {
          valid = false
          break
        }
        pos = value.next
        staged.push({ key: key.value, sequence: baseSeq + BigInt(i), valueType: 1, value: value.value })
      } else if (valueType === 0) {
        staged.push({ key: key.value, sequence: baseSeq + BigInt(i), valueType: 0, value: empty })
      } else {
        valid = false
        break
      }
    }

    if (!valid || staged.length !== count || pos !== record.length) {
      break
    }

    for (const op of staged) {
      visit(op.key, op.sequence, op.valueType, op.value)
    }
  }
}

/** Decode a Chromium Blink LocalStorage string (0x01 = 8-bit Latin-1, 0x00 = UTF-16LE). */
function decodeChromiumString(raw: Buffer): string | undefined {
  if (raw.length === 0 || raw.length > MAX_RAW_VALUE_BYTES) {
    return undefined
  }

  const format = raw[0]!
  const payload = raw.subarray(1)

  if (format === 1) {
    return payload.toString('latin1')
  }

  if (format === 0) {
    if (payload.length % 2 !== 0) {
      return undefined
    }

    return payload.toString('utf16le')
  }

  return undefined
}

/** Parse Chromium `LocalStorageAreaWriteMetaData` / `AccessMetaData` protobuf field 1 timestamp -> Unix ms. */
function decodeChromiumMetaTimestampMs(raw: Buffer): number {
  let pos = 0

  while (pos < raw.length) {
    const tag = readVarint32(raw, pos)
    if (!tag) {
      break
    }
    pos = tag.next
    const fieldNumber = tag.value >>> 3
    const wireType = tag.value & 0x07

    if (wireType === 0) {
      const val = readVarint64(raw, pos)
      if (!val) {break}
      pos = val.next
      if (fieldNumber === 1) {
        const ts = val.value
        if (ts > CHROMIUM_WINDOWS_EPOCH_US) {
          return Number((ts - CHROMIUM_WINDOWS_EPOCH_US) / 1000n)
        }
        if (ts > 1_000_000_000_000_000n) {
          return Number(ts / 1000n)
        }

        return Number(ts)
      }
    } else if (wireType === 1) {
      pos += 8
    } else if (wireType === 2) {
      const len = readVarint32(raw, pos)
      if (!len) {break}
      pos = len.next + len.value
    } else if (wireType === 5) {
      pos += 4
    } else {
      break
    }
  }

  return 0
}

function validateJsonObjectCandidate(raw: Buffer): string | undefined {
  const decoded = decodeChromiumString(raw)
  if (!decoded) {
    return undefined
  }

  if (Buffer.byteLength(decoded, 'utf8') > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return undefined
  }

  try {
    const parsed: unknown = JSON.parse(decoded)

    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? decoded : undefined
  } catch {
    return undefined
  }
}

type MatchedKey =
  | { kind: 'meta'; origin: string }
  | { kind: 'metaAccess'; origin: string }
  | { kind: 'value'; origin: string; storageKey: string }

function matchChromiumKey(userKey: Buffer): MatchedKey | undefined {
  if (userKey.length < 16) {
    return undefined
  }

  const first = userKey[0]!

  if (first === 0x5f) {
    // '_' + origin + '\x00' + format + key
    const sep = userKey.indexOf(0x00, 1)
    if (sep <= 1 || sep + 2 > userKey.length) {
      return undefined
    }

    const origin = userKey.subarray(1, sep).toString('ascii')
    if (!isLoopbackWorkOrigin(origin)) {
      return undefined
    }

    const storageKey = decodeChromiumString(userKey.subarray(sep + 1))
    if (!storageKey || !ALLOWED_KEYS.has(storageKey)) {
      return undefined
    }

    return { kind: 'value', origin, storageKey }
  }

  if (first === 0x4d) {
    // 'META:' or 'METAACCESS:'
    const text = userKey.toString('ascii')
    if (text.startsWith('META:')) {
      const origin = text.slice('META:'.length)

      return isLoopbackWorkOrigin(origin) ? { kind: 'meta', origin } : undefined
    }
    if (text.startsWith('METAACCESS:')) {
      const origin = text.slice('METAACCESS:'.length)

      return isLoopbackWorkOrigin(origin) ? { kind: 'metaAccess', origin } : undefined
    }
  }

  return undefined
}

interface SequencedEntry {
  sequence: bigint
  deleted: boolean
  value: Buffer
}

function fileNumberOf(name: string): number | undefined {
  const match = /^(\d+)\.(?:ldb|sst|log)$/u.exec(name)

  return match ? Number(match[1]) : undefined
}

/**
 * Copy a Chromium `Local Storage/leveldb` directory to a temporary folder (excluding `LOCK`),
 * read it completely offline without touching the live DB or navigating any origin, and return
 * validated non-credential view-state candidates ordered newest-origin-first.
 */
export function readChromiumLoopbackViewState(levelDbDir: string): WorkViewStateCandidate[] {
  if (!existsSync(levelDbDir)) {
    return []
  }

  const copyDir = mkdtempSync(join(tmpdir(), 'atum-work-ls-'))

  try {
    let entries: string[]
    try {
      entries = readdirSync(levelDbDir)
    } catch {
      return []
    }

    for (const name of entries) {
      if (name === 'LOCK' || name.startsWith('.')) {
        continue
      }

      const source = join(levelDbDir, name)
      try {
        if (!statSync(source).isFile()) {
          continue
        }
        copyFileSync(source, join(copyDir, name))
      } catch {
        // A file rotated away mid-copy is skipped; remaining live files are still readable.
      }
    }

    const manifest = parseManifest(copyDir)
    const copiedFiles = readdirSync(copyDir)

    const latest = new Map<string, SequencedEntry>()
    const recordEntry: EntryVisitor = (userKey, sequence, valueType, value) => {
      const matched = matchChromiumKey(userKey)
      if (!matched) {
        return
      }

      const mapKey = matched.kind === 'value'
        ? `v:${matched.origin}\0${matched.storageKey}`
        : `${matched.kind === 'meta' ? 'm' : 'a'}:${matched.origin}`

      const prev = latest.get(mapKey)
      if (prev && prev.sequence > sequence) {
        return
      }

      // Copy value buffer so source file buffers can be released immediately.
      latest.set(mapKey, {
        sequence,
        deleted: valueType === 0,
        value: valueType === 0 ? Buffer.alloc(0) : Buffer.from(value)
      })
    }

    const tableFiles: { name: string; num: number }[] = []
    const logFiles: { name: string; num: number }[] = []

    for (const name of copiedFiles) {
      const num = fileNumberOf(name)
      if (num === undefined) {
        continue
      }

      if (name.endsWith('.ldb') || name.endsWith('.sst')) {
        if (!manifest || manifest.liveTableNumbers.has(num)) {
          tableFiles.push({ name, num })
        }
      } else if (name.endsWith('.log')) {
        if (!manifest || num >= manifest.minLogNumber || (manifest.prevLogNumber > 0 && num === manifest.prevLogNumber)) {
          logFiles.push({ name, num })
        }
      }
    }

    tableFiles.sort((a, b) => a.num - b.num)
    logFiles.sort((a, b) => a.num - b.num)

    for (const { name } of tableFiles) {
      try {
        readTableEntries(readFileSync(join(copyDir, name)), recordEntry)
      } catch {
        // Ignore a corrupted table file and keep reading the rest.
      }
    }

    for (const { name } of logFiles) {
      try {
        readWriteLogEntries(readFileSync(join(copyDir, name)), recordEntry)
      } catch {
        // Ignore a truncated or corrupted WAL file and keep reading the rest.
      }
    }

    const byOrigin = new Map<string, {
      lastModifiedMs: number
      lastAccessedMs: number
      rightPanelState?: string
      presentationSlideState?: string
    }>()

    const ensureOrigin = (origin: string) => {
      let bucket = byOrigin.get(origin)
      if (!bucket) {
        bucket = { lastModifiedMs: 0, lastAccessedMs: 0 }
        byOrigin.set(origin, bucket)
      }

      return bucket
    }

    for (const [mapKey, entry] of latest) {
      if (entry.deleted) {
        continue
      }

      if (mapKey.startsWith('m:')) {
        const origin = mapKey.slice(2)
        ensureOrigin(origin).lastModifiedMs = decodeChromiumMetaTimestampMs(entry.value)
      } else if (mapKey.startsWith('a:')) {
        const origin = mapKey.slice(2)
        ensureOrigin(origin).lastAccessedMs = decodeChromiumMetaTimestampMs(entry.value)
      } else if (mapKey.startsWith('v:')) {
        const rest = mapKey.slice(2)
        const sep = rest.indexOf('\0')
        const origin = rest.slice(0, sep)
        const storageKey = rest.slice(sep + 1)
        const validated = validateJsonObjectCandidate(entry.value)
        if (!validated) {
          continue
        }

        const bucket = ensureOrigin(origin)
        if (storageKey === WORK_VIEW_STATE_KEYS.rightPanel) {
          bucket.rightPanelState = validated
        } else if (storageKey === WORK_VIEW_STATE_KEYS.presentationSlide) {
          bucket.presentationSlideState = validated
        }
      }
    }

    const candidates: WorkViewStateCandidate[] = []

    for (const [origin, bucket] of byOrigin) {
      let { rightPanelState, presentationSlideState } = bucket

      if (!rightPanelState && !presentationSlideState) {
        continue
      }

      // Enforce the <= 1 MiB combined cap per candidate cleanly.
      const totalBytes = (rightPanelState ? Buffer.byteLength(rightPanelState, 'utf8') : 0) +
        (presentationSlideState ? Buffer.byteLength(presentationSlideState, 'utf8') : 0)

      if (totalBytes > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
        if (rightPanelState && Buffer.byteLength(rightPanelState, 'utf8') <= WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
          presentationSlideState = undefined
        } else if (presentationSlideState && Buffer.byteLength(presentationSlideState, 'utf8') <= WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
          rightPanelState = undefined
        } else {
          continue
        }
      }

      candidates.push({
        origin,
        lastModifiedMs: bucket.lastModifiedMs || bucket.lastAccessedMs,
        ...(rightPanelState ? { rightPanelState } : {}),
        ...(presentationSlideState ? { presentationSlideState } : {})
      })
    }

    candidates.sort((a, b) => {
      if (b.lastModifiedMs !== a.lastModifiedMs) {
        return b.lastModifiedMs - a.lastModifiedMs
      }

      return Number(b.origin.split(':').at(-1)) - Number(a.origin.split(':').at(-1))
    })

    return candidates.slice(0, WORK_VIEW_STATE_MAX_CANDIDATES)
  } finally {
    rmSync(copyDir, { recursive: true, force: true })
  }
}
