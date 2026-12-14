import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import {
  type GroupedPeerBotRooms,
  groupPeerBotRooms,
  isValidPeerBotAssistantId,
  isValidPeerBotDailyTurns,
  isValidPeerBotHumanMxid,
  isValidPeerBotMaxDepth,
  isValidPeerBotRoomId,
  type MatrixPeerBotBridge,
  type MatrixPeerBotErrorCode,
  type MatrixPeerBotRequest,
  type MatrixPeerBotResponse,
  type MatrixPeerBotRevokeSummary,
  type MatrixPeerBotRoom,
  PEER_BOT_DAILY_TURNS_DEFAULT,
  PEER_BOT_MAX_DEPTH_DEFAULT
} from '../../shared/matrix-peer-bots'

import { agentRuntimePrincipal } from './agent-runtime-principal'
import { $matrixHandleDirectoryEnabled, $matrixHandles, matrixHandleAccount } from './person-handles'
import {
  isTransientReadError,
  listReadFailure,
  TRANSIENT_READ_RETRY_DELAYS_MS,
  TRANSIENT_REVALIDATE_DEBOUNCE_MS
} from './transient-retry'

/**
 * MSG-SLICE-5: account-generation-fenced renderer store for Cross-Owner Bot-to-Bot rooms.
 *
 * Guarantees:
 * - Explicit `idle | loading | ready | disabled | error` states (zero error-as-empty).
 * - Grouped projection: `pendingIncoming`, `pendingOutgoing`, `active`, `revoked`.
 * - Optimistic per-room/propose lock preventing double-submit races + server-confirmed refresh.
 * - Stable idempotency `requestId` helper (`usePeerBotProposalDraft`) reused across retries
 *   and rotated only when proposal inputs change or after a `200` success.
 * - Zero `peerScope` storage or display (S4); wiped synchronously on account switch / sign-out (S5).
 */

export type PeerBotListState =
  | { status: 'idle' }
  | { status: 'loading'; rooms?: readonly MatrixPeerBotRoom[]; grouped?: GroupedPeerBotRooms }
  | { status: 'ready'; rooms: readonly MatrixPeerBotRoom[]; grouped: GroupedPeerBotRooms }
  | { status: 'disabled' }
  | {
      status: 'error'
      code: MatrixPeerBotErrorCode
      retryAfterSeconds?: number
      rooms?: readonly MatrixPeerBotRoom[]
      grouped?: GroupedPeerBotRooms
    }

export type PeerBotMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; action: 'propose' | 'accept' | 'revoke' }
  | { status: 'succeeded'; room?: MatrixPeerBotRoom; revoked?: MatrixPeerBotRevokeSummary }
  | { status: 'error'; code: MatrixPeerBotErrorCode; retryAfterSeconds?: number }

export interface AssistantPeerBotsSlice {
  list: PeerBotListState
  propose: PeerBotMutationState
  roomActions: Readonly<Record<string, PeerBotMutationState>>
}

export interface MatrixPeerBotsStoreState {
  owner: string
  deviceId: string
  generation: number
  byAssistant: Readonly<Record<string, AssistantPeerBotsSlice>>
}

export interface PeerBotProposalDraft {
  peerOwnerMxid: string
  peerAgentMxid: string | null
  dailyTurns: number
  maxDepth: number
  scope: string
  requestId: string
}

const EMPTY_GROUPED: GroupedPeerBotRooms = {
  pendingIncoming: [],
  pendingOutgoing: [],
  active: [],
  revoked: []
}

const EMPTY_SLICE: AssistantPeerBotsSlice = {
  list: { status: 'idle' },
  propose: { status: 'idle' },
  roomActions: {}
}

let generationCounter = 0
let handleGenerationSeen = matrixHandleAccount().generation
let bridgeOverride: MatrixPeerBotBridge | undefined
let uuidGenerator: () => string = () => globalThis.crypto.randomUUID()

const inFlightLists = new Map<string, Promise<MatrixPeerBotResponse>>()
let rosterPrincipals: ReadonlySet<string> | undefined
let mutationEpoch = 0
const inFlightProposes = new Set<string>()
const inFlightRoomActions = new Set<string>()

function bumpMutationEpoch(): number {
  mutationEpoch += 1
  inFlightLists.clear()

  return mutationEpoch
}

function defaultBridge(): MatrixPeerBotBridge | undefined {
  if (bridgeOverride) {
    return bridgeOverride
  }

  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.peerBots
  } catch {
    return undefined
  }
}

export const $matrixPeerBots = atom<MatrixPeerBotsStoreState>({
  owner: matrixHandleAccount().owner,
  deviceId: '',
  generation: generationCounter,
  byAssistant: {}
})

function resetStore(owner: string, deviceId: string, handleGeneration: number): number {
  generationCounter += 1
  handleGenerationSeen = handleGeneration
  rosterPrincipals = undefined
  inFlightLists.clear()
  mutationEpoch = 0
  inFlightProposes.clear()
  inFlightRoomActions.clear()
  $matrixPeerBots.set({
    owner,
    deviceId,
    generation: generationCounter,
    byAssistant: {}
  })

  return generationCounter
}

function syncWithHandleAccount(): MatrixPeerBotsStoreState {
  const account = matrixHandleAccount()

  if (handleGenerationSeen !== account.generation) {
    resetStore(account.owner, '', account.generation)
  }

  return $matrixPeerBots.get()
}

$matrixHandles.listen(() => {
  void syncWithHandleAccount()
})

