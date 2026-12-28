import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { ChatMemoryBridgeIdentity, ChatMemoryRoom } from '../../shared/matrix-chat-memory'

import type {
  ChatMemoryCheckOutcome,
  ChatMemoryComposerHold,
  ChatMemoryHeldSend,
  ChatMemorySendIntent
} from './chat-memory-hooks'
import type { ChatMemoryRoomView, ChatMemoryStore } from './chat-memory-store'

export type { ChatMemoryCheckOutcome, ChatMemoryComposerHold, ChatMemoryHeldSend, ChatMemorySendIntent }

interface LoadedChatMemoryHooks {
  store: ChatMemoryStore
  useAccount: (identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined, store?: ChatMemoryStore) => void
  useSendGuard: (roomId: string, store?: ChatMemoryStore) => {
    view: ChatMemoryRoomView
    composerHold: ChatMemoryComposerHold | null
    heldNow: () => boolean
    requiresCheck: () => boolean
    check: (chosen?: ChatMemorySendIntent) => Promise<ChatMemoryCheckOutcome>
    held: ChatMemoryHeldSend | null
    take: (expected: ChatMemoryHeldSend) => boolean
    dismiss: () => void
    isCurrent: () => boolean
  }
}

let loaded: LoadedChatMemoryHooks | null = null
let loading: Promise<LoadedChatMemoryHooks | null> | null = null
const listeners = new Set<() => void>()

export function registerChatMemoryHooksRuntime(runtime: LoadedChatMemoryHooks): void {
  loaded = runtime

  for (const listener of listeners) {
    listener()
  }
}

export function chatMemoryBridgeAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.atumMatrix?.chatMemory)
  } catch {
    return false
  }
}

function loadChatMemoryHooks(): Promise<LoadedChatMemoryHooks | null> {
  if (loaded) {
    return Promise.resolve(loaded)
  }

  if (!loading) {
    loading = import('./chat-memory-hooks')
      .then(() => loaded)
      .catch(() => null)
      .finally(() => {
        loading = null
      })
  }

  return loading
}

function useLoadedChatMemoryHooks(): LoadedChatMemoryHooks | null {
  const [runtime, setRuntime] = useState<LoadedChatMemoryHooks | null>(() => loaded)
  const available = chatMemoryBridgeAvailable()

  useEffect(() => {
    if (loaded) {
      if (runtime !== loaded) {
        setRuntime(loaded)
      }

      return
    }

    if (!available) {
      return
    }

    const sync = () => setRuntime(loaded)
    listeners.add(sync)
    void loadChatMemoryHooks()

    return () => {
      listeners.delete(sync)
    }
  }, [available, runtime])

  return runtime ?? loaded
}

function emptyRoomView(roomId: string): ChatMemoryRoomView {
  return {
    accountKey: '',
    roomId,
    room: null,
    displayState: 'off',
    showProtectedBadge: false,
    composerHeld: false,
    statusUnknown: false,
    inFlightToggle: null,
    pendingRetry: null,
    authorizingSend: false,
    lastError: null,
    lastConflictRoom: null,
    lastUpdatedAtMs: null
  }
}

export function useChatMemoryAccount(identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined): void {
  const runtime = useLoadedChatMemoryHooks()
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''

  useLayoutEffect(() => {
    if (!runtime) {
      return
    }

    runtime.store.bindAccount(userId && deviceId ? { userId, deviceId } : null)
  }, [deviceId, runtime, userId])
}

function composerHoldOf(view: ChatMemoryRoomView): ChatMemoryComposerHold | null {
  if (view.inFlightToggle) { return view.inFlightToggle.targetExcluded ? 'turning_on' : 'turning_off' }
  if (view.authorizingSend) { return 'checking' }
  if (view.statusUnknown || !view.room) { return null }

  return view.room.state === 'excluded' && view.room.enforcement === 'applying' && view.room.capability.enforced && view.room.eligible ? 'turning_on' : null
}

export function useChatMemorySendGuard(roomId: string) {
  const runtime = useLoadedChatMemoryHooks()
  const store = runtime?.store ?? null
  const [, setVersion] = useState(0)

  useEffect(() => {
    if (!store) {
      return
    }

    return store.$state.listen(() => setVersion(value => value + 1))
  }, [store])

  const roomView = store ? store.getRoomView(roomId) : emptyRoomView(roomId)
  const accountKey = roomView.accountKey
  const [held, setHeld] = useState<ChatMemoryHeldSend | null>(null)
  const currentHold = useRef<ChatMemoryHeldSend | null>(null)
  const dismiss = useCallback(() => { currentHold.current = null; setHeld(null) }, [])
  useLayoutEffect(dismiss, [accountKey, dismiss, roomId])

  const currentRef = useRef({ roomId, accountKey })
  currentRef.current = { roomId, accountKey }

  const isCurrent = useCallback(
    () =>
      currentRef.current.roomId === roomId &&
      currentRef.current.accountKey === accountKey &&
      (!store || store.getState().accountKey === accountKey),
    [accountKey, roomId, store]
  )

  const composerHold = composerHoldOf(roomView)
  const heldNow = useCallback(
    () => (store ? composerHoldOf(store.getRoomView(roomId)) !== null : false),
    [roomId, store]
  )
  const hasActiveHold = () =>
    Boolean(currentHold.current && currentHold.current.roomId === roomId && currentHold.current.accountKey === accountKey)
  const take = (expected: ChatMemoryHeldSend) => {
    if (!isCurrent() || currentHold.current !== expected || heldNow()) { return false }
    dismiss()

    return true
  }
  const requiresCheck = () =>
    Boolean(hasActiveHold() || store?.needsProtectedSendGate(roomId))

  const check = async (chosen?: ChatMemorySendIntent): Promise<ChatMemoryCheckOutcome> => {
    if (!isCurrent()) { return 'stale' }
    if (hasActiveHold() || heldNow()) { return 'hold' }
    if (chosen?.kind === 'unprotected' || (!chosen && !requiresCheck())) { return 'release' }
    const activeStore = store ?? (await loadChatMemoryHooks())?.store ?? null
    if (!activeStore || !isCurrent()) { return activeStore ? 'stale' : 'release' }
    const room: ChatMemoryRoom | null = activeStore.getRoomView(roomId).room
    const intendedGeneration = chosen?.intendedGeneration ?? (room?.state === 'excluded' ? room.generation : undefined)
    const decision = await activeStore.authorizeProtectedSend({ roomId, intendedGeneration })
    if (!isCurrent()) { return 'stale' }
    if (decision.decision === 'release') { setHeld(null); return 'release' }
    if (decision.reason === 'account_changed' || decision.reason === 'invalid_room') { return 'stale' }
    const reason = decision.reason === 'missing_intended_generation'
      ? (activeStore.getRoomView(roomId).displayState === 'refused' ? 'capability_lost' : 'unknown')
      : decision.reason
    const next: ChatMemoryHeldSend = {
      roomId,
      accountKey: activeStore.getState().accountKey,
      reason,
      intendedGeneration: decision.intendedGeneration,
      freshRoom: decision.freshRoom,
      ...(decision.ineligibleReason ? { ineligibleReason: decision.ineligibleReason } : {})
    }
    currentHold.current = next
    setHeld(next)

    return 'hold'
  }

  return {
    view: roomView,
    composerHold,
    heldNow,
    requiresCheck,
    check,
    held: held && held.roomId === roomId && held.accountKey === accountKey ? held : null,
    take,
    dismiss,
    isCurrent
  }
}
