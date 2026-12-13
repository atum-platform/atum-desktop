import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { AlertTriangle, Brain, Loader2 } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type {
  ChatMemoryBridgeIdentity,
  ChatMemoryIneligibleReason,
  ChatMemoryRoom
} from '../../shared/matrix-chat-memory'

import {
  type ChatMemoryCopy,
  type ChatMemoryCopyKey,
  chatMemoryErrorCopyKey,
  chatMemoryIneligibleCopyKey,
  formatChatMemoryResumedSubtitle,
  useChatMemoryCopy
} from './chat-memory-copy'
import {
  type ChatMemoryRoomView,
  type ChatMemoryStore,
  createChatMemoryStore,
  type ProtectedSendHoldReason,
  useChatMemoryProtectedSendGate,
  useChatMemoryRoom
} from './chat-memory-store'

/**
 * Desktop `C1b` surfaces for per-chat memory pause (`REQ-AGENT-INCOGNITO-01`, `atum.chat-memory/1`).
 *
 * Everything here is a thin view over the C1a store: the header status control with its details,
 * turn-on and turn-off disclosures, the composer hold while a toggle is in flight, and the §9.2
 * held-send guard. All words come from `chat-memory-copy.ts`; nothing here decides send authority
 * itself (the store's fresh single-room GET does).
 */

/** The window's one store. Account-scoped inside; bound by `useChatMemoryAccount`. */
export const chatMemoryStore: ChatMemoryStore = createChatMemoryStore()

/** Re-read cadence while the server is still settling (applying, resuming, or removing the KB copy). */
export const CHAT_MEMORY_SETTLE_POLL_MS = 3_000

/** Older hosts and tests have no bridge: then every surface here stays out of the way. */
export function chatMemoryBridgeAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.atumMatrix?.chatMemory)
  } catch {
    return false
  }
}

/** Binds the store to the signed-in account; signing out or switching accounts drops every cached room. */
export function useChatMemoryAccount(
  identity: Pick<ChatMemoryBridgeIdentity, 'deviceId' | 'userId'> | null | undefined,
  store: ChatMemoryStore = chatMemoryStore
): void {
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''

  useLayoutEffect(() => {
    store.bindAccount(userId && deviceId ? { userId, deviceId } : null)
  }, [deviceId, store, userId])
}

type ChatMemoryDialogView = 'details' | 'info' | 'turnOff' | 'turnOn'

/** A request from elsewhere in the window (the held-send guard's "Pause memory again") to open this room's dialog. */
const $chatMemoryDialogRequest = atom<{ roomId: string; view: ChatMemoryDialogView; serial: number } | null>(null)
let dialogRequestSerial = 0

export function requestChatMemoryDialog(roomId: string, view: ChatMemoryDialogView): void {
  dialogRequestSerial += 1
  $chatMemoryDialogRequest.set({ roomId, view, serial: dialogRequestSerial })
}

/** Test seam: forget any unanswered dialog request. */
export function resetChatMemoryDialogRequest(): void {
  $chatMemoryDialogRequest.set(null)
}

/** True while the server has not finished a change this device can see: keep re-reading until it settles. */
function settling(view: ChatMemoryRoomView): boolean {
  const room = view.room

  if (!room || view.inFlightToggle || view.statusUnknown) {
    return false
  }

  return room.state === 'resuming' ||
    (room.state === 'excluded' && room.enforcement === 'applying') ||
    room.knowledgeBase === 'reconciling'
}

/**
 * Reads the room's status when it opens (and after an account switch), then re-reads while it settles.
 * A missing bridge (older host) reads nothing.
 */
export function useChatMemoryRoomSync(
  roomId: string,
  enabled: boolean,
  store: ChatMemoryStore = chatMemoryStore
): ChatMemoryRoomView {
  const view = useChatMemoryRoom(store, roomId)
  const { accountKey } = view
  const active = enabled && Boolean(accountKey) && chatMemoryBridgeAvailable()
  const polling = active && settling(view)
  const room = view.room

  useEffect(() => {
    if (active) {
      void store.refreshRoom(roomId)
    }
  }, [accountKey, active, roomId, store])

  useEffect(() => {
    if (!polling) {
      return
    }

    const timer = window.setInterval(() => void store.refreshRoom(roomId), CHAT_MEMORY_SETTLE_POLL_MS)

    return () => window.clearInterval(timer)
    // Restart the cadence on every observed change so a settled room stops promptly.
  }, [polling, roomId, store, room?.generation, room?.state, room?.enforcement, room?.knowledgeBase])

  return view
}

