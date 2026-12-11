import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { AppDescriptor } from '../../../shared/app-catalog'
import {
  type AppBotChatChipsDismissResult,
  type AppBotChatChipsResponse,
  type AppStarterChip,
  type BotApiNativeChatChip,
  effectiveChatChips
} from '../../../shared/bot-api-chips'
import type { MatrixRoom } from '../../../shared/matrix'

/**
 * `atum.bot-api/1.3` composer nudge chips (`atum.chat-chips/1`) for one canonical app-bot DM.
 * Authority is the Shell's revisioned state, read and dismissed through main's authenticated
 * bridge; nothing here writes Matrix room state. App-agnostic: no app slug or name is known here.
 */

/** A bot's reply lands in a burst: one read after it settles, not one per event. */
export const CHAT_CHIPS_MESSAGE_DEBOUNCE_MS = 800
/** The window coming forward reads again at most this often (every app read shares one bucket). */
export const CHAT_CHIPS_FOCUS_MIN_GAP_MS = 15_000
/** A burst of chips signals from the bot settles into one read. */
export const CHAT_CHIPS_REVISION_DEBOUNCE_MS = 250
/** A dismissal the platform refused twice for a newer set is let go, so it cannot loop. */
const MAX_DISMISS_ATTEMPTS = 2
/** setTimeout's ceiling; a later expiry is looked at again when this one fires. */
const MAX_TIMER_MS = 2_147_483_647

export interface ChatChipsBridge {
  botChips(appId: string, roomId: string): Promise<AppBotChatChipsResponse>
  botChipsDismiss(
    appId: string,
    input: { roomId: string; instanceId: string; expectedRevision: number }
  ): Promise<AppBotChatChipsDismissResult>
}

// --- Visibility ---------------------------------------------------------------------------------

/** Room-level gate: where chips may be read at all. */
export interface ChatChipsRoomGate {
  /** `directAppBot`: this owner's exact joined one-to-one room with this catalog bot. */
  app: AppDescriptor | undefined
  room: Pick<MatrixRoom, 'encrypted' | 'encryptionPending' | 'assistant' | 'membership' | 'direct'>
  /** A thread panel's composer never shows chips. */
  thread: boolean
  accountReady: boolean
}

export function chatChipsRoomEligible(gate: ChatChipsRoomGate): boolean {
  const { app, room } = gate

  return Boolean(
    gate.accountReady &&
      app?.bot &&
      app.availability === 'available' &&
      app.bot.state === 'active' &&
      room.direct &&
      room.membership === 'join' &&
      // Fail closed: `encrypted` stays true until the crypto store answers; pending is unknown.
      room.encrypted === false &&
      !room.encryptionPending &&
      !room.assistant &&
      !gate.thread
  )
}

/** Composer-level gate: the strip steps aside the moment the person is doing anything else. */
export interface ChatChipsComposerGate {
  composerReady: boolean
  /** A reply or edit bar is active. */
  mode: boolean
  /** Recording a voice note or dictating. */
  voice: boolean
  draft: string
  staged: boolean
}

export function chatChipsComposerIdle(gate: ChatChipsComposerGate): boolean {
  return gate.composerReady && !gate.mode && !gate.voice && gate.draft.length === 0 && !gate.staged
}

/**
 * Static `starter_chips` stand in only before the bot has ever said anything chip-wise
 * (`revision === 0 && !cleared`, read from the Shell, not assumed) and only with positive
 * evidence that the room's full history contains zero messages from the person.
 */
export function starterChipsShown(
  state: Pick<AppBotChatChipsResponse, 'revision' | 'cleared'> | null,
  starters: readonly AppStarterChip[] | undefined,
  confirmedZeroOwnMessages: boolean
): boolean {
  return Boolean(state && state.revision === 0 && !state.cleared && starters?.length && confirmedZeroOwnMessages)
}

// --- Pending dismissals -------------------------------------------------------------------------

interface PendingDismiss {
  attempts: number
}

/**
 * Dismiss intents the platform has not yet confirmed (offline, a timeout, a newer set), scoped to
 * `(account, slug, room, instance)`. In memory only: a restart reads the platform's truth again.
 */
const pendingDismissals = new Map<string, Map<string, PendingDismiss>>()

export function chatChipsScopeKey(accountKey: string, slug: string, roomId: string): string {
  return `${accountKey}\u0000${slug}\u0000${roomId}`
}

function pendingFor(scope: string): Map<string, PendingDismiss> {
  let entry = pendingDismissals.get(scope)

  if (!entry) {
    entry = new Map()
    pendingDismissals.set(scope, entry)
  }

  return entry
}

function dropPending(scope: string, instanceId: string) {
  const entry = pendingDismissals.get(scope)
  entry?.delete(instanceId)

  if (entry && entry.size === 0) {
    pendingDismissals.delete(scope)
  }
}

/** Another account (or none) took over: its intents never outlive it. */
export function retainChatChipDismissals(accountKey: string | null) {
  for (const scope of [...pendingDismissals.keys()]) {
    if (!accountKey || !scope.startsWith(`${accountKey}\u0000`)) {
      pendingDismissals.delete(scope)
    }
  }
}

