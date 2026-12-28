import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { ChatMemoryBridgeIdentity } from '../../shared/matrix-chat-memory'

import type {
  ChatMemoryCheckOutcome,
  ChatMemoryComposerHold,
  ChatMemoryHeldSend,
  ChatMemorySendIntent
} from './chat-memory-hooks'
import type { ChatMemoryRoomView, ChatMemoryStore } from './chat-memory-store'

interface ChatMemoryHooksModule {
  readonly chatMemoryStore: ChatMemoryStore
  composerHoldOf(view: ChatMemoryRoomView): ChatMemoryComposerHold | null
}

const $chatMemoryHooksModule = atom<ChatMemoryHooksModule | null>(null)
let pendingHooksLoad: Promise<ChatMemoryHooksModule> | null = null
let latestBoundIdentity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null = null

export function chatMemoryBridgeAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.atumMatrix?.chatMemory)
  } catch {
    return false
  }
}

export function registerChatMemoryHooksModule(module: ChatMemoryHooksModule): void {
  if ($chatMemoryHooksModule.get() === module) {
    return
  }

  module.chatMemoryStore.bindAccount(latestBoundIdentity)
  $chatMemoryHooksModule.set(module)
}

function loadChatMemoryHooksModule(): Promise<ChatMemoryHooksModule> {
  const existing = $chatMemoryHooksModule.get()

  if (existing) {
    return Promise.resolve(existing)
  }

  if (!pendingHooksLoad) {
    pendingHooksLoad = import('./chat-memory-hooks').then(module => {
      const loaded: ChatMemoryHooksModule = {
        chatMemoryStore: module.chatMemoryStore,
        composerHoldOf: module.composerHoldOf
      }
      registerChatMemoryHooksModule(loaded)

      return loaded
    })
  }

  return pendingHooksLoad
}

export function useLazyChatMemoryAccount(identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined): void {
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''

  useLayoutEffect(() => {
    latestBoundIdentity = userId && deviceId ? { userId, deviceId } : null
    $chatMemoryHooksModule.get()?.chatMemoryStore.bindAccount(latestBoundIdentity)
  }, [deviceId, userId])

  useEffect(() => {
    if (chatMemoryBridgeAvailable() && !$chatMemoryHooksModule.get()) {
      void loadChatMemoryHooksModule().catch(() => {})
    }
  }, [deviceId, userId])
}

const EMPTY_ROOM_VIEW: ChatMemoryRoomView = {
  accountKey: '',
  roomId: '',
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

const noopSubscribe = () => () => {}

export function useLazyChatMemorySendGuard(roomId: string) {
  const loaded = useStore($chatMemoryHooksModule)
  const store = loaded?.chatMemoryStore ?? null

  const subscribe = useCallback(
    (onStoreChange: () => void) => (store ? store.$state.listen(onStoreChange) : noopSubscribe()),
    [store]
  )

  const cachedViewRef = useRef<{ state: unknown; roomId: string; view: ChatMemoryRoomView }>({
    state: null,
    roomId: '',
    view: EMPTY_ROOM_VIEW
  })

  const getRoomViewSnapshot = useCallback((): ChatMemoryRoomView => {
    if (!store) {
      return roomId === '' ? EMPTY_ROOM_VIEW : { ...EMPTY_ROOM_VIEW, roomId }
    }

    const state = store.$state.get()
    const cached = cachedViewRef.current

    if (cached.state === state && cached.roomId === roomId) {
      return cached.view
    }

    const view = store.getRoomView(roomId)
    cachedViewRef.current = { state, roomId, view }

    return view
  }, [roomId, store])

  const roomView = useSyncExternalStore(subscribe, getRoomViewSnapshot, getRoomViewSnapshot)
  const accountKey = roomView.accountKey
  const scopeGeneration = store ? store.getState().scopeGeneration : 0

  const currentRef = useRef({ roomId, accountKey, scopeGeneration, mounted: true })
  currentRef.current.roomId = roomId
  currentRef.current.accountKey = accountKey
  currentRef.current.scopeGeneration = scopeGeneration

  useLayoutEffect(() => {
    currentRef.current.mounted = true

    return () => {
      currentRef.current.mounted = false
    }
  }, [])

  const isCurrent = useCallback(() => {
    if (!currentRef.current.mounted) {
      return false
    }

    if (!store) {
      return currentRef.current.roomId === roomId
    }

    const state = store.getState()

    return (
      currentRef.current.roomId === roomId &&
      currentRef.current.accountKey === accountKey &&
      state.accountKey === accountKey &&
      state.scopeGeneration === scopeGeneration
    )
  }, [accountKey, roomId, scopeGeneration, store])

  const [held, setHeld] = useState<ChatMemoryHeldSend | null>(null)
  const currentHold = useRef<ChatMemoryHeldSend | null>(null)
  const dismiss = useCallback(() => {
    currentHold.current = null
    setHeld(null)
  }, [])

  useLayoutEffect(dismiss, [accountKey, dismiss, roomId])

  const composerHold: ChatMemoryComposerHold | null = loaded ? loaded.composerHoldOf(roomView) : null
  const heldNow = useCallback(
    () => (loaded && store ? loaded.composerHoldOf(store.getRoomView(roomId)) !== null : false),
    [loaded, roomId, store]
  )

  const take = (expected: ChatMemoryHeldSend) => {
    if (!isCurrent() || currentHold.current !== expected || heldNow()) {
      return false
    }

    dismiss()

    return true
  }

  const hasActiveHold = () =>
    Boolean(currentHold.current && currentHold.current.roomId === roomId && currentHold.current.accountKey === accountKey)

  const needsGate = store ? store.needsProtectedSendGate(roomId) : false
  const requiresCheck = () => Boolean(hasActiveHold() || needsGate || (store ? store.needsProtectedSendGate(roomId) : false))

  const check = async (chosen?: ChatMemorySendIntent): Promise<ChatMemoryCheckOutcome> => {
    if (!isCurrent()) {
      return 'stale'
    }

    if (hasActiveHold() || heldNow()) {
      return 'hold'
    }

    if (chosen?.kind === 'unprotected' || (!chosen && !requiresCheck())) {
      return 'release'
    }

    const activeStore = store ?? (chatMemoryBridgeAvailable() ? (await loadChatMemoryHooksModule()).chatMemoryStore : null)

    if (!activeStore || !isCurrent()) {
      return activeStore ? 'stale' : 'release'
    }

    const room = roomView.room
    const intendedGeneration = chosen?.intendedGeneration ?? (room?.state === 'excluded' ? room.generation : undefined)
    const decision = await activeStore.authorizeProtectedSend({ roomId, intendedGeneration })

    if (!isCurrent()) {
      return 'stale'
    }

    if (decision.decision === 'release') {
      setHeld(null)

      return 'release'
    }

    if (decision.reason === 'account_changed' || decision.reason === 'invalid_room') {
      return 'stale'
    }

    const reason =
      decision.reason === 'missing_intended_generation'
        ? activeStore.getRoomView(roomId).displayState === 'refused'
          ? 'capability_lost'
          : 'unknown'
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

export type { ChatMemorySendIntent }
