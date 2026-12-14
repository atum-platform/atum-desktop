import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from 'react'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import {
  isValidGuestAssistantId,
  isValidGuestHumanMxid,
  isValidGuestIntroMessage,
  isValidGuestMonthlyMicroUsd,
  isValidGuestRoomId,
  type MatrixGuestContact,
  type MatrixGuestIntroBridge,
  type MatrixGuestIntroErrorCode,
  type MatrixGuestIntroRequest,
  type MatrixGuestIntroResult,
  type MatrixGuestListErrorCode,
  type MatrixGuestListResult,
  type MatrixGuestSetRequest,
  type MatrixGuestSetResult
} from '../../shared/matrix-guest-intro'

import { $matrixHandleDirectoryEnabled, $matrixHandles, matrixHandleAccount } from './person-handles'
import {
  isTransientReadError,
  listReadFailure,
  TRANSIENT_READ_RETRY_DELAYS_MS,
  TRANSIENT_REVALIDATE_DEBOUNCE_MS
} from './transient-retry'

/**
 * MSG-SLICE-4: account-generation-fenced renderer store for Friend's Bot warm outbound
 * intros and guest contact management.
 *
 * Guarantees:
 * - Explicit `idle | loading | ready | disabled | error` states (zero error-as-empty).
 * - Explicit `idle | submitting | succeeded | error` mutation states with optional
 *   `retryAfterSeconds` on 429 and explicit `invite_denied` / `room_audience_invalid`.
 * - Wiped synchronously on account switch, device change, or sign-out; late responses
 *   from prior generations are discarded.
 */

export type GuestListState =
  | { status: 'idle' }
  | { status: 'loading'; contacts?: readonly MatrixGuestContact[] }
  | { status: 'ready'; contacts: readonly MatrixGuestContact[] }
  | { status: 'disabled' }
  | {
      status: 'error'
      code: MatrixGuestListErrorCode
      retryAfterSeconds?: number
      contacts?: readonly MatrixGuestContact[]
    }

export type GuestIntroMutationState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'succeeded'; contact: MatrixGuestContact; room: string; introEventId: string }
  | { status: 'error'; code: MatrixGuestIntroErrorCode; retryAfterSeconds?: number }

export type GuestUpdateMutationState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'succeeded'; contact: MatrixGuestContact }
  | { status: 'error'; code: MatrixGuestListErrorCode; retryAfterSeconds?: number }

export interface AssistantGuestSlice {
  list: GuestListState
  intro: GuestIntroMutationState
  updatingByKey: Readonly<Record<string, GuestUpdateMutationState>>
}

export interface MatrixGuestIntroStoreState {
  owner: string
  deviceId: string
  generation: number
  byAssistant: Readonly<Record<string, AssistantGuestSlice>>
}

const EMPTY_SLICE: AssistantGuestSlice = {
  list: { status: 'idle' },
  intro: { status: 'idle' },
  updatingByKey: {}
}

let generationCounter = 0
let handleGenerationSeen = matrixHandleAccount().generation
let bridgeOverride: MatrixGuestIntroBridge | undefined
const inFlightLists = new Map<string, Promise<MatrixGuestListResult>>()
const inFlightIntros = new Set<string>()
const inFlightUpdates = new Set<string>()

function defaultBridge(): MatrixGuestIntroBridge | undefined {
  if (bridgeOverride) {
    return bridgeOverride
  }

  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.guestIntro
  } catch {
    return undefined
  }
}

export const $matrixGuestIntro = atom<MatrixGuestIntroStoreState>({
  owner: matrixHandleAccount().owner,
  deviceId: '',
  generation: generationCounter,
  byAssistant: {}
})

function resetStore(owner: string, deviceId: string, handleGeneration: number): number {
  generationCounter += 1
  handleGenerationSeen = handleGeneration
  inFlightLists.clear()
  inFlightIntros.clear()
  inFlightUpdates.clear()
  $matrixGuestIntro.set({
    owner,
    deviceId,
    generation: generationCounter,
    byAssistant: {}
  })

  return generationCounter
}