$matrixHandleDirectoryEnabled.listen(enabled => {
  if (!enabled) {
    const account = matrixHandleAccount()
    const current = $matrixPeerBots.get()
    resetStore(account.owner, current.deviceId, account.generation)
  }
})

/** Binds the peer-bots store to the signed-in account (`userId` + `deviceId`). */
export function bindMatrixPeerBotsOwner(identity: MatrixIdentity | null | undefined): number {
  const current = syncWithHandleAccount()
  const nextOwner = identity?.userId ?? ''
  const nextDeviceId = identity?.deviceId ?? ''

  if (current.owner !== nextOwner || current.deviceId !== nextDeviceId) {
    return resetStore(nextOwner, nextDeviceId, matrixHandleAccount().generation)
  }

  return current.generation
}

function sliceFor(state: MatrixPeerBotsStoreState, assistantId: string): AssistantPeerBotsSlice {
  return Object.hasOwn(state.byAssistant, assistantId) ? state.byAssistant[assistantId] : EMPTY_SLICE
}

function updateSlice(
  generation: number,
  assistantId: string,
  updater: (slice: AssistantPeerBotsSlice) => AssistantPeerBotsSlice
): void {
  const current = $matrixPeerBots.get()

  if (current.generation !== generation) {
    return
  }

  const prev = sliceFor(current, assistantId)

  $matrixPeerBots.set({
    ...current,
    byAssistant: {
      ...current.byAssistant,
      [assistantId]: updater(prev)
    }
  })
}

function identityForState(state: MatrixPeerBotsStoreState): MatrixIdentity | undefined {
  return state.owner && state.deviceId ? { userId: state.owner, deviceId: state.deviceId } : undefined
}

function existingRoomsOf(list: PeerBotListState): readonly MatrixPeerBotRoom[] | undefined {
  if (list.status === 'ready' || list.status === 'loading' || list.status === 'error') {
    return list.rooms
  }

  return undefined
}

function upsertPeerBotRoom(
  rooms: readonly MatrixPeerBotRoom[] | undefined,
  next: MatrixPeerBotRoom
): readonly MatrixPeerBotRoom[] {
  const existing = rooms ?? []
  const prior = existing.find(item => item.room === next.room)

  const merged: MatrixPeerBotRoom = {
    ...next,
    createdAt: next.createdAt ?? prior?.createdAt ?? null,
    activatedAt: next.activatedAt ?? prior?.activatedAt ?? null,
    revokedAt: next.revokedAt ?? prior?.revokedAt ?? null
  }

  const rest = existing.filter(item => item.room !== next.room)

  return [merged, ...rest]
}

function applyRevokedRoom(
  rooms: readonly MatrixPeerBotRoom[] | undefined,
  revoked: MatrixPeerBotRevokeSummary
): readonly MatrixPeerBotRoom[] | undefined {
  if (!rooms) {
    return undefined
  }

  return rooms.map(item =>
    item.room === revoked.room
      ? {
          ...item,
          state: 'revoked',
          myState: 'revoked',
          peerState: revoked.peerState,
          revision: revoked.revision
        }
      : item
  )
}

function pruneRoomFromList(list: PeerBotListState, roomId: string): { list: PeerBotListState; pruned: boolean } {
  const rooms = existingRoomsOf(list)

  if (!rooms || !rooms.some(item => item.room === roomId)) {
    return { list, pruned: false }
  }

  const nextRooms = rooms.filter(item => item.room !== roomId)
  const nextGrouped = groupPeerBotRooms(nextRooms)

  if (list.status === 'ready') {
    return { list: { status: 'ready', rooms: nextRooms, grouped: nextGrouped }, pruned: true }
  }

  if (list.status === 'loading') {
    return { list: { status: 'loading', rooms: nextRooms, grouped: nextGrouped }, pruned: true }
  }

  if (list.status === 'error') {
    return { list: { ...list, rooms: nextRooms, grouped: nextGrouped }, pruned: true }
  }

  return { list, pruned: false }
}

function updateSliceAndPruneSiblings(
  generation: number,
  assistantId: string,
  roomId: string,
  updater: (slice: AssistantPeerBotsSlice) => AssistantPeerBotsSlice
): string[] {
  const current = $matrixPeerBots.get()

  if (current.generation !== generation) {
    return []
  }

  const nextByAssistant: Record<string, AssistantPeerBotsSlice> = {
    ...current.byAssistant,
    [assistantId]: updater(sliceFor(current, assistantId))
  }

  const siblingsToRefresh: string[] = []

  for (const [siblingId, siblingSlice] of Object.entries(current.byAssistant)) {
    if (siblingId === assistantId) {
      continue
    }

    const { list: nextList, pruned } = pruneRoomFromList(siblingSlice.list, roomId)

    if (pruned) {
      nextByAssistant[siblingId] = {
        ...siblingSlice,
        list: nextList
      }
    }

    if (pruned || siblingSlice.list.status === 'loading') {
      siblingsToRefresh.push(siblingId)
    }
  }

  $matrixPeerBots.set({
    ...current,
    byAssistant: nextByAssistant
  })

  return siblingsToRefresh
}

function loadingSiblingIds(generation: number, excludeAssistantId: string): string[] {
  const current = $matrixPeerBots.get()

  if (current.generation !== generation) {
    return []
  }

  const ids: string[] = []

  for (const [siblingId, slice] of Object.entries(current.byAssistant)) {
    if (siblingId !== excludeAssistantId && slice.list.status === 'loading') {
      ids.push(siblingId)
    }
  }

  return ids
}

