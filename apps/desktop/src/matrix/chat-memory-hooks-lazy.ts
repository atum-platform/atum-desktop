import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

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
  if ($chatMemoryHooksModule.get()?.chatMemoryStore === module.chatMemoryStore) {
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
    pendingHooksLoad = import('./chat-memory-hooks').catch(error => {
      pendingHooksLoad = null
      throw error
    })
  }

  return pendingHooksLoad
}

export function prepareChatMemoryGuard() {
  return chatMemoryBridgeAvailable() && !$chatMemoryHooksModule.get() ? loadChatMemoryHooksModule() : undefined
}

export function useLazyChatMemoryAccount(identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined): void {
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''

  useLayoutEffect(() => {
    latestBoundIdentity = userId && deviceId ? { userId, deviceId } : null
    $chatMemoryHooksModule.get()?.chatMemoryStore.bindAccount(latestBoundIdentity)

    return () => {
      latestBoundIdentity = null
      $chatMemoryHooksModule.get()?.chatMemoryStore.bindAccount(null)
    }
  }, [deviceId, userId])

  useEffect(() => {
    void prepareChatMemoryGuard()?.catch(() => {})
  }, [deviceId, userId])
}

const EMPTY_ROOM_VIEW: ChatMemoryRoomView = {
  accountKey: '',
  roomId: '',
  room: null,
  displayState: 'unknown',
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

  // React requires referentially stable snapshots, including while the store is loading.
  const getSnapshot = useCallback(() => store?.getState(), [store])
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const roomView = useMemo(
    () => state && store ? store.getRoomView(roomId) : { ...EMPTY_ROOM_VIEW, roomId },
    [roomId, state, store]
  )
  const accountKey = roomView.accountKey
  const scopeGeneration = state?.scopeGeneration
  const binding = useMemo(() => ({ roomId, store, scopeGeneration }), [roomId, scopeGeneration, store])
  const currentRef = useRef<typeof binding | null>(null)

  useLayoutEffect(() => {
    currentRef.current = binding

    return () => {
      currentRef.current = null
    }
  }, [binding])

  const isCurrent = useCallback(() => currentRef.current === binding &&
    ($chatMemoryHooksModule.get()?.chatMemoryStore ?? null) === store &&
    store?.getState().scopeGeneration === scopeGeneration, [binding, scopeGeneration, store])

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

    if (!store) { return 'stale' }

    const room = roomView.room
    const intendedGeneration = chosen?.intendedGeneration ?? (room?.state === 'excluded' ? room.generation : undefined)
    const decision = await store.authorizeProtectedSend({ roomId, intendedGeneration })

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
        ? store.getRoomView(roomId).displayState === 'refused'
          ? 'capability_lost'
          : 'unknown'
        : decision.reason

    const next: ChatMemoryHeldSend = {
      roomId,
      accountKey: store.getState().accountKey,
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