function syncWithHandleAccount(): MatrixGuestIntroStoreState {
  const account = matrixHandleAccount()

  if (handleGenerationSeen !== account.generation) {
    resetStore(account.owner, '', account.generation)
  }

  return $matrixGuestIntro.get()
}

$matrixHandles.listen(() => {
  void syncWithHandleAccount()
})

$matrixHandleDirectoryEnabled.listen(enabled => {
  if (!enabled) {
    const account = matrixHandleAccount()
    const current = $matrixGuestIntro.get()
    resetStore(account.owner, current.deviceId, account.generation)
  }
})

/** Binds the guest-intro store to the signed-in account (`userId` + `deviceId`). */
export function bindMatrixGuestIntroOwner(identity: MatrixIdentity | null | undefined): number {
  const current = syncWithHandleAccount()
  const nextOwner = identity?.userId ?? ''
  const nextDeviceId = identity?.deviceId ?? ''

  if (current.owner !== nextOwner || current.deviceId !== nextDeviceId) {
    return resetStore(nextOwner, nextDeviceId, matrixHandleAccount().generation)
  }

  return current.generation
}

function sliceFor(state: MatrixGuestIntroStoreState, assistantId: string): AssistantGuestSlice {
  return Object.hasOwn(state.byAssistant, assistantId) ? state.byAssistant[assistantId] : EMPTY_SLICE
}

function updateSlice(
  generation: number,
  assistantId: string,
  updater: (slice: AssistantGuestSlice) => AssistantGuestSlice
): void {
  const current = $matrixGuestIntro.get()

  if (current.generation !== generation) {
    return
  }

  const prev = sliceFor(current, assistantId)

  $matrixGuestIntro.set({
    ...current,
    byAssistant: {
      ...current.byAssistant,
      [assistantId]: updater(prev)
    }
  })
}

function upsertGuestContact(
  contacts: readonly MatrixGuestContact[] | undefined,
  next: MatrixGuestContact
): readonly MatrixGuestContact[] {
  const existing = contacts ?? []
  const filtered = existing.filter(item => item.id !== next.id && item.mxid !== next.mxid)

  return [...filtered, next].sort((a, b) => a.mxid.localeCompare(b.mxid))
}

function identityForState(state: MatrixGuestIntroStoreState): MatrixIdentity | undefined {
  return state.owner && state.deviceId ? { userId: state.owner, deviceId: state.deviceId } : undefined
}