function updateSliceAndDisableSiblings(
  generation: number,
  assistantId: string,
  updater: (slice: AssistantPeerBotsSlice) => AssistantPeerBotsSlice
): void {
  const current = $matrixPeerBots.get()

  if (current.generation !== generation) {
    return
  }

  const nextByAssistant: Record<string, AssistantPeerBotsSlice> = {
    ...current.byAssistant,
    [assistantId]: updater(sliceFor(current, assistantId))
  }

  for (const [siblingId, siblingSlice] of Object.entries(current.byAssistant)) {
    if (siblingId === assistantId) {
      continue
    }

    nextByAssistant[siblingId] = {
      ...siblingSlice,
      list: { status: 'disabled' }
    }
  }

  $matrixPeerBots.set({
    ...current,
    byAssistant: nextByAssistant
  })
}

/** Loads `GET /api/matrix/v1/agents/[assistantId]/peer-bots` with explicit loading/ready/disabled/error states. */
export async function loadMatrixPeerBots(
  assistantId: string,
  bridge?: MatrixPeerBotBridge,
  options?: { preserveReadyOnError?: boolean; background?: boolean }
): Promise<MatrixPeerBotResponse> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()

  // Post-mutation refreshes also visit cached siblings that may have left the roster.
  if (!isValidPeerBotAssistantId(assistantId) || (rosterPrincipals && !rosterPrincipals.has(assistantId))) {
    return { ok: false, code: 'invalid' }
  }

  if (!state.owner || !resolvedBridge) {
    return { ok: false, code: state.owner ? 'unavailable' : 'authentication' }
  }

  const inflightKey = `${state.generation}:${assistantId}`
  const existingRequest = inFlightLists.get(inflightKey)

  if (existingRequest) {
    return existingRequest
  }

  const generation = state.generation
  const capturedMutationEpoch = mutationEpoch
  const identity = identityForState(state)
  const prevList = sliceFor(state, assistantId).list
  const prevRooms = existingRoomsOf(prevList)
  const prevGrouped = prevRooms ? groupPeerBotRooms(prevRooms) : undefined

  const keepExistingWhileLoading =
    (options?.background || options?.preserveReadyOnError) &&
    (prevList.status === 'ready' || prevList.status === 'disabled')

  if (!keepExistingWhileLoading) {
    updateSlice(generation, assistantId, slice => ({
      ...slice,
      list: {
        status: 'loading',
        ...(prevRooms ? { rooms: prevRooms, grouped: prevGrouped } : {})
      }
    }))
  }

  const pending = resolvedBridge
    .request({ action: 'list', assistantId }, identity)
    .then(result => {
      if ($matrixPeerBots.get().generation !== generation || mutationEpoch !== capturedMutationEpoch) {
        return result
      }

      if (result.ok && result.value.kind === 'list') {
        const rooms = result.value.rooms
        updateSlice(generation, assistantId, slice => ({
          ...slice,
          list: {
            status: 'ready',
            rooms,
            grouped: groupPeerBotRooms(rooms)
          }
        }))
      } else if (!result.ok) {
        if (options?.preserveReadyOnError && prevList.status === 'ready') {
          return result
        }

        if (result.code === 'disabled') {
          updateSlice(generation, assistantId, slice => ({
            ...slice,
            list: { status: 'disabled' }
          }))
        } else {
          updateSlice(generation, assistantId, slice => ({
            ...slice,
            list: {
              status: 'error',
              code: result.code,
              ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
              ...(prevRooms ? { rooms: prevRooms, grouped: prevGrouped } : {})
            }
          }))
        }
      } else {
        updateSlice(generation, assistantId, slice => ({
          ...slice,
          list: {
            status: 'error',
            code: 'unavailable',
            ...(prevRooms ? { rooms: prevRooms, grouped: prevGrouped } : {})
          }
        }))
      }

      return result
    })
    .catch((error: unknown): MatrixPeerBotResponse => {
      const code = listReadFailure(error)
      const fallback: MatrixPeerBotResponse = { ok: false, code }

      if (
        $matrixPeerBots.get().generation === generation &&
        mutationEpoch === capturedMutationEpoch &&
        !(options?.preserveReadyOnError && prevList.status === 'ready')
      ) {
        updateSlice(generation, assistantId, slice => ({
          ...slice,
          list: code === 'disabled' ? { status: 'disabled' } : {
            status: 'error',
            code,
            ...(prevRooms ? { rooms: prevRooms, grouped: prevGrouped } : {})
          }
        }))
      }

      return fallback
    })
    .finally(() => {
      if (inFlightLists.get(inflightKey) === pending) {
        inFlightLists.delete(inflightKey)
      }
    })

  inFlightLists.set(inflightKey, pending)

  return pending
}

