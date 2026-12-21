import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  APPLE_MAC_OPS,
  APPLE_MAC_PARAMS,
  APPLE_MAC_PINNED_SHA256,
  APPLE_MAC_SETTINGS_URLS,
  APPLE_MAC_SOURCES,
  APPLE_MAC_STATUSES,
  APPLE_MAC_TAINT_BANNER,
  buildReceiptMetadata,
  canonicalArgsDigest,
  frameAppleMacResult,
  mapLocalFailure,
  quoteAppleMacText,
  truncateUtf8ToCap,
  validateCalendarSpan
} from './contract'
import {
  evaluateBodyBounds,
  evaluateGate,
  evaluateOd2,
  evaluateRecordedWrite,
  evaluateRelease,
  evaluateSettingsUrl,
  evaluateWaiterOutcome,
  type GateFacts,
  type Od2Facts,
  type RecordedWriteFacts,
  type ReleaseFacts,
  type WaiterOutcomeFacts
} from './gate'
import { evaluateLedgerBegin, type LedgerBeginFacts } from './ledger'
import {
  parseStrictAppleMacJson,
  validateAppleMacRequest,
  validateAppleMacResponse,
  validateContractMessage,
  validateReceiptMetadata,
  validateStateMachineSequence
} from './validator'

const SNAPSHOT_DIR = path.resolve(__dirname, '../../../../contracts/apple-mac-v1')
const SPEC_DIR = process.env.ATUM_APPLE_MAC_SPEC_DIR
  ? path.resolve(process.env.ATUM_APPLE_MAC_SPEC_DIR)
  : null

interface FixtureEntry {
  readonly file: string
  readonly message?: string
  readonly machine?: 'write_effect' | 'mac_request_waiter'
  readonly expect: 'accept' | 'reject'
  readonly violation?: string
}