/** Loads `GET /api/matrix/v1/agents/[assistantId]/guests` with explicit loading/ready/disabled/error states. */
export async function loadMatrixGuestContacts(
  assistantId: string,
  bridge?: MatrixGuestIntroBridge
): Promise<MatrixGuestListResult> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()

  if (!isValidGuestAssistantId(assistantId)) {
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
  const identity = identityForState(state)
  const prevSlice = sliceFor(state, assistantId)

  const prevContacts =
    prevSlice.list.status === 'ready' || prevSlice.list.status === 'loading' || prevSlice.list.status === 'error'
      ? prevSlice.list.contacts
      : undefined

  updateSlice(generation, assistantId, slice => ({
    ...slice,
    list: { status: 'loading', ...(prevContacts ? { contacts: prevContacts } : {}) }
  }))

  const pending = resolvedBridge
    .list(assistantId, identity)
    .then(result => {
      if ($matrixGuestIntro.get().generation !== generation) {
        return result
      }

      if (result.ok) {
        updateSlice(generation, assistantId, slice => ({
          ...slice,
          list: { status: 'ready', contacts: result.contacts }
        }))
      } else if (result.code === 'disabled') {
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
            ...(prevContacts ? { contacts: prevContacts } : {})
          }
        }))
      }

      return result
    })
    .catch((error: unknown): MatrixGuestListResult => {
      const code = listReadFailure(error)
      const fallback: MatrixGuestListResult = { ok: false, code }

      if ($matrixGuestIntro.get().generation === generation) {
        updateSlice(generation, assistantId, slice => ({
          ...slice,
          list: code === 'disabled' ? { status: 'disabled' } : {
            status: 'error',
            code,
            ...(prevContacts ? { contacts: prevContacts } : {})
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

/** Sends a warm outbound intro (`POST .../guests/intro`) with client validation and idempotent retry safety. */
export async function sendMatrixGuestIntro(
  input: MatrixGuestIntroRequest,
  bridge?: MatrixGuestIntroBridge
): Promise<MatrixGuestIntroResult> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()
  const generation = state.generation

  if (!state.owner) {
    return { ok: false, code: 'authentication' }
  }

  if (
    !isValidGuestAssistantId(input.assistantId) ||
    !isValidGuestHumanMxid(input.mxid, { ownerMxid: state.owner }) ||
    !isValidGuestMonthlyMicroUsd(input.monthlyMicroUsd) ||
    !isValidGuestIntroMessage(input.introMessage)
  ) {
    if (isValidGuestAssistantId(input.assistantId)) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        intro: { status: 'error', code: 'invalid' }
      }))
    }

    return { ok: false, code: 'invalid' }
  }

  if (!resolvedBridge) {
    updateSlice(generation, input.assistantId, slice => ({
      ...slice,
      intro: { status: 'error', code: 'unavailable' }
    }))

    return { ok: false, code: 'unavailable' }
  }

  const lockKey = `${generation}:${input.assistantId}`

  if (inFlightIntros.has(lockKey)) {
    return { ok: false, code: 'unavailable' }
  }

  inFlightIntros.add(lockKey)
  updateSlice(generation, input.assistantId, slice => ({
    ...slice,
    intro: { status: 'submitting' }
  }))

  const identity = identityForState(state)

  try {
    const result = await resolvedBridge.send(
      {
        assistantId: input.assistantId,
        mxid: input.mxid,
        monthlyMicroUsd: input.monthlyMicroUsd,
        introMessage: input.introMessage.trim()
      },
      identity
    )

    if ($matrixGuestIntro.get().generation !== generation) {
      return result
    }

    if (result.ok) {
      updateSlice(generation, input.assistantId, slice => {
        const existingContacts =
          slice.list.status === 'ready' || slice.list.status === 'loading' || slice.list.status === 'error'
            ? slice.list.contacts
            : undefined

        return {
          ...slice,
          list: {
            status: 'ready',
            contacts: upsertGuestContact(existingContacts, result.contact)
          },
          intro: {
            status: 'succeeded',
            contact: result.contact,
            room: result.room,
            introEventId: result.introEventId
          }
        }
      })
    } else {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        ...(result.code === 'disabled' ? { list: { status: 'disabled' as const } } : {}),
        intro: {
          status: 'error',
          code: result.code,
          ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
        }
      }))
    }

    return result
  } catch {
    if ($matrixGuestIntro.get().generation === generation) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        intro: { status: 'error', code: 'unavailable' }
      }))
    }

    return { ok: false, code: 'unavailable' }
  } finally {
    inFlightIntros.delete(lockKey)
  }
}