/** Proposes a new peer-bot room (`POST .../peer-bots`) with optimistic lock and server-confirmed refresh. */
export async function proposeMatrixPeerBotRoom(
  input: Extract<MatrixPeerBotRequest, { action: 'propose' }>,
  bridge?: MatrixPeerBotBridge
): Promise<MatrixPeerBotResponse> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()
  const generation = state.generation

  if (!state.owner) {
    return { ok: false, code: 'authentication' }
  }

  if (
    !isValidPeerBotAssistantId(input.assistantId) ||
    !isValidPeerBotHumanMxid(input.peerOwnerMxid, { ownerMxid: state.owner }) ||
    (input.dailyTurns !== undefined && !isValidPeerBotDailyTurns(input.dailyTurns)) ||
    (input.maxDepth !== undefined && !isValidPeerBotMaxDepth(input.maxDepth))
  ) {
    if (isValidPeerBotAssistantId(input.assistantId)) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        propose: { status: 'error', code: 'invalid' }
      }))
    }

    return { ok: false, code: 'invalid' }
  }

  if (!resolvedBridge) {
    updateSlice(generation, input.assistantId, slice => ({
      ...slice,
      propose: { status: 'error', code: 'unavailable' }
    }))

    return { ok: false, code: 'unavailable' }
  }

  const lockKey = `${generation}:${input.assistantId}`

  if (inFlightProposes.has(lockKey)) {
    return { ok: false, code: 'conflict' }
  }

  inFlightProposes.add(lockKey)
  updateSlice(generation, input.assistantId, slice => ({
    ...slice,
    propose: { status: 'submitting', action: 'propose' }
  }))

  const identity = identityForState(state)

  try {
    const result = await resolvedBridge.request(input, identity)

    if ($matrixPeerBots.get().generation !== generation) {
      return result
    }

    if (result.ok && result.value.kind === 'propose') {
      const created = result.value.room
      bumpMutationEpoch()
      updateSlice(generation, input.assistantId, slice => {
        const nextRooms = upsertPeerBotRoom(existingRoomsOf(slice.list), created)

        return {
          ...slice,
          list: {
            status: 'ready',
            rooms: nextRooms,
            grouped: groupPeerBotRooms(nextRooms)
          },
          propose: { status: 'succeeded', room: created }
        }
      })

      void loadMatrixPeerBots(input.assistantId, resolvedBridge, { preserveReadyOnError: true })

      for (const siblingId of loadingSiblingIds(generation, input.assistantId)) {
        void loadMatrixPeerBots(siblingId, resolvedBridge, { preserveReadyOnError: true, background: true })
      }

      return result
    }

    if (!result.ok) {
      const applyError = (slice: AssistantPeerBotsSlice): AssistantPeerBotsSlice => ({
        ...slice,
        ...(result.code === 'disabled' ? { list: { status: 'disabled' as const } } : {}),
        propose: {
          status: 'error',
          code: result.code,
          ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
        }
      })

      if (result.code === 'disabled') {
        bumpMutationEpoch()
        updateSliceAndDisableSiblings(generation, input.assistantId, applyError)
      } else {
        updateSlice(generation, input.assistantId, applyError)
      }

      return result
    }

    updateSlice(generation, input.assistantId, slice => ({
      ...slice,
      propose: { status: 'error', code: 'unavailable' }
    }))

    return { ok: false, code: 'unavailable' }
  } catch {
    if ($matrixPeerBots.get().generation === generation) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        propose: { status: 'error', code: 'unavailable' }
      }))
    }

    return { ok: false, code: 'unavailable' }
  } finally {
    inFlightProposes.delete(lockKey)
  }
}

/** Accepts a pending incoming peer-bot room (`POST .../accept`) with optimistic per-room lock + refresh. */
export async function acceptMatrixPeerBotRoom(
  input: Extract<MatrixPeerBotRequest, { action: 'accept' }>,
  bridge?: MatrixPeerBotBridge
): Promise<MatrixPeerBotResponse> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()
  const generation = state.generation

  if (!state.owner) {
    return { ok: false, code: 'authentication' }
  }

  if (
    !isValidPeerBotAssistantId(input.assistantId) ||
    !isValidPeerBotRoomId(input.roomId) ||
    (input.dailyTurns !== undefined && !isValidPeerBotDailyTurns(input.dailyTurns))
  ) {
    return { ok: false, code: 'invalid' }
  }

  if (!resolvedBridge) {
    return { ok: false, code: 'unavailable' }
  }

  const lockKey = `${generation}:${input.assistantId}:${input.roomId}`

  if (inFlightRoomActions.has(lockKey)) {
    return { ok: false, code: 'conflict' }
  }

  inFlightRoomActions.add(lockKey)
  updateSlice(generation, input.assistantId, slice => ({
    ...slice,
    roomActions: {
      ...slice.roomActions,
      [input.roomId]: { status: 'submitting', action: 'accept' }
    }
  }))

  const identity = identityForState(state)

  try {
    const result = await resolvedBridge.request(input, identity)

    if ($matrixPeerBots.get().generation !== generation) {
      return result
    }

    if (result.ok && result.value.kind === 'accept') {
      const accepted = result.value.room
      bumpMutationEpoch()

      const siblingsToRefresh = updateSliceAndPruneSiblings(generation, input.assistantId, input.roomId, slice => {
        const nextRooms = upsertPeerBotRoom(existingRoomsOf(slice.list), accepted)

        return {
          ...slice,
          list: {
            status: 'ready',
            rooms: nextRooms,
            grouped: groupPeerBotRooms(nextRooms)
          },
          roomActions: {
            ...slice.roomActions,
            [input.roomId]: { status: 'succeeded', room: accepted }
          }
        }
      })

      void loadMatrixPeerBots(input.assistantId, resolvedBridge, { preserveReadyOnError: true })

      for (const siblingId of siblingsToRefresh) {
        void loadMatrixPeerBots(siblingId, resolvedBridge, { preserveReadyOnError: true, background: true })
      }

      return result
    }

    if (!result.ok) {
      const applyError = (slice: AssistantPeerBotsSlice): AssistantPeerBotsSlice => ({
        ...slice,
        ...(result.code === 'disabled' ? { list: { status: 'disabled' as const } } : {}),
        roomActions: {
          ...slice.roomActions,
          [input.roomId]: {
            status: 'error',
            code: result.code,
            ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
          }
        }
      })

      if (result.code === 'disabled') {
        bumpMutationEpoch()
        updateSliceAndDisableSiblings(generation, input.assistantId, applyError)
      } else {
        updateSlice(generation, input.assistantId, applyError)
      }

      return result
    }

    updateSlice(generation, input.assistantId, slice => ({
      ...slice,
      roomActions: {
        ...slice.roomActions,
        [input.roomId]: { status: 'error', code: 'unavailable' }
      }
    }))

    return { ok: false, code: 'unavailable' }
  } catch {
    if ($matrixPeerBots.get().generation === generation) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        roomActions: {
          ...slice.roomActions,
          [input.roomId]: { status: 'error', code: 'unavailable' }
        }
      }))
    }

    return { ok: false, code: 'unavailable' }
  } finally {
    inFlightRoomActions.delete(lockKey)
  }
}