/** Test seam. */
export function pendingChatChipDismissals(scope: string): string[] {
  return [...(pendingDismissals.get(scope)?.keys() ?? [])]
}

/** Test seam. */
export function resetChatChipDismissals() {
  pendingDismissals.clear()
}

// --- Hook ---------------------------------------------------------------------------------------

export interface UseAppBotChatChipsInput {
  bridge: ChatChipsBridge | undefined
  /** Stable per signed-in account and device; empty when signed out. */
  accountKey: string
  app: AppDescriptor | undefined
  roomId: string
  /** `chatChipsRoomEligible`. */
  eligible: boolean
  /** The newest message the bot sent in this room: a change asks again, debounced. */
  latestBotMessageId: string | undefined
  /** The room's `io.atum.chat_chips` revision from the declared bot (`MatrixRoom.chatChipsRevision`):
   * above the revision held here, it asks again once. Absent when the bot never sent one. */
  signalRevision?: number
  now?: () => number
}

export interface AppBotChatChipsState {
  /** The last good read for this exact scope; null before one arrives or after it failed. */
  state: AppBotChatChipsResponse | null
  /** Unexpired server chips not dismissed here. */
  chips: BotApiNativeChatChip[]
  dismiss(chip: BotApiNativeChatChip): void
  refresh(): void
}

/**
 * Reads, refreshes and dismisses one DM's chips. Every answer is checked against the
 * `{account, room, slug, requestSeq}` that asked for it; a stale or failed read changes nothing,
 * and a failure is never surfaced: ordinary chat stays exactly as it was.
 */
