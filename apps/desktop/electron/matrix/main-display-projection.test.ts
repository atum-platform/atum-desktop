import { describe, expect, it } from 'vitest'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import {
  applyDisplayDecisionToSnapshot,
  carryDisconnectedDisplay,
  composeUiSnapshot,
  extractMainControlFacts,
  isAdmittedOrdinaryPersonalRoom,
  isMatrixMainControlFacts,
  MATRIX_DISPLAY_PORT_MAX_PAYLOAD_BYTES,
  measureJsonUtf8Bytes,
  parseDisplayPortSdkMessage,
  parseDisplayPortUiMessage
} from '../../shared/matrix-display-port'
import { createMatrixSnapshotEncoder } from '../../shared/matrix-snapshot-lanes'

import { buildMatrixDisplayDecision, buildMatrixUiControlState } from './main-display-projection'

const owner = { userId: '@owner:test', deviceId: 'DEV1' }

const personalRoom: MatrixRoom = {
  id: '!personal:test',
  name: 'Alice',
  membership: 'join',
  encrypted: true,
  direct: true,
  preview: { kind: 'text', own: false, text: 'Secret personal preview', sender: 'Alice', at: 100 }
}

const companyRoom: MatrixRoom = {
  id: '!company:test',
  name: 'General',
  membership: 'join',
  encrypted: false,
  roomType: 'io.atum.company.channel',
  companyChannel: { companyId: 'c1', channelId: 'ch1' }
}

const assistantRoom: MatrixRoom = {
  id: '!assistant:test',
  name: 'Atum',
  membership: 'join',
  encrypted: false,
  assistant: true,
  roomType: 'io.atum.assistant'
}

const sampleMessage: MatrixMessage = {
  id: '$m1',
  sender: '@alice:test',
  body: 'Direct timeline body that must never cross main',
  timestamp: 1000,
  own: false,
  encrypted: true,
  decryptionFailed: false,
  pending: false,
  failed: false,
  attachment: false
}

const sdkSnapshot: MatrixSnapshot = {
  state: 'ready',
  identity: owner,
  rooms: [personalRoom, companyRoom, assistantRoom],
  roomId: personalRoom.id,
  destination: { kind: 'room', roomId: personalRoom.id },
  messages: [sampleMessage],
  error: null,
  security: {
    recovery: 'idle',
    verification: {
      id: 'v1',
      userId: '@alice:test',
      deviceId: 'ALICE',
      incoming: true,
      state: 'compare',
      decimals: [1234, 5678, 9012]
    }
  }
}