/** Revokes a peer-bot room (`POST .../revoke`) with optimistic per-room lock + server-confirmed refresh. */
export async function revokeMatrixPeerBotRoom(
  input: Extract<MatrixPeerBotRequest, { action: 'revoke' }>,
  bridge?: MatrixPeerBotBridge
): Promise<MatrixPeerBotResponse> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()
  const generation = state.generation

  if (!state.owner) {
    return { ok: false, code: 'authentication' }
  }

  if (
    !isValidPeerBotAssistantId(input.assistantId) ||
    !isValidPeerBotRoomId(input.roomId) ||
    typeof input.leaveRoom !== 'boolean'
  ) {
    return { ok: false, code: 'invalid' }
  }

  if (!resolvedBridge) {
    return { ok: false, code: 'unavailable' }
  }

  const lockKey = `${generation}:${input.assistantId}:${input.roomId}`

  if (inFlightRoomActions.has(lockKey)) {
    return { ok: false, code: 'conflict' }
  }

  inFlightRoomActions.add(lockKey)
  updateSlice(generation, input.assistantId, slice => ({
    ...slice,
    roomActions: {
      ...slice.roomActions,
      [input.roomId]: { status: 'submitting', action: 'revoke' }
    }
  }))

  const identity = identityForState(state)

  try {
    const result = await resolvedBridge.request(input, identity)

    if ($matrixPeerBots.get().generation !== generation) {
      return result
    }

    if (result.ok && result.value.kind === 'revoke') {
      const revoked = result.value.revoked
      bumpMutationEpoch()

      const siblingsToRefresh = updateSliceAndPruneSiblings(generation, input.assistantId, input.roomId, slice => {
        const updatedRooms = applyRevokedRoom(existingRoomsOf(slice.list), revoked)

        return {
          ...slice,
          ...(updatedRooms
            ? {
                list: {
                  status: 'ready' as const,
                  rooms: updatedRooms,
                  grouped: groupPeerBotRooms(updatedRooms)
                }
              }
            : {}),
          roomActions: {
            ...slice.roomActions,
            [input.roomId]: { status: 'succeeded', revoked }
          }
        }
      })

      void loadMatrixPeerBots(input.assistantId, resolvedBridge, { preserveReadyOnError: true })

      for (const siblingId of siblingsToRefresh) {
        void loadMatrixPeerBots(siblingId, resolvedBridge, { preserveReadyOnError: true, background: true })
      }

      return result
    }

    if (!result.ok) {
      const applyError = (slice: AssistantPeerBotsSlice): AssistantPeerBotsSlice => ({
        ...slice,
        ...(result.code === 'disabled' ? { list: { status: 'disabled' as const } } : {}),
        roomActions: {
          ...slice.roomActions,
          [input.roomId]: {
            status: 'error',
            code: result.code,
            ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
          }
        }
      })

      if (result.code === 'disabled') {
        bumpMutationEpoch()
        updateSliceAndDisableSiblings(generation, input.assistantId, applyError)
      } else {
        updateSlice(generation, input.assistantId, applyError)
      }

      return result
    }

    updateSlice(generation, input.assistantId, slice => ({
      ...slice,
      roomActions: {
        ...slice.roomActions,
        [input.roomId]: { status: 'error', code: 'unavailable' }
      }
    }))

    return { ok: false, code: 'unavailable' }
  } catch {
    if ($matrixPeerBots.get().generation === generation) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        roomActions: {
          ...slice.roomActions,
          [input.roomId]: { status: 'error', code: 'unavailable' }
        }
      }))
    }

    return { ok: false, code: 'unavailable' }
  } finally {
    inFlightRoomActions.delete(lockKey)
  }
}

export function resetMatrixPeerBotProposeState(assistantId: string): void {
  const current = syncWithHandleAccount()

  if (!isValidPeerBotAssistantId(assistantId)) {
    return
  }

  updateSlice(current.generation, assistantId, slice => ({
    ...slice,
    propose: { status: 'idle' }
  }))
}

export function resetMatrixPeerBotRoomActionState(assistantId: string, roomId: string): void {
  const current = syncWithHandleAccount()

  if (!isValidPeerBotAssistantId(assistantId) || !isValidPeerBotRoomId(roomId)) {
    return
  }

  updateSlice(current.generation, assistantId, slice => {
    if (!Object.hasOwn(slice.roomActions, roomId)) {
      return slice
    }

    const next = { ...slice.roomActions }
    delete next[roomId]

    return { ...slice, roomActions: next }
  })
}

