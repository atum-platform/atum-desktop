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
/**
 * After a bot message, read again at these offsets (ms) until a read shows a newer revision than
 * the one held before the message. Apps publish chips just after the reply so the reply is never
 * delayed; one read at the debounce alone can land before them. Each step waits for the previous
 * read to settle, so this sequence never has two reads in flight.
 */
export const CHAT_CHIPS_MESSAGE_BACKOFF_MS: readonly number[] = [CHAT_CHIPS_MESSAGE_DEBOUNCE_MS, 2_000, 5_000, 10_000]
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

// --- Last applied chip set per chat ------------------------------------------------------------

/**
 * A cached set older than this is not shown on open; the read decides. Long enough to cover a
 * working day of switching between chats, short enough that a window left open overnight never
 * greets the person with yesterday's suggestions. Each chip's own `expires_at` still applies.
 */
export const CHAT_CHIPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000

interface CachedChips {
  value: AppBotChatChipsResponse
  /** When the platform last answered with this set. */
  at: number
}

/**
 * The last set applied per `(account, slug, room)` scope, shown at once when the chat opens again
 * while the read runs. In memory only, like the dismissal intents it must stay in step with: a
 * restart reads the platform's truth. App-declared UI data, never a credential.
 */
const chipsCache = new Map<string, CachedChips>()

function cachedChips(scope: string, at: number): AppBotChatChipsResponse | null {
  const entry = scope ? chipsCache.get(scope) : undefined

  if (!entry) {
    return null
  }

  if (at - entry.at >= CHAT_CHIPS_CACHE_TTL_MS) {
    chipsCache.delete(scope)

    return null
  }

  return entry.value
}

/** A confirmed dismissal leaves the cached set too, even when the person has left the chat. */
function dropCachedChip(scope: string, instanceId: string, revision: number) {
  const entry = chipsCache.get(scope)

  if (entry) {
    chipsCache.set(scope, {
      at: entry.at,
      value: {
        ...entry.value,
        revision: Math.max(entry.value.revision, revision),
        chips: entry.value.chips.filter(each => each.instance_id !== instanceId)
      }
    })
  }
}

/**
 * The revision each confirmed dismissal reached, per scope, shared by every composer instance: a
 * read issued before that confirmation (say by a reopened chat) and answering an older revision is
 * never applied. Reads issued after it are the platform's truth, whatever their revision.
 */
const dismissFloors = new Map<string, { revision: number; epoch: number }>()
/** Counts confirmed dismissals; a read remembers the count it was issued at. */
let dismissEpoch = 0

/** The account the shell last retained; undefined before the first call (nothing dropped yet). */
let retainedAccount: string | null | undefined

/** Only the account still signed in may write the shared cache or floors. */
function accountRetained(scope: string): boolean {
  return retainedAccount === undefined || (retainedAccount !== null && scope.startsWith(`${retainedAccount}\u0000`))
}