describe('atum.apple-mac/1 contract snapshot & primitives', () => {
  it('matches pinned contract snapshot and closed vocabularies', () => {
    const pinned = readFileSync(path.join(SNAPSHOT_DIR, 'PINNED-SHA256'), 'utf8').trim()
    expect(pinned).toBe(APPLE_MAC_PINNED_SHA256)
    expect(createHash('sha256').update(readFileSync(path.join(SNAPSHOT_DIR, 'contract.json'))).digest('hex'))
      .toBe('c144aee49b2e071896fcf58568045dc0e1558f17324c4a172817ebbf0e1b52d7')

    const contract = JSON.parse(readFileSync(path.join(SNAPSHOT_DIR, 'contract.json'), 'utf8')) as {
      operations: Record<string, unknown>
      statuses: string[]
      settings_url_allowlist: Record<string, string>
      parameters: Record<string, number>
    }

    expect(Object.keys(contract.operations).sort()).toEqual([...APPLE_MAC_OPS].sort())
    expect(contract.statuses).toEqual([...APPLE_MAC_STATUSES])
    expect(contract.settings_url_allowlist).toEqual(APPLE_MAC_SETTINGS_URLS)
    expect(contract.parameters.body_max_bytes).toBe(APPLE_MAC_PARAMS.body_max_bytes)
    expect(contract.parameters.request_max_bytes).toBe(APPLE_MAC_PARAMS.request_max_bytes)
    expect(contract.parameters.response_max_bytes).toBe(APPLE_MAC_PARAMS.response_max_bytes)
  })

  it('enforces strict JSON parsing, calendar spans, UTF-8 scalar truncation, and failure mapping', () => {
    expect(() => parseStrictAppleMacJson('{"a":1,"a":2}')).toThrow()
    expect(() => parseStrictAppleMacJson('{"a":1.5}')).toThrow()
    expect(() => parseStrictAppleMacJson('\uFEFF{"a":1}')).toThrow()
    expect(parseStrictAppleMacJson('{"a":1}')).toEqual({ a: 1 })

    // Calendar span bounds + invalid calendar dates (Feb 30)
    expect(validateCalendarSpan('calendar.events', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z').valid).toBe(false)
    expect(validateCalendarSpan('calendar.create', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z').valid).toBe(true)
    expect(validateCalendarSpan('calendar.events', '2026-02-30T00:00:00Z', '2026-03-01T00:00:00Z').valid).toBe(false)
    expect(validateCalendarSpan('calendar.events', '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z').valid).toBe(true)
    expect(validateCalendarSpan('calendar.events', '2026-12-01T00:00:00Z', '2027-01-01T00:00:01Z').valid).toBe(false)

    // Multi-byte UTF-8 scalar boundary truncation (3-byte CJK chars: 10,923 * 3 = 32,769 > 32,768 -> 10,922 * 3 = 32,766)
    const cjkOver = 'あ'.repeat(10_923)
    const capped = truncateUtf8ToCap(cjkOver)
    expect(capped.truncated).toBe(true)
    expect(capped.body_bytes).toBe(32_766)
    expect(Buffer.byteLength(capped.text, 'utf8')).toBe(capped.body_bytes)
    expect(Buffer.byteLength(capped.text, 'utf8')).toBeLessThanOrEqual(32_768)

    // Local failure mapping + post-dispatch write uncertainty override
    expect(mapLocalFailure('permission_denied')).toBe('needs_permission')
    expect(mapLocalFailure('locked_note')).toBe('unavailable')
    expect(mapLocalFailure('stale_revision')).toBe('conflict')
    expect(mapLocalFailure('timeout', { hungJxaRead: true })).toBe('app_unavailable')
    expect(mapLocalFailure('permission_denied', { dispatchedWrite: true })).toBe('outcome_unknown')
  })

  it('enforces P0-1 zero-Apple-bytes receipt.metadata and OD-2 taint framing', () => {
    const receipt = buildReceiptMetadata({
      op: 'notes.read',
      source: 'notes',
      device_id: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c01',
      status: 'ok',
      transport: 'device_hub',
      id: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c02',
      effect_id: 'not-a-uuid-should-be-omitted',
      count: 1,
      bytes: 512,
      duration_ms: 42
    })

    expect(receipt.effect_id).toBeUndefined()
    expect(validateReceiptMetadata(receipt).ok).toBe(true)

    const quoted = quoteAppleMacText('line1\r\nline2\u2028line3')
    expect(quoted).toBe(`${APPLE_MAC_TAINT_BANNER}\n> line1\n> line2\n> line3`)

    const framed = frameAppleMacResult('mail.read', {
      subject: 'Hello',
      body: 'Body text',
      to: ['hello@example.com'],
      body_bytes: 9
    })
    expect(framed.subject.startsWith(APPLE_MAC_TAINT_BANNER)).toBe(true)
    expect(framed.to[0]!.startsWith(APPLE_MAC_TAINT_BANNER)).toBe(true)
    expect(framed.body_bytes).toBe(9)

    // status is never framed
    const statusRaw = { calendar: 'ready', mac_awake: true, screen_locked: false }
    expect(frameAppleMacResult('status', statusRaw)).toEqual(statusRaw)
  })

  it('rejects forbidden keys at any depth across wire directions', () => {
    const baseReq = {
      v: 1,
      id: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c01',
      op: 'calendar.events',
      args: { start: '2026-12-22T00:00:00Z', end: '2026-12-23T00:00:00Z' },
      owner_turn_id: '$turn1',
      expires_at: 1_797_818_465_000
    }
    expect(validateAppleMacRequest(baseReq).ok).toBe(true)

    const withScript = {
      ...baseReq,
      args: { ...baseReq.args, jxa: 'Application("Notes")' }
    }
    const reqCheck = validateAppleMacRequest(withScript)
    expect(reqCheck.ok).toBe(false)
    if (reqCheck.ok === false) {
      expect(reqCheck.violations.some(v => v.category === 'forbidden_field')).toBe(true)
    }

    const withContactNote = {
      v: 1,
      id: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c01',
      status: 'ok',
      result: {
        contacts: [{ name: 'Alex', phones: [], emails: [], note: 'private note' }],
        more: false
      }
    }
    const respCheck = validateAppleMacResponse(withContactNote)
    expect(respCheck.ok).toBe(false)
    if (respCheck.ok === false) {
      expect(respCheck.violations.some(v => v.category === 'forbidden_field')).toBe(true)
    }

    expect(canonicalArgsDigest({ b: 2, a: 1 })).toBe(canonicalArgsDigest({ a: 1, b: 2 }))
    for (const source of APPLE_MAC_SOURCES) {
      expect(evaluateSettingsUrl(source, APPLE_MAC_SETTINGS_URLS[source])).toBe('allow')
      expect(evaluateSettingsUrl(source, 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles')).toBe('reject')
    }
  })

  it.runIf(Boolean(SPEC_DIR))('verifies all 418 frozen spec fixtures when ATUM_APPLE_MAC_SPEC_DIR is provided', () => {
    const specContract = JSON.parse(readFileSync(path.join(SPEC_DIR!, 'contract.json'), 'utf8')) as {
      fixtures: FixtureEntry[]
      pack_files: string[]
    }

    const digest = createHash('sha256')

    for (const file of specContract.pack_files) {
      const data = readFileSync(path.join(SPEC_DIR!, file))
      const nameSize = Buffer.alloc(4)
      const dataSize = Buffer.alloc(8)
      nameSize.writeUInt32BE(Buffer.byteLength(file))
      dataSize.writeBigUInt64BE(BigInt(data.length))
      digest.update(nameSize).update(file).update(dataSize).update(data)
    }

    expect(digest.digest('hex')).toBe(APPLE_MAC_PINNED_SHA256)
    expect(readFileSync(path.join(SPEC_DIR!, 'contract.json'))).toEqual(readFileSync(path.join(SNAPSHOT_DIR, 'contract.json')))
    expect(specContract.fixtures.length).toBe(418)

    let checked = 0

    for (const entry of specContract.fixtures) {
      const fullPath = path.join(SPEC_DIR!, entry.file)
      const body = parseStrictAppleMacJson(readFileSync(fullPath))

      if (entry.message) {
        const violations = validateContractMessage(entry.message, body)

        if (entry.expect === 'accept') {
          expect(violations, `${entry.file} (${entry.message}) should accept`).toEqual([])
          verifyDecisionVector(entry.message, body as Record<string, unknown>, entry.file)
        } else {
          expect(violations.length, `${entry.file} (${entry.message}) should reject`).toBeGreaterThan(0)

          if (entry.violation) {
            expect(
              violations.some(v => v.category === entry.violation),
              `${entry.file} expected violation ${entry.violation}, got ${JSON.stringify(violations)}`
            ).toBe(true)
          }
        }

        checked += 1
      } else if (entry.machine) {
        const violations = validateStateMachineSequence(entry.machine, body)

        if (entry.expect === 'accept') {
          expect(violations, `${entry.file} (${entry.machine}) should accept`).toEqual([])
        } else {
          expect(violations.length, `${entry.file} (${entry.machine}) should reject`).toBeGreaterThan(0)
        }

        checked += 1
      }
    }

    expect(checked).toBe(418)
  })
})

function verifyDecisionVector(message: string, body: Record<string, unknown>, file: string): void {
  switch (message) {
    case 'vector.taint-framing': {
      const dirty = body.status === 'ok' && body.op !== 'status'
      expect(body.marks_turn_dirty, file).toBe(dirty)
      expect(body.framing_banner, file).toBe(dirty ? APPLE_MAC_TAINT_BANNER : null)
      break
    }

    case 'vector.success': {
      expect(validateAppleMacRequest(body.request).ok, file).toBe(true)
      expect(validateAppleMacResponse(body.response).ok, file).toBe(true)
      break
    }

    case 'vector.gate': {
      const result = evaluateGate(body.facts as GateFacts)
      expect(result.verdict, file).toBe(body.verdict)

      if (result.verdict === 'respond') {
        expect(result.status, file).toBe(body.status)

        if (result.status === 'needs_permission') {
          expect(result.settings_url, file).toBe(body.settings_url)
        }
      }

      break
    }

    case 'vector.release': {
      const result = evaluateRelease(body.facts as ReleaseFacts)
      expect(result.verdict, file).toBe(body.verdict)

      if (result.verdict === 'refuse') {
        expect(result.status, file).toBe(body.status)

        if (result.status === 'needs_permission') {
          expect(result.settings_url, file).toBe(body.settings_url)
        }
      }

      break
    }

    case 'vector.ledger-begin': {
      expect(evaluateLedgerBegin(body.facts as LedgerBeginFacts), file).toBe(body.begin)
      break
    }

    case 'vector.recorded-write': {
      expect(evaluateRecordedWrite(body.facts as RecordedWriteFacts), file).toBe(body.status)
      break
    }

    case 'vector.od2': {
      const result = evaluateOd2(body.facts as Od2Facts)
      expect(result.decision, file).toBe(body.decision)

      if (result.decision === 'confirm_required') {
        expect(result.reason, file).toBe(body.reason)
      }

      break
    }

    case 'vector.settings-url': {
      const actual = evaluateSettingsUrl(body.source as (typeof APPLE_MAC_SOURCES)[number], body.settings_url)
      expect(actual === 'allow', file).toBe(body.allowed)
      break
    }

    case 'vector.calendar-span': {
      const res = validateCalendarSpan(
        body.op as 'calendar.events' | 'calendar.create' | 'calendar.update',
        body.start,
        body.end
      )
      expect(res.valid, file).toBe(body.parses)
      break
    }

    case 'vector.body-bounds': {
      const res = evaluateBodyBounds(
        body.op as 'notes.read' | 'mail.read' | 'notes.create' | 'notes.append' | 'mail.create_draft',
        body.utf8_bytes as number
      )
      expect(res.outcome, file).toBe(body.outcome)

      if ('truncated' in res) {
        expect(res.truncated, file).toBe(body.truncated)
      }

      break
    }

    case 'vector.waiter-outcome': {
      expect(evaluateWaiterOutcome(body.facts as WaiterOutcomeFacts), file).toBe(body.status)
      break
    }

    default:
      break
  }
}