function peerBotPrincipals(snapshot: Pick<MatrixSnapshot, 'agents'>): string[] {
  return (snapshot.agents ?? []).map(agentRuntimePrincipal).filter((id): id is string => Boolean(id))
}

export function usePeerBotRoster(snapshot: Pick<MatrixSnapshot, 'identity' | 'state' | 'agents'>): string {
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''
  const idsKey = snapshot.agents && peerBotPrincipals(snapshot).join(',')

  useEffect(() => {
    if (ownerUserId) {
      bindMatrixPeerBotsOwner({ userId: ownerUserId, deviceId: ownerDeviceId })
      rosterPrincipals = idsKey === undefined ? undefined : new Set(idsKey ? idsKey.split(',') : [])
    } else if (snapshot.state === 'signed_out') {
      bindMatrixPeerBotsOwner(null)
    }
  }, [idsKey, ownerDeviceId, ownerUserId, snapshot.state])

  return idsKey ?? ''
}

// An unassigned invite can appear under multiple principals. The account cache can
// outlive a roster record, so preview and its retries must search only eligible agents.
export function findPendingPeerBotInvite(
  roomId: string | undefined,
  principals?: readonly string[],
  state = syncWithHandleAccount()
): { assistantId: string; room: MatrixPeerBotRoom } | undefined {
  if (!roomId || !state.owner) {
    return undefined
  }

  for (const assistantId of principals ?? rosterPrincipals ?? Object.keys(state.byAssistant)) {
    const rooms = existingRoomsOf(sliceFor(state, assistantId).list)

    if (!rooms) {
      continue
    }

    const match = rooms.find(
      item => item.room === roomId && item.role === 'peer' && item.state === 'pending_peer'
    )

    if (match) {
      return { assistantId, room: match }
    }
  }

  return undefined
}

/** Creates an initial peer-bot proposal draft with a fresh UUID idempotency key. */
export function createPeerBotProposalDraft(
  initial?: Partial<Omit<PeerBotProposalDraft, 'requestId'>>
): PeerBotProposalDraft {
  return {
    peerOwnerMxid: initial?.peerOwnerMxid ?? '',
    peerAgentMxid: initial?.peerAgentMxid ?? null,
    dailyTurns: initial?.dailyTurns ?? PEER_BOT_DAILY_TURNS_DEFAULT,
    maxDepth: initial?.maxDepth ?? PEER_BOT_MAX_DEPTH_DEFAULT,
    scope: initial?.scope ?? '',
    requestId: uuidGenerator()
  }
}

/**
 * Pure draft updater: rotates `requestId` ONLY when any input field changes, so retrying
 * the exact same proposal reuses the same `Idempotency-Key` and never creates duplicate rooms.
 */
export function updatePeerBotProposalDraft(
  current: PeerBotProposalDraft,
  patch: Partial<Omit<PeerBotProposalDraft, 'requestId'>>
): PeerBotProposalDraft {
  const nextPeerOwnerMxid = patch.peerOwnerMxid !== undefined ? patch.peerOwnerMxid : current.peerOwnerMxid
  const nextPeerAgentMxid = patch.peerAgentMxid !== undefined ? patch.peerAgentMxid : current.peerAgentMxid
  const nextDailyTurns = patch.dailyTurns !== undefined ? patch.dailyTurns : current.dailyTurns
  const nextMaxDepth = patch.maxDepth !== undefined ? patch.maxDepth : current.maxDepth
  const nextScope = patch.scope !== undefined ? patch.scope : current.scope

  const changed =
    nextPeerOwnerMxid !== current.peerOwnerMxid ||
    nextPeerAgentMxid !== current.peerAgentMxid ||
    nextDailyTurns !== current.dailyTurns ||
    nextMaxDepth !== current.maxDepth ||
    nextScope !== current.scope

  if (!changed) {
    return current
  }

  return {
    peerOwnerMxid: nextPeerOwnerMxid,
    peerAgentMxid: nextPeerAgentMxid,
    dailyTurns: nextDailyTurns,
    maxDepth: nextMaxDepth,
    scope: nextScope,
    requestId: uuidGenerator()
  }
}

/** Builds the exact `propose` request payload from a draft (preserving `requestId`). */
export function peerBotProposalDraftToRequest(
  assistantId: string,
  draft: PeerBotProposalDraft
): Extract<MatrixPeerBotRequest, { action: 'propose' }> {
  const trimmedScope = draft.scope.trim()

  return {
    action: 'propose',
    assistantId,
    requestId: draft.requestId,
    peerOwnerMxid: draft.peerOwnerMxid.trim(),
    ...(draft.peerAgentMxid ? { peerAgentMxid: draft.peerAgentMxid.trim() } : { peerAgentMxid: null }),
    dailyTurns: draft.dailyTurns,
    maxDepth: draft.maxDepth,
    scope: trimmedScope.length > 0 ? trimmedScope : null
  }
}

export interface UsePeerBotProposalDraftResult {
  draft: PeerBotProposalDraft
  updateDraft(patch: Partial<Omit<PeerBotProposalDraft, 'requestId'>>): void
  markSucceeded(): void
  reset(initial?: Partial<Omit<PeerBotProposalDraft, 'requestId'>>): void
  toRequest(assistantId: string): Extract<MatrixPeerBotRequest, { action: 'propose' }>
}