describe('C4B-1 §3.4 & §3.5 split control facts, display decisions, and direct port schemas', () => {
  it('splits SDK projection into MatrixMainControlFacts with zero messages[] arrays or preview prose', () => {
    const facts = extractMainControlFacts(sdkSnapshot, 'engine-1', 7)

    expect(isMatrixMainControlFacts(facts)).toBe(true)
    expect(Object.hasOwn(facts, 'messages')).toBe(false)
    expect(JSON.stringify(facts)).not.toContain('Direct timeline body that must never cross main')
    expect(JSON.stringify(facts)).not.toContain('Secret personal preview')
    expect(facts.selectionRevision).toBe(7)
    expect(facts.rooms.map(r => r.id)).toEqual(['!personal:test', '!company:test', '!assistant:test'])

    // Rejects any payload attempting to smuggle a messages[] array over control facts.
    expect(isMatrixMainControlFacts({ ...facts, messages: [sampleMessage] })).toBe(false)
  })

  it('admits personalPaginateRoomId ONLY for joined ordinary personal rooms and strips spoofed company claims', () => {
    expect(isAdmittedOrdinaryPersonalRoom(personalRoom)).toBe(true)
    expect(isAdmittedOrdinaryPersonalRoom(companyRoom)).toBe(false)
    expect(isAdmittedOrdinaryPersonalRoom(assistantRoom)).toBe(false)
    expect(isAdmittedOrdinaryPersonalRoom({ ...personalRoom, membership: 'invite' })).toBe(false)

    // Main's companyProjection stripped unconfirmed companyChannel from !company:test.
    const strippedCompany = { ...companyRoom, companyChannel: undefined }
    const projectedSnapshot: MatrixSnapshot = {
      ...sdkSnapshot,
      rooms: [personalRoom, strippedCompany],
      messages: []
    }

    const decision = buildMatrixDisplayDecision({
      generation: 'gen-1',
      scopeKey: 'scope-1',
      decisionRevision: 3,
      selectionRevision: 7,
      rawRooms: sdkSnapshot.rooms,
      projectedSnapshot,
      clearDisplay: false,
      appBotEvidence: new Map()
    })

    expect(decision.admittedRoomIds).toEqual(['!personal:test', '!company:test'])
    expect(decision.roomOverrides['!company:test']?.stripCompanyChannel).toBe(true)
    expect(decision.personalPaginateRoomId).toBe('!personal:test')

    // Applying decision inside SDK hides unadmitted assistantRoom and strips spoofed companyChannel.
    const applied = applyDisplayDecisionToSnapshot(sdkSnapshot, decision)
    expect(applied.rooms.map(r => r.id)).toEqual(['!personal:test', '!company:test'])
    expect(applied.rooms[1]?.companyChannel).toBeUndefined()
    expect(applied.security).toBeUndefined()
    expect(applied.messages).toHaveLength(1)
  })

  it('retains a disconnected selection only for this device and filters redacted edits and departures', () => {
    const offline: MatrixSnapshot = { state: 'connecting', identity: owner, rooms: [], messages: [], roomId: null, error: null }
    const prior = { ...sdkSnapshot, messages: [{ ...sdkSnapshot.messages[0]!, edited: true, editEventId: '$edit' }] }
    expect(carryDisconnectedDisplay(prior, offline).messages).toEqual(prior.messages)
    for (const next of [
      { ...offline, redactedEventIds: ['$edit'] },
      { ...offline, departedRoomIds: [personalRoom.id] },
      { ...offline, identity: { ...owner, deviceId: 'new' } }
    ]) {
      expect(carryDisconnectedDisplay(prior, next).messages).toEqual([])
    }
  })

  it('does not promote an unverified or managed room when projection strips its raw claim', () => {
    for (const raw of [
      { ...personalRoom, companyPrivateCosClaim: true as const },
      { ...personalRoom, managedSignupRoom: true as const },
      { ...personalRoom, roomType: 'other.unknown' },
      { ...personalRoom, appGroup: { owner: '@owner:test', app: '@bot:test' } },
      { ...personalRoom, encryptionPending: true as const }
    ]) {
      const decision = buildMatrixDisplayDecision({
        generation: 'g', scopeKey: 's', decisionRevision: 1, selectionRevision: 2,
        rawRooms: [raw], projectedSnapshot: sdkSnapshot, clearDisplay: false, appBotEvidence: new Map()
      })
      expect(decision.personalPaginateRoomId).toBeNull()
    }
  })

  it('clears open-room side data as soon as the selected room is withdrawn', () => {
    const decision = buildMatrixDisplayDecision({
      generation: 'g', scopeKey: 's', decisionRevision: 1, selectionRevision: 2,
      rawRooms: sdkSnapshot.rooms, projectedSnapshot: { ...sdkSnapshot, rooms: [] },
      clearDisplay: false, appBotEvidence: new Map()
    })
    const display = applyDisplayDecisionToSnapshot({ ...sdkSnapshot, readMarkerEventId: '$private' }, decision)
    expect(display.roomId).toBeNull()
    expect(display.messages).toEqual([])
    expect(display.readMarkerEventId).toBeUndefined()
  })

  it('builds sanitized MatrixUiControlState with zero rooms/messages/secrets and composes atomically', () => {
    const controlState = buildMatrixUiControlState({
      snapshot: { ...sdkSnapshot, messages: [] },
      cachedRoster: undefined,
      displayGeneration: 'gen-1',
      scopeKey: 'scope-1',
      decisionRevision: 3,
      selectionRevision: 7,
      clearChat: false,
      personalPaginateRoomId: '!personal:test'
    })

    expect(Object.hasOwn(controlState.host, 'messages')).toBe(false)
    expect(Object.hasOwn(controlState.host, 'rooms')).toBe(false)
    expect(controlState.host.security?.verification?.decimals).toBeUndefined()

    const composed = composeUiSnapshot(controlState, sdkSnapshot)
    expect(composed.messages).toHaveLength(1)
    expect(composed.rooms).toHaveLength(3)

    // Clear chat / account mismatch never blends stale display state.
    const cleared = composeUiSnapshot({ ...controlState, clearChat: true }, sdkSnapshot)
    expect(cleared.rooms).toEqual([])
    expect(cleared.messages).toEqual([])
  })

  it('strictly parses UI -> SDK and SDK -> UI direct port messages and rejects privileged/malformed payloads', () => {
    expect(parseDisplayPortUiMessage({ kind: 'resync', generation: 'gen-1', sequence: 1 })).toEqual({
      kind: 'resync',
      generation: 'gen-1',
      sequence: 1
    })

    expect(
      parseDisplayPortUiMessage({
        kind: 'paginateTimeline',
        generation: 'gen-1',
        requestId: 'req-1',
        sequence: 2,
        roomId: '!personal:test',
        selectionRevision: 7
      })
    ).toEqual({
      kind: 'paginateTimeline',
      generation: 'gen-1',
      requestId: 'req-1',
      sequence: 2,
      roomId: '!personal:test',
      selectionRevision: 7
    })

    // Reject privileged kinds, extra fields, and invalid shapes on UI -> SDK port.
    for (const denied of [
      Object.create({ kind: 'resync', generation: 'gen-1', sequence: 1 }),
      JSON.parse('{"kind":"resync","generation":"gen-1","sequence":1,"__proto__":{}}'),
      { kind: 'send', roomId: '!r:test', body: 'hi', generation: 'gen-1', sequence: 1 },
      { kind: 'ownerRestore', key: 'secret', generation: 'gen-1', sequence: 1 },
      { kind: 'verificationRespond', id: 'v1', action: 'confirm', generation: 'gen-1', sequence: 1 },
      { kind: 'sdkConfig', generation: 'gen-1', sequence: 1 },
      { kind: 'stop', generation: 'gen-1', sequence: 1 },
      { kind: 'renewed', generation: 'gen-1', sequence: 1 },
      { kind: 'ownDevices', generation: 'gen-1', sequence: 1 },
      { kind: 'companyMentions', roomIds: ['!c:test'], generation: 'gen-1', sequence: 1 },
      {
        kind: 'paginateTimeline',
        generation: 'gen-1',
        requestId: 'req-1',
        sequence: 2,
        roomId: '!personal:test',
        selectionRevision: 7,
        extra: 'denied'
      }
    ]) {
      expect(parseDisplayPortUiMessage(denied)).toBeNull()
    }

    // SDK -> UI parser scrubs non-allowlisted fields and rejects unknown kinds.
    const encoder = createMatrixSnapshotEncoder('sdk-1')
    const parsedSdk = parseDisplayPortSdkMessage({
      kind: 'displayUpdate',
      generation: 'gen-1',
      scopeKey: 'scope-1',
      decisionRevision: 1,
      selectionRevision: 0,
      update: encoder.full(sdkSnapshot)
    })
    expect(parsedSdk?.kind).toBe('displayUpdate')
    if (parsedSdk?.kind === 'displayUpdate' && parsedSdk.update.kind === 'full') {
      expect(parsedSdk.update.snapshot.security).toBeUndefined()
    }

    expect(parseDisplayPortSdkMessage({ kind: 'sdkConfig', token: 'nope' })).toBeNull()
  })

  it('bounds display records by UTF-8 JSON bytes and refuses binary payloads and cycles', () => {
    const limit = MATRIX_DISPLAY_PORT_MAX_PAYLOAD_BYTES
    const mixed = { text: '\ud800x\udc00\u0000\n🌙', values: [undefined, true, 1e-12] }
    const size = Buffer.byteLength(JSON.stringify(mixed))
    expect(measureJsonUtf8Bytes(mixed, size)).toBe(size)
    expect(measureJsonUtf8Bytes(mixed, size - 1)).toBe(-1)
    expect(measureJsonUtf8Bytes('a'.repeat(limit - 2), limit)).toBe(limit)
    expect(measureJsonUtf8Bytes('a'.repeat(limit - 1), limit)).toBe(-1)
    const cycle: unknown[] = []
    cycle.push(cycle)
    expect(measureJsonUtf8Bytes(cycle, limit)).toBe(-1)

    // Numeric JSON keys alone take this view past 16 MiB.
    const binary = new Uint8Array(2 * 1024 * 1024)
    expect(parseDisplayPortSdkMessage({
      kind: 'displayUpdate', generation: 'gen-1', scopeKey: 'scope-1', decisionRevision: 1, selectionRevision: 0,
      update: { kind: 'full', generation: 'sdk-1', sequence: 1, snapshot: { state: 'ready', rooms: [], messages: [binary] } }
    }) === null).toBe(true)
  })
})