/** Something about this room is worth saying: never for a room the server has not described (dark ship). */
export function chatMemoryControlVisible(view: ChatMemoryRoomView): boolean {
  return Boolean(view.room || view.inFlightToggle || view.pendingRetry) ||
    view.displayState === 'refused' || view.displayState === 'ineligible'
}

export type ChatMemoryPillTone = 'active' | 'progress' | 'warn'

/**
 * The header pill. The active "Memory paused" pill appears ONLY with `showProtectedBadge` (§9.2):
 * never while turning on or off, never without enforced capability, never when the status is unknown.
 * Off and ineligible rooms get a quiet icon instead of a pill.
 */
export function chatMemoryPill(
  view: ChatMemoryRoomView,
  copy: ChatMemoryCopy
): { label: string; tone: ChatMemoryPillTone } | null {
  if (view.showProtectedBadge) {
    return { label: copy.badgeActive, tone: 'active' }
  }

  switch (view.displayState) {
    case 'turning_on':
      return { label: copy.badgeTurningOn, tone: 'progress' }

    case 'turning_off':
      return { label: copy.badgeTurningOff, tone: 'progress' }

    case 'refused':
      return { label: copy.badgeNotEnforced, tone: 'warn' }

    case 'off':

    case 'ineligible':
      return null

    // `unknown`, and an `on` the badge rule did not confirm, are both honestly "unknown".
    default:
      return { label: copy.badgeStatusUnknown, tone: 'warn' }
  }
}

function ineligibleReasonOf(view: ChatMemoryRoomView): ChatMemoryIneligibleReason | undefined {
  return view.room?.ineligibleReason ?? view.lastError?.ineligibleReason
}

function stateCopy(
  view: ChatMemoryRoomView,
  copy: ChatMemoryCopy,
  formatTime: (ms: number) => string
): { title: string; subtitle: string } {
  switch (view.displayState) {
    case 'off':
      return {
        title: copy.stateOffTitle,
        subtitle: view.room?.resumedAtMs !== undefined
          ? formatChatMemoryResumedSubtitle(copy, formatTime(view.room.resumedAtMs))
          : copy.stateOffSubtitle
      }

    case 'turning_on':
      return { title: copy.stateTurningOnTitle, subtitle: copy.stateTurningOnSubtitle }

    case 'on':
      return view.showProtectedBadge
        ? { title: copy.stateOnTitle, subtitle: copy.stateOnSubtitle }
        : { title: copy.stateUnknownTitle, subtitle: copy.stateUnknownSubtitle }

    case 'turning_off':
      return { title: copy.stateTurningOffTitle, subtitle: copy.stateTurningOffSubtitle }

    case 'refused':
      return { title: copy.stateRefusedTitle, subtitle: copy.stateRefusedSubtitle }

    case 'ineligible':
      return {
        title: copy.stateIneligibleTitle,
        subtitle: copy[chatMemoryIneligibleCopyKey(ineligibleReasonOf(view))]
      }

    default:
      return { title: copy.stateUnknownTitle, subtitle: copy.stateUnknownSubtitle }
  }
}