export function useAppBotChatChips(input: UseAppBotChatChipsInput): AppBotChatChipsState {
  const { bridge, accountKey, app, roomId, eligible, latestBotMessageId, signalRevision } = input
  const now = input.now ?? Date.now
  const nowRef = useRef(now)
  nowRef.current = now
  const appId = app?.app_id
  const slug = app?.app
  const scope = eligible && accountKey && slug ? chatChipsScopeKey(accountKey, slug, roomId) : ''

  const [result, setResult] = useState<{ scope: string; value: AppBotChatChipsResponse } | null>(null)
  /** The scope whose latest read failed with nothing held: a chips signal may still ask again. */
  const [failedScope, setFailedScope] = useState('')
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [clock, setClock] = useState(() => now())
  const seq = useRef(0)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const lastRead = useRef(0)
  const dismissRef = useRef<(chip: BotApiNativeChatChip, revision: number) => void>(() => {})

  // Intents belong to one account: a switch or sign-out lets the others go.
  useEffect(() => {
    retainChatChipDismissals(accountKey || null)
  }, [accountKey])

  const read = useCallback(() => {
    // An older bridge without the chips methods simply has no chips: ordinary chat is untouched.
    if (typeof bridge?.botChips !== 'function' || !scope || !appId) {
      return
    }

    const ticket = ++seq.current
    const asked = scope
    lastRead.current = nowRef.current()

    let reading: Promise<AppBotChatChipsResponse>

    try {
      reading = bridge.botChips(appId, roomId)
    } catch {
      // A synchronous throw is a quiet failed read, never a broken chat.
      return
    }

    void reading.then(
      value => {
        if (ticket !== seq.current || scopeRef.current !== asked) {
          return
        }

        setResult({ scope: asked, value })
        setClock(nowRef.current())
        const pending = pendingDismissals.get(asked)

        if (!pending) {
          setHidden(new Set())

          return
        }

        // Reconcile what was dismissed here but not yet confirmed: gone means done; still there
        // means ask again against this newer revision, keeping it hidden meanwhile.
        const present = new Set(value.chips.map(chip => chip.instance_id))

        for (const instanceId of [...pending.keys()]) {
          if (!present.has(instanceId)) {
            dropPending(asked, instanceId)
          }
        }

        setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))

        for (const chip of value.chips) {
          if (pending.has(chip.instance_id) && value.revision > 0) {
            dismissRef.current(chip, value.revision)
          }
        }
      },
      () => {
        // Unavailable, offline or refused: keep whatever this scope last showed.
        if (ticket === seq.current && scopeRef.current === asked) {
          setFailedScope(asked)
        }
      }
    )
  }, [appId, bridge, roomId, scope])

  const send = useCallback(
    (chip: BotApiNativeChatChip, revision: number) => {
      if (typeof bridge?.botChipsDismiss !== 'function' || !scope || !appId) {
        return
      }

      const asked = scope
      const entry = pendingFor(asked)
      const prior = entry.get(chip.instance_id)

      // Only a refusal for a newer set counts; going offline never gives up on the person's intent.
      if ((prior?.attempts ?? 0) >= MAX_DISMISS_ATTEMPTS) {
        dropPending(asked, chip.instance_id)
        setHidden(current => {
          const next = new Set(current)
          next.delete(chip.instance_id)

          return next
        })

        return
      }

      if (!prior) {
        entry.set(chip.instance_id, { attempts: 0 })
      }

      let sending: Promise<AppBotChatChipsDismissResult>

      try {
        sending = bridge.botChipsDismiss(appId, { roomId, instanceId: chip.instance_id, expectedRevision: revision })
      } catch {
        // As if offline: the intent stays and is reconciled on the next read.
        return
      }

      void sending
        .then(
          outcome => {
            if (outcome.kind === 'dismissed') {
              // Fence any in-flight GET issued before this confirmation so a delayed read
              // carrying revision N can never resurrect the dismissed chip or clear hidden state.
              if (scopeRef.current === asked) {
                seq.current += 1
              }

              dropPending(asked, chip.instance_id)

              if (scopeRef.current === asked) {
                setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
                setResult(current =>
                  current?.scope === asked
                    ? {
                        scope: asked,
                        value: {
                          ...current.value,
                          revision: Math.max(current.value.revision, outcome.revision),
                          chips: current.value.chips.filter(each => each.instance_id !== chip.instance_id)
                        }
                      }
                    : current
                )
              }

              return
            }

            if (outcome.kind === 'not_dismissed') {
              // Server returned HTTP 200 with `dismissed: false` (no-op): drop the pending
              // intent and reconcile with a fresh read of Shell's authoritative set.
              dropPending(asked, chip.instance_id)

              if (scopeRef.current === asked) {
                setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
                read()
              }

              return
            }

            // A newer set is there: read it cleanly; reconciliation decides if this one still stands.
            const pending = pendingDismissals.get(asked)?.get(chip.instance_id)

            if (pending) {
              pending.attempts += 1
            }

            if (scopeRef.current === asked) {
              read()
            }
          },
          () => {
            // Offline or unavailable: the intent stays and is reconciled on the next read.
          }
        )
    },
    [appId, bridge, read, roomId, scope]
  )

  dismissRef.current = send

  const dismiss = useCallback(
    (chip: BotApiNativeChatChip) => {
      if (!chip.dismissible || !scope || result?.scope !== scope) {
        return
      }

      setHidden(current => new Set(current).add(chip.instance_id))
      pendingFor(scope).set(chip.instance_id, { attempts: 0 })
      send(chip, result.value.revision)
    },
    [result, scope, send]
  )

  // Open (or a new scope): read once; nothing from another scope is shown meanwhile.
  useEffect(() => {
    setHidden(new Set(scope ? (pendingDismissals.get(scope)?.keys() ?? []) : []))
    read()
  }, [read, scope])

  // The window coming back to the front, or the network coming back: ask again (bounded).
  useEffect(() => {
    if (!scope) {
      return
    }

    const again = (force: boolean) => {
      if (force || nowRef.current() - lastRead.current >= CHAT_CHIPS_FOCUS_MIN_GAP_MS) {
        read()
      }
    }

    const onFocus = () => again(false)
    const onOnline = () => again(true)

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        again(false)
      }
    }

    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [read, scope])

  // A new message from the bot: one coalesced read once the burst settles.
  const seenBotMessage = useRef(latestBotMessageId)

  useEffect(() => {
    if (!scope || latestBotMessageId === seenBotMessage.current) {
      seenBotMessage.current = latestBotMessageId

      return
    }

    seenBotMessage.current = latestBotMessageId
    const timer = setTimeout(read, CHAT_CHIPS_MESSAGE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [latestBotMessageId, read, scope])

  const current = result?.scope === scope && scope ? result.value : null

  // The bot published a newer revision than the one held here: one coalesced read. Each revision
  // asks at most once, so a Shell that lags the signal is not polled; the next signal asks again.
  // A failed read holds nothing (0), so a later signal still asks.
  const heldRevision = current?.revision ?? (failedScope === scope && scope ? 0 : undefined)
  const askedRevision = useRef<{ scope: string; revision: number } | null>(null)

  useEffect(() => {
    if (!scope || signalRevision === undefined || heldRevision === undefined || signalRevision <= heldRevision) {
      return
    }

    const asked = askedRevision.current

    if (asked?.scope === scope && signalRevision <= asked.revision) {
      return
    }

    const timer = setTimeout(() => {
      askedRevision.current = { scope, revision: signalRevision }
      read()
    }, CHAT_CHIPS_REVISION_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [heldRevision, read, scope, signalRevision])

  const chips = useMemo(
    () => (current ? effectiveChatChips(current.chips, clock).filter(chip => !hidden.has(chip.instance_id)) : []),
    [clock, current, hidden]
  )

  // Re-evaluate at the next expiry, so an expired chip leaves without waiting for a read.
  useEffect(() => {
    if (!current) {
      return
    }

    const next = current.chips.reduce<number | null>(
      (soonest, chip) => (chip.expires_at > clock && (soonest === null || chip.expires_at < soonest) ? chip.expires_at : soonest),
      null
    )

    if (next === null) {
      return
    }

    const timer = setTimeout(() => setClock(nowRef.current()), Math.min(MAX_TIMER_MS, Math.max(0, next - clock) + 1))

    return () => clearTimeout(timer)
  }, [clock, current])

  return { state: current, chips, dismiss, refresh: read }
}