/** Updates an existing guest contact (`enabled` toggle or monthly cap) via `POST .../guests`. */
export async function updateMatrixGuestContact(
  input: MatrixGuestSetRequest,
  bridge?: MatrixGuestIntroBridge
): Promise<MatrixGuestSetResult> {
  const state = syncWithHandleAccount()
  const resolvedBridge = bridge ?? defaultBridge()
  const generation = state.generation

  if (!state.owner) {
    return { ok: false, code: 'authentication' }
  }

  if (
    !isValidGuestAssistantId(input.assistantId) ||
    !isValidGuestHumanMxid(input.mxid, { ownerMxid: state.owner }) ||
    !isValidGuestRoomId(input.room) ||
    typeof input.enabled !== 'boolean' ||
    !isValidGuestMonthlyMicroUsd(input.monthlyMicroUsd)
  ) {
    return { ok: false, code: 'invalid' }
  }

  if (!resolvedBridge) {
    return { ok: false, code: 'unavailable' }
  }

  const updateKey = input.mxid
  const lockKey = `${generation}:${input.assistantId}:${updateKey}`

  if (inFlightUpdates.has(lockKey)) {
    return { ok: false, code: 'unavailable' }
  }

  inFlightUpdates.add(lockKey)
  updateSlice(generation, input.assistantId, slice => ({
    ...slice,
    updatingByKey: {
      ...slice.updatingByKey,
      [updateKey]: { status: 'submitting' }
    }
  }))

  const identity = identityForState(state)

  try {
    const result = await resolvedBridge.set(input, identity)

    if ($matrixGuestIntro.get().generation !== generation) {
      return result
    }

    if (result.ok) {
      updateSlice(generation, input.assistantId, slice => {
        const existingContacts =
          slice.list.status === 'ready' || slice.list.status === 'loading' || slice.list.status === 'error'
            ? slice.list.contacts
            : undefined

        return {
          ...slice,
          list: {
            status: 'ready',
            contacts: upsertGuestContact(existingContacts, result.contact)
          },
          updatingByKey: {
            ...slice.updatingByKey,
            [updateKey]: { status: 'succeeded', contact: result.contact }
          }
        }
      })
    } else {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        ...(result.code === 'disabled' ? { list: { status: 'disabled' as const } } : {}),
        updatingByKey: {
          ...slice.updatingByKey,
          [updateKey]: {
            status: 'error',
            code: result.code,
            ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
          }
        }
      }))
    }

    return result
  } catch {
    if ($matrixGuestIntro.get().generation === generation) {
      updateSlice(generation, input.assistantId, slice => ({
        ...slice,
        updatingByKey: {
          ...slice.updatingByKey,
          [updateKey]: { status: 'error', code: 'unavailable' }
        }
      }))
    }

    return { ok: false, code: 'unavailable' }
  } finally {
    inFlightUpdates.delete(lockKey)
  }
}

/** Resets transient intro submission state (e.g. when reopening the dialog). */
export function resetMatrixGuestIntroState(assistantId: string): void {
  const current = syncWithHandleAccount()

  if (!isValidGuestAssistantId(assistantId)) {
    return
  }

  updateSlice(current.generation, assistantId, slice => ({
    ...slice,
    intro: { status: 'idle' }
  }))
}

export interface UseMatrixGuestIntroResult {
  list: GuestListState
  contacts: readonly MatrixGuestContact[]
  isEmpty: boolean
  intro: GuestIntroMutationState
  updatingByKey: Readonly<Record<string, GuestUpdateMutationState>>
  reload(): Promise<MatrixGuestListResult>
  sendIntro(
    input: Omit<MatrixGuestIntroRequest, 'assistantId'>
  ): Promise<MatrixGuestIntroResult>
  updateGuest(
    input: Omit<MatrixGuestSetRequest, 'assistantId'>
  ): Promise<MatrixGuestSetResult>
  resetIntroState(): void
}

/**
 * React hook for `AssistantCard` Guest Intro row & dialog.
 * Binds owner generation, loads contacts once when idle, and exposes explicit
 * loading / empty / disabled / error / submitting states and actions.
 */