/** The knowledge-base line: said while the copy is being removed and once it is gone; nothing for `none`. */
export function ChatMemoryKnowledgeBaseLine({ room }: { room: ChatMemoryRoom | null }) {
  const copy = useChatMemoryCopy()

  if (!room || room.knowledgeBase === 'none') {
    return null
  }

  const reconciling = room.knowledgeBase === 'reconciling'

  return (
    <p
      aria-label={reconciling ? copy.kbStatusReconcilingAccessibility : copy.kbStatusPurgedAccessibility}
      className="flex items-start gap-2 text-xs text-(--atum-ink-muted)"
      data-chat-memory-kb={room.knowledgeBase}
      role="status"
    >
      {reconciling ? <Loader2 aria-hidden className="mt-0.5 size-3.5 shrink-0 animate-spin" /> : <Brain aria-hidden className="mt-0.5 size-3.5 shrink-0" />}
      <span>
        <span className="block font-medium text-(--atum-ink)">{reconciling ? copy.kbStatusReconciling : copy.kbStatusPurged}</span>
        <span className="block">{reconciling ? copy.kbStatusReconcilingDetail : copy.kbStatusPurgedDetail}</span>
      </span>
    </p>
  )
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="grid list-disc gap-1.5 ps-5 text-sm text-(--atum-ink)">
      {items.map(item => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

function pillClass(tone: ChatMemoryPillTone): string {
  return tone === 'active'
    ? 'bg-primary/10 text-primary'
    : tone === 'warn'
      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300'
      : 'bg-muted text-muted-foreground'
}

/**
 * The chat header's memory control for an eligible personal assistant room: a pill (or a quiet icon)
 * that opens one dialog holding the status, the turn-on and turn-off disclosures and how it works.
 */
export function ChatMemoryHeaderControl({
  roomId,
  store = chatMemoryStore
}: {
  roomId: string
  store?: ChatMemoryStore
}) {
  const view = useChatMemoryRoomSync(roomId, true, store)

  return <RoomControl key={JSON.stringify([view.accountKey, roomId])} store={store} view={view} />
}

function RoomControl({ store, view }: { store: ChatMemoryStore; view: ChatMemoryRoomView }) {
  const { roomId } = view
  const copy = useChatMemoryCopy()
  const { locale } = useI18n()
  const [dialog, setDialog] = useState<ChatMemoryDialogView | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const request = useStore($chatMemoryDialogRequest)
  const hintId = useId()
  const handledRequest = useRef(request?.serial)

  useEffect(() => {
    if (request && request.serial !== handledRequest.current) {
      handledRequest.current = request.serial

      if (request.roomId === roomId) {
        setDialog(request.view)
      }
    }
  }, [request, roomId])

  const formatTime = useCallback(
    (ms: number) => {
      try {
        return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(ms)
      } catch {
        return new Date(ms).toISOString()
      }
    },
    [locale]
  )

  if (!chatMemoryBridgeAvailable() || !chatMemoryControlVisible(view)) {
    return null
  }

  const pill = chatMemoryPill(view, copy)
  const inFlight = view.inFlightToggle !== null || submitting
  const room = view.room
  const eligible = view.displayState !== 'ineligible' && room?.eligible !== false
  const canTurnOn = eligible && !inFlight && room !== null && room.state === 'included' && !view.statusUnknown
  const canTurnOff = eligible && !inFlight && room !== null && room.state === 'excluded' && !view.statusUnknown
  const state = stateCopy(view, copy, formatTime)

  const errorKey: ChatMemoryCopyKey | null = view.lastError
    ? view.lastError.code === 'ineligible'
      ? chatMemoryIneligibleCopyKey(view.lastError.ineligibleReason)
      : chatMemoryErrorCopyKey(view.lastError.code)
    : null

  const refreshable = view.statusUnknown || view.lastError?.code === 'network_unknown' || view.lastError?.code === 'unavailable'

  const toggle = async (excluded: boolean) => {
    if (inFlight) {
      return
    }

    setSubmitting(true)

    try {
      await (excluded ? store.turnOn(roomId) : store.turnOff(roomId))
    } finally {
      setSubmitting(false)
    }

    // Back to the status, which says whether it took and keeps updating until it settles.
    setDialog(current => (current === 'turnOn' || current === 'turnOff' ? 'details' : current))
  }

  const trigger = pill ? (
    <button
      aria-label={view.showProtectedBadge ? copy.badgeAccessibilityLabel : undefined}
      className={cn(
        'inline-flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        pillClass(pill.tone)
      )}
      data-chat-memory-pill={pill.tone}
      data-chat-memory-state={view.displayState}
      onClick={() => setDialog('details')}
      type="button"
    >
      {pill.tone === 'progress' ? (
        <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin" />
      ) : pill.tone === 'warn' ? (
        <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
      ) : (
        <Brain aria-hidden className="size-3.5 shrink-0" />
      )}
      <span className="truncate">{pill.label}</span>
    </button>
  ) : (
    <Tip label={copy.menuViewStatusAction}>
      <button
        aria-label={copy.menuViewStatusAction}
        className="atum-icon-btn size-7"
        data-chat-memory-state={view.displayState}
        data-chat-memory-trigger
        onClick={() => setDialog('details')}
        type="button"
      >
        <Brain aria-hidden className="size-4" />
      </button>
    </Tip>
  )

  let body: ReactNode

  if (dialog === 'turnOn') {
    body = (
      <>
        <DialogHeader>
          <DialogTitle>{copy.turnOnTitle}</DialogTitle>
          <DialogDescription>{copy.turnOnSubtitle}</DialogDescription>
        </DialogHeader>
        <Bullets
          items={[
            copy.turnOnBulletNotSaved,
            copy.turnOnBulletExistingKnowledge,
            copy.turnOnBulletKnowledgeBaseRemoved,
            copy.turnOnBulletChatsAndThreads,
            copy.turnOnBulletFilesAndTasks,
            copy.turnOnBulletWaitForConfirmation
          ]}
        />
        <DialogFooter>
          <Button disabled={inFlight} onClick={() => setDialog('details')} type="button" variant="ghost">
            {copy.turnOnCancelAction}
          </Button>
          <Button data-chat-memory-confirm="on" disabled={inFlight} onClick={() => void toggle(true)} type="button">
            {inFlight ? copy.turnOnConfirmingAction : copy.turnOnConfirmAction}
          </Button>
        </DialogFooter>
      </>
    )
  } else if (dialog === 'turnOff') {
    body = (
      <>
        <DialogHeader>
          <DialogTitle>{copy.turnOffTitle}</DialogTitle>
          <DialogDescription
            className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
            data-chat-memory-turn-off-warning
          >
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>{copy.turnOffWarning}</span>
          </DialogDescription>
        </DialogHeader>
        <Bullets items={[copy.turnOffBulletStartsAgain, copy.turnOffBulletThreads]} />
        <DialogFooter>
          <Button disabled={inFlight} onClick={() => setDialog('details')} type="button" variant="ghost">
            {copy.turnOffCancelAction}
          </Button>
          <Button data-chat-memory-confirm="off" disabled={inFlight} onClick={() => void toggle(false)} type="button">
            {inFlight ? copy.turnOffConfirmingAction : copy.turnOffConfirmAction}
          </Button>
        </DialogFooter>
      </>
    )
  } else if (dialog === 'info') {
    body = (
      <>
        <DialogHeader>
          <DialogTitle>{copy.infoTitle}</DialogTitle>
        </DialogHeader>
        <section className="grid gap-1.5">
          <h3 className="text-xs font-semibold text-(--atum-ink-muted)">{copy.infoSectionWhenOnHeading}</h3>
          <Bullets items={[copy.infoBulletNoNewMemory, copy.infoBulletStillKnows, copy.infoBulletKbRemoved]} />
        </section>
        <section className="grid gap-1.5">
          <h3 className="text-xs font-semibold text-(--atum-ink-muted)">{copy.infoSectionWhatStaysHeading}</h3>
          <Bullets
            items={[copy.infoBulletTranscriptStays, copy.infoBulletEarlierMemoriesStay, copy.infoBulletFilesTasksSaved]}
          />
        </section>
        <section className="grid gap-1.5">
          <h3 className="text-xs font-semibold text-(--atum-ink-muted)">{copy.infoSectionTimingHeading}</h3>
          <Bullets items={[copy.infoBulletWholeChatThreads, copy.infoBulletWaitOn, copy.infoBulletResumeBoundary]} />
        </section>
        <DialogFooter>
          <Button onClick={() => setDialog('details')} type="button">
            {copy.infoCloseAction}
          </Button>
        </DialogFooter>
      </>
    )
  } else {
    body = (
      <>
        <DialogHeader>
          <DialogTitle>{copy.detailsToggleTitle}</DialogTitle>
          <DialogDescription>
            {view.showProtectedBadge ? copy.detailsToggleSubtitleOn : copy.detailsToggleSubtitleOff}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1 rounded-md border border-(--atum-line) px-3 py-2" data-chat-memory-status={view.displayState} role="status">
          <p className="flex items-center gap-2 text-sm font-medium text-(--atum-ink)">
            {(view.displayState === 'turning_on' || view.displayState === 'turning_off') && (
              <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin" />
            )}
            {state.title}
          </p>
          <p className="text-xs text-(--atum-ink-muted)">{state.subtitle}</p>
        </div>
        <ChatMemoryKnowledgeBaseLine room={room} />
        {errorKey && (
          <div
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            data-chat-memory-error={view.lastError?.code}
            role="alert"
          >
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{copy[errorKey]}</span>
          </div>
        )}
        <DialogFooter>
          <Button onClick={() => setDialog('info')} type="button" variant="ghost">
            {copy.detailsLearnMoreAction}
          </Button>
          {refreshable && (
            <Button
              disabled={inFlight}
              onClick={() => {
                store.clearRoomError(roomId)
                void store.refreshRoom(roomId)
              }}
              type="button"
              variant="secondary"
            >
              {copy.errorRefreshStatusAction}
            </Button>
          )}
          {inFlight && (
            <Button disabled type="button">
              {view.inFlightToggle?.targetExcluded === false ? copy.turnOffConfirmingAction : copy.turnOnConfirmingAction}
            </Button>
          )}
          {canTurnOn && (
            <Button
              aria-describedby={`${hintId}-on`}
              data-chat-memory-action="pause"
              onClick={() => setDialog('turnOn')}
              type="button"
            >
              {copy.menuPauseAction}
              <span className="sr-only" id={`${hintId}-on`}>{copy.toggleAccessibilityHintOff}</span>
            </Button>
          )}
          {canTurnOff && (
            <Button
              aria-describedby={`${hintId}-off`}
              data-chat-memory-action="resume"
              onClick={() => setDialog('turnOff')}
              type="button"
            >
              {copy.menuResumeAction}
              <span className="sr-only" id={`${hintId}-off`}>{copy.toggleAccessibilityHintOn}</span>
            </Button>
          )}
        </DialogFooter>
      </>
    )
  }

  return (
    <>
      {trigger}
      <Dialog
        onOpenChange={open => {
          if (!open && !inFlight) {
            setDialog(null)
          }
        }}
        open={dialog !== null}
      >
        <DialogContent
          className="max-w-md"
          data-chat-memory-dialog={dialog ?? undefined}
          {...(dialog === 'info' ? { 'aria-describedby': undefined } : {})}
        >
          {body}
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * A thread shares its room's id, so its pane shows the parent room's status: the same pill rule,
 * read only (the room's header holds the controls).
 */
export function ChatMemoryThreadStatus({ roomId, store = chatMemoryStore }: { roomId: string; store?: ChatMemoryStore }) {
  const copy = useChatMemoryCopy()
  const view = useChatMemoryRoom(store, roomId)

  if (!chatMemoryBridgeAvailable() || !view.room) {
    return null
  }

  const pill = chatMemoryPill(view, copy)

  if (!pill) {
    return null
  }

  return (
    <p className="flex items-center gap-1.5 px-3 pt-2 text-xs" data-chat-memory-thread-status={view.displayState} role="status">
      <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', pillClass(pill.tone))}>
        {pill.tone === 'progress' && <Loader2 aria-hidden className="size-3 shrink-0 animate-spin" />}
        {pill.label}
      </span>
    </p>
  )
}

/** What the next send of this composer should carry after the owner chose an action on a held send. */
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
  if (view.inFlightToggle) {
    return view.inFlightToggle.targetExcluded ? 'turning_on' : 'turning_off'
  }

  if (view.authorizingSend) {
    return 'checking'
  }

  if (view.statusUnknown || !view.room) {
    return null
  }

  // Turning on waits for the server's confirmation (§12: wait before sending anything sensitive). Turning off
  // is different: protection ended the moment it began, so the box is not held while the server resumes.
  return view.room.state === 'excluded' && view.room.enforcement === 'applying' &&
    view.room.capability.enforced && view.room.eligible
    ? 'turning_on'
    : null
}

/**
 * The composer's side of §9.2. `check()` runs before a message leaves the box: rooms the client does not
 * show as protected pass straight through; protected rooms are released only by the store's fresh GET.
 * A held send keeps its words in the box and surfaces `held` for the banner; a room or account change
 * clears it.
 */
export function useChatMemorySendGuard(roomId: string, store: ChatMemoryStore = chatMemoryStore) {
  const gate = useChatMemoryProtectedSendGate(store, roomId)
  const { accountKey } = gate.room
  const [held, setHeld] = useState<ChatMemoryHeldSend | null>(null)
  const currentHold = useRef<ChatMemoryHeldSend | null>(null)

  const dismiss = useCallback(() => {
    currentHold.current = null
    setHeld(null)
  }, [])

  useLayoutEffect(dismiss, [accountKey, dismiss, roomId])

  const composerHold = composerHoldOf(gate.room)

  /** Live (not render-time) hold: Enter can arrive before the re-render that disables Send. */
  const heldNow = useCallback(() => composerHoldOf(store.getRoomView(roomId)) !== null, [roomId, store])

  // A banner action is consumed synchronously. Pass its choice down the exact invocation,
  // never leave authority in a ref for the next message to pick up.
  const take = (expected: ChatMemoryHeldSend) => {
    if (!gate.isCurrent() || currentHold.current !== expected || heldNow()) {
      return false
    }

    dismiss()

    return true
  }

  const requiresCheck = () => Boolean(currentHold.current || gate.needsGate || store.needsProtectedSendGate(roomId))

  const check = async (chosen?: ChatMemorySendIntent): Promise<ChatMemoryCheckOutcome> => {
    if (!gate.isCurrent()) {
      return 'stale'
    }

    // A negative GET can change the display cache to included. Enter and ordinary Send
    // must not turn that cache update into consent to release the held draft.
    if (currentHold.current || heldNow()) {
      return 'hold'
    }

    if (chosen?.kind === 'unprotected' || (!chosen && !requiresCheck())) {
      return 'release'
    }

    const room = gate.room.room
    const intendedGeneration = chosen?.intendedGeneration ?? (room?.state === 'excluded' ? room.generation : undefined)
    const decision = await gate.authorize({ intendedGeneration })

    if (decision.decision === 'release') {
      setHeld(null)

      return 'release'
    }

    // The composer moved to another room or account meanwhile: this answer belongs to nobody here.
    if (decision.reason === 'account_changed' || decision.reason === 'invalid_room') {
      return 'stale'
    }

    let reason = decision.reason

    if (reason === 'missing_intended_generation') {
      reason = store.getRoomView(roomId).displayState === 'refused' ? 'capability_lost' : 'unknown'
    }

    const next = {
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

  const visibleHeld = held && held.roomId === roomId && held.accountKey === accountKey ? held : null

  return { view: gate.room, composerHold, heldNow, requiresCheck, check, held: visibleHeld, take, dismiss, isCurrent: gate.isCurrent }
}

export type ChatMemorySendGuard = ReturnType<typeof useChatMemorySendGuard>

/** The composer's line while a toggle runs or a send is being checked. */
export function ChatMemoryComposerHoldNotice({ hold }: { hold: ChatMemoryComposerHold | null }) {
  const copy = useChatMemoryCopy()

  if (!hold) {
    return null
  }

  return (
    <p
      className="flex items-center gap-2 px-3 pt-2 text-xs text-(--atum-ink-muted)"
      data-chat-memory-composer-hold={hold}
      role="status"
    >
      <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin" />
      {hold === 'turning_on' ? copy.composerHoldTurningOn : hold === 'turning_off' ? copy.composerHoldTurningOff : copy.composerCheckingStatus}
    </p>
  )
}

type HeldAction = 'cancel' | 'confirmPaused' | 'pauseAgain' | 'retry' | 'sendUnpaused'

function heldContent(
  held: ChatMemoryHeldSend,
  copy: ChatMemoryCopy
): { title: string | null; body: string; actions: HeldAction[] } {
  const eligibleAgain = held.freshRoom?.eligible !== false

  switch (held.reason) {
    case 'generation_changed_still_paused':
      return {
        title: copy.sendHeldChangedPausedAgainTitle,
        body: copy.sendHeldChangedPausedAgainBody,
        actions: held.freshRoom ? ['confirmPaused', 'cancel'] : ['retry', 'cancel']
      }

    case 'no_longer_paused':
      return {
        title: copy.sendHeldNoLongerPausedTitle,
        body: copy.sendHeldNoLongerPausedBody,
        actions: eligibleAgain ? ['pauseAgain', 'sendUnpaused', 'cancel'] : ['sendUnpaused', 'cancel']
      }

    case 'resuming':
      return { title: copy.sendHeldResumingTitle, body: copy.sendHeldResumingBody, actions: ['sendUnpaused', 'cancel'] }

    case 'capability_lost':
      return {
        title: copy.sendHeldCapabilityLostTitle,
        body: copy.sendHeldCapabilityLostBody,
        actions: ['retry', 'sendUnpaused', 'cancel']
      }

    case 'ineligible':
      return { title: copy.sendHeldIneligibleTitle, body: copy.sendHeldIneligibleBody, actions: ['sendUnpaused', 'cancel'] }

    case 'still_applying':
      return { title: copy.stateTurningOnTitle, body: copy.stateTurningOnSubtitle, actions: ['retry', 'cancel'] }

    case 'toggle_in_flight':
      return { title: null, body: copy.sendStaleResendNotice, actions: ['cancel'] }

    default:
      return { title: copy.sendHeldUnknownTitle, body: copy.sendHeldUnknownBody, actions: ['retry', 'cancel'] }
  }
}

/**
 * The held-send guard: why the message did not go, that it is still in the box, and the explicit choices.
 * "Send with memory on" is only ever this deliberate press; nothing sends unprotected on its own.
 */
export function ChatMemorySendGuardBanner({
  guard,
  onResubmit,
  inComposer = true,
  store = chatMemoryStore
}: {
  guard: ChatMemorySendGuard
  onResubmit(intent: ChatMemorySendIntent): void
  inComposer?: boolean
  store?: ChatMemoryStore
}) {
  const copy = useChatMemoryCopy()
  const { held } = guard

  if (!held) {
    return null
  }

  const content = heldContent(held, copy)

  const run = (action: HeldAction) => {
    if (action !== 'cancel' && !guard.take(held)) {
      return
    }

    switch (action) {
      case 'cancel':
        guard.dismiss()

        return

      case 'pauseAgain':
        guard.dismiss()
        requestChatMemoryDialog(held.roomId, 'turnOn')

        return

      case 'sendUnpaused':
        onResubmit({ kind: 'unprotected' })

        return

      case 'confirmPaused':
        if (held.freshRoom) {
          onResubmit({ kind: 'protected', intendedGeneration: held.freshRoom.generation })
        }

        return
      case 'retry': {
        const generation = held.intendedGeneration

        if (generation !== null) {
          onResubmit({ kind: 'protected', intendedGeneration: generation })

          return
        }

        // An uncertain ON has no produced generation. Refresh display only. Never
        // chain an unguarded send (possibly in another room) to a display read.
        void store.refreshRoom(held.roomId)
      }
    }
  }

  const label: Record<HeldAction, string> = {
    cancel: copy.sendHeldActionCancel,
    confirmPaused: copy.sendHeldActionConfirmSendPaused,
    pauseAgain: copy.sendHeldActionPauseAgain,
    retry: copy.sendHeldActionRetryCheck,
    sendUnpaused: copy.sendHeldActionSendUnpaused
  }

  return (
    <div
      className="ak-notice ak-notice--warn mb-(--ak-s2) rounded-(--ak-r-xl)"
      data-chat-memory-held={held.reason}
      role="alert"
    >
      <AlertTriangle aria-hidden className="ak-icon" />
      <span className="ak-notice-main">
        {content.title && <span className="ak-notice-title block">{content.title}</span>}
        <span className="ak-notice-body block">{content.body}</span>
        {inComposer && <span className="ak-notice-body block">{copy.sendHeldDraftKeptNote}</span>}
        <span className="ak-notice-actions mt-(--ak-s2) flex flex-wrap gap-(--ak-s2)">
          {content.actions.map((action, index) => (
            <button
              className={cn('ak-btn ak-btn--sm', index === 0 ? 'ak-btn--primary' : action === 'cancel' && 'ak-btn--plain')}
              data-chat-memory-held-action={action}
              key={action}
              onClick={() => run(action)}
              type="button"
            >
              {label[action]}
            </button>
          ))}
        </span>
      </span>
    </div>
  )
}