/**
 * React hook managing a peer-bot proposal form draft and its stable idempotency `requestId`.
 * Retrying a failed submit sends the identical `requestId`; changing any field or succeeding
 * rotates to a new UUID.
 */
export function usePeerBotProposalDraft(
  initial?: Partial<Omit<PeerBotProposalDraft, 'requestId'>>
): UsePeerBotProposalDraftResult {
  const [draft, setDraft] = useState<PeerBotProposalDraft>(() => createPeerBotProposalDraft(initial))

  const updateDraft = useCallback((patch: Partial<Omit<PeerBotProposalDraft, 'requestId'>>) => {
    setDraft(current => updatePeerBotProposalDraft(current, patch))
  }, [])

  const markSucceeded = useCallback(() => {
    setDraft(current => ({ ...current, requestId: uuidGenerator() }))
  }, [])

  const reset = useCallback((nextInitial?: Partial<Omit<PeerBotProposalDraft, 'requestId'>>) => {
    setDraft(createPeerBotProposalDraft(nextInitial))
  }, [])

  const toRequest = useCallback(
    (assistantId: string) => peerBotProposalDraftToRequest(assistantId, draft),
    [draft]
  )

  return { draft, updateDraft, markSucceeded, reset, toRequest }
}

export interface UseMatrixPeerBotsResult {
  list: PeerBotListState
  rooms: readonly MatrixPeerBotRoom[]
  grouped: GroupedPeerBotRooms
  isEmpty: boolean
  proposeState: PeerBotMutationState
  roomActions: Readonly<Record<string, PeerBotMutationState>>
  reload(options?: { background?: boolean }): Promise<MatrixPeerBotResponse>
  propose(
    input: Omit<Extract<MatrixPeerBotRequest, { action: 'propose' }>, 'action' | 'assistantId'>
  ): Promise<MatrixPeerBotResponse>
  accept(
    input: Omit<Extract<MatrixPeerBotRequest, { action: 'accept' }>, 'action' | 'assistantId'>
  ): Promise<MatrixPeerBotResponse>
  revoke(
    input: Omit<Extract<MatrixPeerBotRequest, { action: 'revoke' }>, 'action' | 'assistantId'>
  ): Promise<MatrixPeerBotResponse>
  resetProposeState(): void
  resetRoomActionState(roomId: string): void
}

/**
 * React hook for `AssistantCard` Bot-to-bot chats row & panel.
 * Binds owner generation, revalidates on mount/agent/generation change (preserving cached rows
 * without flashing blank), and exposes grouped rooms + locked mutations.
 */