export function useMatrixGuestIntro(
  snapshot: Pick<MatrixSnapshot, 'identity' | 'state'> & Partial<Pick<MatrixSnapshot, 'domainEnabled'>>,
  assistantId: string | undefined,
  bridge?: MatrixGuestIntroBridge
): UseMatrixGuestIntroResult {
  const storeState = useStore($matrixGuestIntro)
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''
  const domainEnabled = snapshot.domainEnabled !== false
  // An inline bridge object can change on every store render. Only a new card or
  // generation starts a new retry budget. Use the latest bridge for each read.
  const autoLoad = useEffectEvent((id: string) => loadMatrixGuestContacts(id, bridge))
  const retryStepRef = useRef(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastRevalidateAtRef = useRef(0)

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== undefined) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = undefined
    }
  }, [])

  useEffect(() => {
    if (snapshot.identity) {
      bindMatrixGuestIntroOwner(snapshot.identity)
    } else if (snapshot.state === 'signed_out') {
      bindMatrixGuestIntroOwner(null)
    }
  }, [ownerDeviceId, ownerUserId, snapshot.identity, snapshot.state])

  const ownerBound = Boolean(
    assistantId &&
    ownerUserId &&
    domainEnabled &&
    storeState.owner === ownerUserId &&
    storeState.deviceId === ownerDeviceId
  )

  const slice = useMemo<AssistantGuestSlice>(() => {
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

  // Load on mount / card reopen / assistant or owner generation switch (including cached transient error).
  useEffect(() => {
    clearRetryTimer()
    retryStepRef.current = 0
    lastRevalidateAtRef.current = 0

    if (!ownerBound || !assistantId) {
      return
    }

    const currentList = sliceFor($matrixGuestIntro.get(), assistantId).list

    if (
      currentList.status === 'idle' ||
      (currentList.status === 'error' && isTransientReadError(currentList.code))
    ) {
      void autoLoad(assistantId)
    }
  }, [assistantId, clearRetryTimer, ownerBound, storeState.generation])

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

      const current = $matrixGuestIntro.get()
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
      const current = $matrixGuestIntro.get()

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

  const contacts = useMemo<readonly MatrixGuestContact[]>(() => {
    if (slice.list.status === 'ready') {
      return slice.list.contacts
    }

    if ((slice.list.status === 'loading' || slice.list.status === 'error') && slice.list.contacts) {
      return slice.list.contacts
    }

    return []
  }, [slice.list])

  const isEmpty = slice.list.status === 'ready' && slice.list.contacts.length === 0

  const reload = useCallback((): Promise<MatrixGuestListResult> => {
    if (!assistantId) {
      return Promise.resolve({ ok: false, code: 'invalid' })
    }

    clearRetryTimer()
    retryStepRef.current = 0

    return loadMatrixGuestContacts(assistantId, bridge)
  }, [assistantId, bridge, clearRetryTimer])

  const sendIntro = useCallback(
    (input: Omit<MatrixGuestIntroRequest, 'assistantId'>): Promise<MatrixGuestIntroResult> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      return sendMatrixGuestIntro({ ...input, assistantId }, bridge)
    },
    [assistantId, bridge]
  )

  const updateGuest = useCallback(
    (input: Omit<MatrixGuestSetRequest, 'assistantId'>): Promise<MatrixGuestSetResult> => {
      if (!assistantId) {
        return Promise.resolve({ ok: false, code: 'invalid' })
      }

      return updateMatrixGuestContact({ ...input, assistantId }, bridge)
    },
    [assistantId, bridge]
  )

  const resetIntroState = useCallback(() => {
    if (assistantId) {
      resetMatrixGuestIntroState(assistantId)
    }
  }, [assistantId])

  return {
    list: slice.list,
    contacts,
    isEmpty,
    intro: slice.intro,
    updatingByKey: slice.updatingByKey,
    reload,
    sendIntro,
    updateGuest,
    resetIntroState
  }
}

/** Test seam: wipes store state, in-flight locks, and optional bridge override. */
export function resetMatrixGuestIntroStoreForTest(options?: {
  bridge?: MatrixGuestIntroBridge
}): void {
  bridgeOverride = options?.bridge
  resetStore('', '', matrixHandleAccount().generation)
}