/** Another account (or none) took over: its intents and cached chips never outlive it. */
export function retainChatChipsAccount(accountKey: string | null) {
  retainedAccount = accountKey

  for (const store of [pendingDismissals, chipsCache, dismissFloors]) {
    for (const scope of [...store.keys()]) {
      if (!accountKey || !scope.startsWith(`${accountKey}\u0000`)) {
        store.delete(scope)
      }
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
  chipsCache.clear()
  dismissFloors.clear()
  dismissEpoch = 0
  retainedAccount = undefined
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
  /**
   * The last good read for this exact scope, or until one arrives the set cached from the last
   * visit (within `CHAT_CHIPS_CACHE_TTL_MS`); null when there is neither.
   */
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
  /** The newest read issued, until it settles: the message backoff joins it instead of adding one. */
  const inFlight = useRef<{ ticket: number; scope: string; done: Promise<AppBotChatChipsResponse | null> } | null>(null)
  // What this chat shows: its own last read, else (just opened) the set cached from the last visit.
  const current = scope ? (result?.scope === scope ? result.value : cachedChips(scope, now())) : null
  /** What is held right now, read by `read` and the message backoff without re-running effects. */
  const heldRef = useRef({ scope, value: current })
  heldRef.current = { scope, value: current }
  const dismissRef = useRef<(chip: BotApiNativeChatChip, revision: number) => void>(() => {})
  /** False once this composer unmounts: its outstanding reads write neither state nor cache. */
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true

    return () => {
      alive.current = false
    }
  }, [])

  // Intents and cached sets belong to one account: a switch or sign-out lets the others go.
  useEffect(() => {
    retainChatChipsAccount(accountKey || null)
  }, [accountKey])

  /**
   * Issues one read. Resolves to the answer it applied, or null when it failed or was overtaken;
   * returns null when no read was issued at all (no chips methods, no scope).
   */
  const read = useCallback((): Promise<AppBotChatChipsResponse | null> | null => {
    // An older bridge without the chips methods simply has no chips: ordinary chat is untouched.
    if (typeof bridge?.botChips !== 'function' || !scope || !appId || !alive.current) {
      return null
    }

    const ticket = ++seq.current
    const asked = scope
    const issuedEpoch = dismissEpoch
    lastRead.current = nowRef.current()

    let reading: Promise<AppBotChatChipsResponse>

    try {
      reading = bridge.botChips(appId, roomId)
    } catch {
      // A synchronous throw is a quiet failed read, never a broken chat.
      return null
    }

    const done = reading.then(
      value => {
        if (!alive.current || ticket !== seq.current || scopeRef.current !== asked) {
          return null
        }

        const at = nowRef.current()

        // Older than a dismissal confirmed since it was asked (possibly by another instance of this
        // chat): never apply it; show the confirmed, patched set instead.
        const floor = dismissFloors.get(asked)

        if (floor && issuedEpoch < floor.epoch && value.revision < floor.revision) {
          const patched = cachedChips(asked, at)

          if (patched) {
            setResult({ scope: asked, value: patched })
          }

          setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))

          return null
        }

        // The same revision (and clearing) is the same set: keep what is on screen as it is.
        const held = heldRef.current.scope === asked ? heldRef.current.value : null
        const applied = held && held.revision === value.revision && held.cleared === value.cleared ? held : value

        if (accountRetained(asked)) {
          chipsCache.set(asked, { value: applied, at })
        }

        setResult({ scope: asked, value: applied })
        setClock(at)
        const pending = pendingDismissals.get(asked)

        if (!pending) {
          setHidden(new Set())

          return value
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

        return value
      },
      () => {
        // Unavailable, offline or refused: keep whatever this scope last showed.
        if (ticket === seq.current && scopeRef.current === asked) {
          setFailedScope(asked)
        }

        return null
      }
    )

    inFlight.current = { ticket, scope: asked, done }
    void done.finally(() => {
      if (inFlight.current?.ticket === ticket) {
        inFlight.current = null
      }
    })

    return done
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
              if (alive.current && scopeRef.current === asked) {
                seq.current += 1
              }

              dropPending(asked, chip.instance_id)

              // Every instance of this chat (a reopened one too) holds reads to this revision.
              if (accountRetained(asked)) {
                dismissEpoch += 1
                dismissFloors.set(asked, {
                  revision: Math.max(dismissFloors.get(asked)?.revision ?? 0, outcome.revision),
                  epoch: dismissEpoch
                })
                dropCachedChip(asked, chip.instance_id, outcome.revision)
              }

              if (alive.current && scopeRef.current === asked) {
                setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
                setResult(current => {
                  // Before this chat's first read answers, the set on screen is the cached one.
                  const base = current?.scope === asked ? current.value : (chipsCache.get(asked)?.value ?? null)

                  return base
                    ? {
                        scope: asked,
                        value: {
                          ...base,
                          revision: Math.max(base.revision, outcome.revision),
                          chips: base.chips.filter(each => each.instance_id !== chip.instance_id)
                        }
                      }
                    : current
                })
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
      // A cached set is dismissible too: a stale revision is answered with a mismatch and retried.
      if (!chip.dismissible || !scope || !current) {
        return
      }

      setHidden(currentHidden => new Set(currentHidden).add(chip.instance_id))
      pendingFor(scope).set(chip.instance_id, { attempts: 0 })
      send(chip, current.revision)
    },
    [current, scope, send]
  )

  // Open (or a new scope): read once; nothing from another scope is shown meanwhile, and the
  // cached set (if any) stays on screen until the read answers.
  useEffect(() => {
    setHidden(new Set(scope ? (pendingDismissals.get(scope)?.keys() ?? []) : []))
    setClock(nowRef.current())
    read()
  }, [read, scope])

  // The window coming back to the front, or the network coming back: ask again (bounded).
  useEffect(() => {
    if (!scope) {
      return
    }

    const again = (force: boolean) => {
      const joined = inFlight.current?.scope === scope ? inFlight.current.done : null

      // A read for this chat is already out: join it rather than add a second one. Coming back
      // online, ask again only if that one failed (it may have been sent while offline).
      if (joined) {
        if (force) {
          void joined.then(value => {
            if (value === null && !inFlight.current && alive.current && scopeRef.current === scope) {
              read()
            }
          })
        }

        return
      }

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

  // A new message from the bot: read once the burst settles, then on a short backoff until the
  // revision moves past the one held before the message. A newer message, another scope or unmount
  // cancels the rest (the effect re-runs or cleans up).
  const seenBotMessage = useRef(latestBotMessageId)

  useEffect(() => {
    if (!scope || latestBotMessageId === seenBotMessage.current) {
      seenBotMessage.current = latestBotMessageId

      return
    }

    seenBotMessage.current = latestBotMessageId
    const held = heldRef.current.scope === scope ? (heldRef.current.value?.revision ?? null) : null
    // Nothing held yet for this scope: the first answer in the sequence sets the bar.
    let baseline = held
    let step = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    const next = () => {
      if (stopped || step >= CHAT_CHIPS_MESSAGE_BACKOFF_MS.length) {
        return
      }

      const delay = CHAT_CHIPS_MESSAGE_BACKOFF_MS[step]! - (step > 0 ? CHAT_CHIPS_MESSAGE_BACKOFF_MS[step - 1]! : 0)
      step += 1
      timer = setTimeout(tick, delay)
    }

    const tick = () => {
      timer = undefined
      // Join a read already in flight rather than adding a second one.
      const reading = inFlight.current?.scope === scope ? inFlight.current.done : read()

      if (!reading) {
        // Nothing can be read here (no chips methods, no scope): stop, never spin.
        return
      }

      void reading.then(value => {
        if (stopped) {
          return
        }

        if (value) {
          if (baseline === null) {
            baseline = value.revision
          } else if (value.revision > baseline) {
            return
          }
        }

        next()
      })
    }

    next()

    return () => {
      stopped = true

      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }
  }, [latestBotMessageId, read, scope])

  // A cached set shown on open is filtered at the current time, not the previous chat's clock.
  const viewClock = result?.scope === scope ? clock : Math.max(clock, now())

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

  const chips = useMemo(() => {
    if (!current) {
      return []
    }

    // Unconfirmed dismissals for this chat stay hidden even on the frame before `hidden` catches up.
    const pending = pendingDismissals.get(scope)

    return effectiveChatChips(current.chips, viewClock).filter(
      chip => !hidden.has(chip.instance_id) && !pending?.has(chip.instance_id)
    )
  }, [current, hidden, scope, viewClock])

  // Re-evaluate at the next expiry, so an expired chip leaves without waiting for a read.
  useEffect(() => {
    if (!current) {
      return
    }

    const next = current.chips.reduce<number | null>(
      (soonest, chip) =>
        chip.expires_at > viewClock && (soonest === null || chip.expires_at < soonest) ? chip.expires_at : soonest,
      null
    )

    if (next === null) {
      return
    }

    const timer = setTimeout(() => setClock(nowRef.current()), Math.min(MAX_TIMER_MS, Math.max(0, next - viewClock) + 1))

    return () => clearTimeout(timer)
  }, [current, viewClock])

  // `refresh` stays fire-and-forget for callers; only the message backoff awaits a read.
  const refresh = useCallback(() => {
    void read()
  }, [read])

  return { state: current, chips, dismiss, refresh }
}
