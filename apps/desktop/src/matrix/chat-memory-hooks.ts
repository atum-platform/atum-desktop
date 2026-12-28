import { atom } from 'nanostores'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { ChatMemoryBridgeIdentity, ChatMemoryIneligibleReason, ChatMemoryRoom } from '../../shared/matrix-chat-memory'

import { registerChatMemoryHooksRuntime } from './chat-memory-lazy'
import {
  type ChatMemoryRoomView,
  type ChatMemoryStore,
  createChatMemoryStore,
  type ProtectedSendHoldReason,
  useChatMemoryProtectedSendGate,
  useChatMemoryRoom
} from './chat-memory-store'
import { startVisibleInterval } from './visible-interval'

export const chatMemoryStore: ChatMemoryStore = createChatMemoryStore()
export const CHAT_MEMORY_SETTLE_POLL_MS = 3_000

export function chatMemoryBridgeAvailable(): boolean {
  try { return typeof window !== 'undefined' && Boolean(window.atumMatrix?.chatMemory) } catch { return false }
}

export function useChatMemoryAccount(
  identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined,
  store: ChatMemoryStore = chatMemoryStore
) {
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''
  useLayoutEffect(() => { store.bindAccount(userId && deviceId ? { userId, deviceId } : null) }, [deviceId, store, userId])
}

export type ChatMemoryDialogView = 'details' | 'info' | 'turnOff' | 'turnOn'
export const $chatMemoryDialogRequest = atom<{ roomId: string; view: ChatMemoryDialogView; serial: number } | null>(null)
let dialogRequestSerial = 0

export const requestChatMemoryDialog = (roomId: string, view: ChatMemoryDialogView) => {
  $chatMemoryDialogRequest.set({ roomId, view, serial: ++dialogRequestSerial })
}
export const resetChatMemoryDialogRequest = () => { $chatMemoryDialogRequest.set(null) }

const settling = (view: ChatMemoryRoomView) => Boolean(
  view.room && !view.inFlightToggle && !view.statusUnknown &&
  (view.room.state === 'resuming' || (view.room.state === 'excluded' && view.room.enforcement === 'applying') || view.room.knowledgeBase === 'reconciling')
)

export function useChatMemoryRoomSync(roomId: string, enabled: boolean, store: ChatMemoryStore = chatMemoryStore): ChatMemoryRoomView {
  const view = useChatMemoryRoom(store, roomId)
  const { accountKey, room } = view
  const active = enabled && Boolean(accountKey) && chatMemoryBridgeAvailable()
  const polling = active && settling(view)
  useEffect(() => { if (active) { void store.refreshRoom(roomId) } }, [accountKey, active, roomId, store])
  useEffect(() => {
    if (!polling) { return }

    let inFlight = false
    let disposed = false

    const poll = () => {
      if (disposed || inFlight || (typeof document !== 'undefined' && document.hidden)) {
        return
      }

      inFlight = true
      void Promise.resolve(store.refreshRoom(roomId))
        .catch(() => {})
        .finally(() => {
          inFlight = false
        })
    }

    const stop = startVisibleInterval(poll, CHAT_MEMORY_SETTLE_POLL_MS)

    return () => {
      disposed = true
      stop()
    }
  }, [polling, roomId, store, room?.generation, room?.state, room?.enforcement, room?.knowledgeBase])

  return view
}

export const chatMemoryControlVisible = (view: ChatMemoryRoomView) =>
  Boolean(view.room || view.inFlightToggle || view.pendingRetry) || view.displayState === 'refused' || view.displayState === 'ineligible'

export type ChatMemorySendIntent = { kind: 'protected'; intendedGeneration: number } | { kind: 'unprotected' }
export interface ChatMemoryHeldSend {
  readonly roomId: string
  readonly accountKey: string
  readonly reason: ProtectedSendHoldReason
  readonly intendedGeneration: number | null
  readonly freshRoom: ChatMemoryRoom | null
  readonly ineligibleReason?: ChatMemoryIneligibleReason
}
export type ChatMemoryComposerHold = 'checking' | 'turning_off' | 'turning_on'
export type ChatMemoryCheckOutcome = 'hold' | 'release' | 'stale'

function composerHoldOf(view: ChatMemoryRoomView): ChatMemoryComposerHold | null {
  if (view.inFlightToggle) { return view.inFlightToggle.targetExcluded ? 'turning_on' : 'turning_off' }
  if (view.authorizingSend) { return 'checking' }
  if (view.statusUnknown || !view.room) { return null }

  return view.room.state === 'excluded' && view.room.enforcement === 'applying' && view.room.capability.enforced && view.room.eligible ? 'turning_on' : null
}

export function useChatMemorySendGuard(roomId: string, store: ChatMemoryStore = chatMemoryStore) {
  const gate = useChatMemoryProtectedSendGate(store, roomId)
  const { accountKey } = gate.room
  const [held, setHeld] = useState<ChatMemoryHeldSend | null>(null)
  const currentHold = useRef<ChatMemoryHeldSend | null>(null)
  const dismiss = useCallback(() => { currentHold.current = null; setHeld(null) }, [])
  useLayoutEffect(dismiss, [accountKey, dismiss, roomId])

  const composerHold = composerHoldOf(gate.room)
  const heldNow = useCallback(() => composerHoldOf(store.getRoomView(roomId)) !== null, [roomId, store])
  const take = (expected: ChatMemoryHeldSend) => {
    if (!gate.isCurrent() || currentHold.current !== expected || heldNow()) { return false }
    dismiss()

    return true
  }
  const hasActiveHold = () =>
    Boolean(currentHold.current && currentHold.current.roomId === roomId && currentHold.current.accountKey === accountKey)
  const requiresCheck = () => Boolean(hasActiveHold() || gate.needsGate || store.needsProtectedSendGate(roomId))

  const check = async (chosen?: ChatMemorySendIntent): Promise<ChatMemoryCheckOutcome> => {
    if (!gate.isCurrent()) { return 'stale' }
    if (hasActiveHold() || heldNow()) { return 'hold' }
    if (chosen?.kind === 'unprotected' || (!chosen && !requiresCheck())) { return 'release' }
    const room = gate.room.room
    const intendedGeneration = chosen?.intendedGeneration ?? (room?.state === 'excluded' ? room.generation : undefined)
    const decision = await gate.authorize({ intendedGeneration })
    if (!gate.isCurrent()) { return 'stale' }
    if (decision.decision === 'release') { setHeld(null); return 'release' }
    if (decision.reason === 'account_changed' || decision.reason === 'invalid_room') { return 'stale' }
    const reason = decision.reason === 'missing_intended_generation'
      ? (store.getRoomView(roomId).displayState === 'refused' ? 'capability_lost' : 'unknown')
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
    view: gate.room,
    composerHold,
    heldNow,
    requiresCheck,
    check,
    held: held && held.roomId === roomId && held.accountKey === accountKey ? held : null,
    take,
    dismiss,
    isCurrent: gate.isCurrent
  }
}

export type ChatMemorySendGuard = ReturnType<typeof useChatMemorySendGuard>

registerChatMemoryHooksRuntime({
  store: chatMemoryStore,
  useAccount: useChatMemoryAccount,
  useSendGuard: useChatMemorySendGuard
})