export function useMatrixPeerBots(
  snapshot: Pick<MatrixSnapshot, 'identity' | 'state' | 'agents'> & Partial<Pick<MatrixSnapshot, 'domainEnabled'>>,
  assistantId: string | undefined,
  bridge?: MatrixPeerBotBridge,
  options?: { revalidateOnMount?: boolean }
): UseMatrixPeerBotsResult {
  const storeState = useStore($matrixPeerBots)
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''
  const domainEnabled = snapshot.domainEnabled !== false
  const revalidateOnMount = options?.revalidateOnMount !== false
  // An inline bridge object can change on every store render. Only a new card or
  // generation starts a new retry budget. Use the latest bridge for each read.
  const autoLoad = useEffectEvent((id: string, background = false) => loadMatrixPeerBots(id, bridge, { background }))
  const retryStepRef = useRef(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastRevalidateAtRef = useRef(0)

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== undefined) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = undefined
    }
  }, [])

  usePeerBotRoster(snapshot)

  const ownerBound = Boolean(
    assistantId &&
    ownerUserId &&
    domainEnabled &&
    storeState.owner === ownerUserId &&
    storeState.deviceId === ownerDeviceId
  )

  const slice = useMemo<AssistantPeerBotsSlice>(() => {
    if (
      !assistantId ||
      !ownerUserId ||
      storeState.owner !== ownerUserId ||
      storeState.deviceId !== ownerDeviceId
    ) {
      return EMPTY_SLICE
    }

    return sliceFor(storeState, assistantId)
  }, [assistantId, ownerDeviceId, ownerUserId, storeState])

  useEffect(() => {
    clearRetryTimer()
    retryStepRef.current = 0
    lastRevalidateAtRef.current = 0

    if (!ownerBound || !assistantId) {
      return
    }

    const currentList = sliceFor($matrixPeerBots.get(), assistantId).list

    if (revalidateOnMount) {
      if (currentList.status === 'disabled' || (currentList.status === 'error' && !isTransientReadError(currentList.code))) {
        return
      }

      void autoLoad(assistantId, true)
    } else if (
      currentList.status === 'idle' ||
      (currentList.status === 'error' && isTransientReadError(currentList.code))
    ) {
      void autoLoad(assistantId)
    }
  }, [assistantId, clearRetryTimer, ownerBound, revalidateOnMount, storeState.generation])

  // Bounded automatic backoff retry on transient errors.
  useEffect(() => {
    clearRetryTimer()

    if (!ownerBound || !assistantId) {
      return
    }

    if (slice.list.status === 'ready' || slice.list.status === 'disabled') {
      retryStepRef.current = 0

      return
    }

    if (slice.list.status !== 'error' || !isTransientReadError(slice.list.code)) {
      return
    }

    const delay = TRANSIENT_READ_RETRY_DELAYS_MS[retryStepRef.current]

    if (delay === undefined) {
      return
    }

    const expectedGeneration = storeState.generation
    const timer = setTimeout(() => {
      retryTimerRef.current = undefined

      const current = $matrixPeerBots.get()
      if (current.generation !== expectedGeneration || sliceFor(current, assistantId).list !== slice.list) {
        return
      }

      retryStepRef.current += 1
      void autoLoad(assistantId)
    }, delay)

    retryTimerRef.current = timer

    return () => {
      clearTimeout(timer)

      if (retryTimerRef.current === timer) {
        retryTimerRef.current = undefined
      }
    }
  }, [assistantId, clearRetryTimer, ownerBound, slice.list, storeState.generation])

  // Revalidate on window focus / online when currently in a transient error state.
  useEffect(() => {
    if (!ownerBound || !assistantId || typeof window === 'undefined') {
      return
    }

    const expectedGeneration = storeState.generation

    const revalidate = () => {
      const current = $matrixPeerBots.get()

      if (current.generation !== expectedGeneration) {
        return
      }

      const currentList = sliceFor(current, assistantId).list

      if (currentList.status !== 'error' || !isTransientReadError(currentList.code)) {
        return
      }

      const now = Date.now()

      if (now - lastRevalidateAtRef.current < TRANSIENT_REVALIDATE_DEBOUNCE_MS) {
        return
      }

      lastRevalidateAtRef.current = now
      clearRetryTimer()
      retryStepRef.current = 0
      void autoLoad(assistantId)
    }

    window.addEventListener('focus', revalidate)
    window.addEventListener('online', revalidate)

    return () => {
      window.removeEventListener('focus', revalidate)
      window.removeEventListener('online', revalidate)
    }
  }, [assistantId, clearRetryTimer, ownerBound, storeState.generation])

  const rooms = useMemo<readonly MatrixPeerBotRoom[]>(() => {
    return existingRoomsOf(slice.list) ?? []
  }, [slice.list])

  const grouped = useMemo<GroupedPeerBotRooms>(() => {
    if (slice.list.status === 'ready') {
      return slice.list.grouped
    }

    if ((slice.list.status === 'loading' || slice.list.status === 'error') && slice.list.grouped) {
      return slice.list.grouped
    }

    return EMPTY_GROUPED
  }, [slice.list])

  const isEmpty = slice.list.status === 'ready' && slice.list.rooms.length === 0

  const reload = useCallback(
    (reloadOptions?: { background?: boolean }): Promise<MatrixPeerBotResponse> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      clearRetryTimer()
      retryStepRef.current = 0

      return loadMatrixPeerBots(assistantId, bridge, reloadOptions)
    },
    [assistantId, bridge, clearRetryTimer]
  )

  const propose = useCallback(
    (
      input: Omit<Extract<MatrixPeerBotRequest, { action: 'propose' }>, 'action' | 'assistantId'>
    ): Promise<MatrixPeerBotResponse> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      return proposeMatrixPeerBotRoom({ action: 'propose', assistantId, ...input }, bridge)
    },
    [assistantId, bridge]
  )

  const accept = useCallback(
    (
      input: Omit<Extract<MatrixPeerBotRequest, { action: 'accept' }>, 'action' | 'assistantId'>
    ): Promise<MatrixPeerBotResponse> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      return acceptMatrixPeerBotRoom({ action: 'accept', assistantId, ...input }, bridge)
    },
    [assistantId, bridge]
  )

  const revoke = useCallback(
    (
      input: Omit<Extract<MatrixPeerBotRequest, { action: 'revoke' }>, 'action' | 'assistantId'>
    ): Promise<MatrixPeerBotResponse> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      return revokeMatrixPeerBotRoom({ action: 'revoke', assistantId, ...input }, bridge)
    },
    [assistantId, bridge]
  )

  const resetProposeState = useCallback(() => {
    if (assistantId) {
      resetMatrixPeerBotProposeState(assistantId)
    }
  }, [assistantId])

  const resetRoomActionState = useCallback(
    (roomId: string) => {
      if (assistantId) {
        resetMatrixPeerBotRoomActionState(assistantId, roomId)
      }
    },
    [assistantId]
  )

  return {
    list: slice.list,
    rooms,
    grouped,
    isEmpty,
    proposeState: slice.propose,
    roomActions: slice.roomActions,
    reload,
    propose,
    accept,
    revoke,
    resetProposeState,
    resetRoomActionState
  }
}

/** Reactive hook for Safe Invite Preview to detect a matching pending incoming peer-bot room. */
export function usePendingPeerBotInvite(
  snapshot: Pick<MatrixSnapshot, 'identity' | 'state' | 'agents' | 'domainEnabled'>,
  roomId: string | undefined
): { assistantId: string; room: MatrixPeerBotRoom } | undefined {
  const storeState = useStore($matrixPeerBots)
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''

  if (
    snapshot.state === 'signed_out' ||
    snapshot.domainEnabled === false ||
    !ownerUserId ||
    storeState.owner !== ownerUserId ||
    storeState.deviceId !== ownerDeviceId
  ) {
    return undefined
  }

  return findPendingPeerBotInvite(roomId, peerBotPrincipals(snapshot), storeState)
}

/** Test seam: wipes store state, in-flight locks, and optional bridge/UUID overrides. */
export function resetMatrixPeerBotsStoreForTest(options?: {
  bridge?: MatrixPeerBotBridge
  uuid?: () => string
}): void {
  bridgeOverride = options?.bridge
  uuidGenerator = options?.uuid ?? (() => globalThis.crypto.randomUUID())
  resetStore('', '', matrixHandleAccount().generation)
}
