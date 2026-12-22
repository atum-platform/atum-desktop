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

export const CHAT_CHIPS_MESSAGE_DEBOUNCE_MS = 800
export const CHAT_CHIPS_MESSAGE_BACKOFF_MS: readonly number[] = [CHAT_CHIPS_MESSAGE_DEBOUNCE_MS, 2_000, 5_000, 10_000]
export const CHAT_CHIPS_FOCUS_MIN_GAP_MS = 15_000
export const CHAT_CHIPS_REVISION_DEBOUNCE_MS = 250
export const CHAT_CHIPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_DISMISS_ATTEMPTS = 2
const MAX_TIMER_MS = 2_147_483_647

export interface ChatChipsBridge {
  botChips(appId: string, roomId: string): Promise<AppBotChatChipsResponse>
  botChipsDismiss(appId: string, input: { roomId: string; instanceId: string; expectedRevision: number }): Promise<AppBotChatChipsDismissResult>
}

export interface ChatChipsRoomGate {
  app: AppDescriptor | undefined
  room: Pick<MatrixRoom, 'encrypted' | 'encryptionPending' | 'assistant' | 'membership' | 'direct'>
  thread: boolean
  accountReady: boolean
}

export const chatChipsRoomEligible = ({ accountReady, app, room, thread }: ChatChipsRoomGate) => Boolean(
  accountReady && app?.bot && app.availability === 'available' && app.bot.state === 'active' &&
  room.direct && room.membership === 'join' && room.encrypted === false && !room.encryptionPending && !room.assistant && !thread
)

export interface ChatChipsComposerGate { composerReady: boolean; mode: boolean; voice: boolean; draft: string; staged: boolean }
export const chatChipsComposerIdle = (g: ChatChipsComposerGate) => g.composerReady && !g.mode && !g.voice && g.draft.length === 0 && !g.staged

export const starterChipsShown = (
  state: Pick<AppBotChatChipsResponse, 'revision' | 'cleared'> | null,
  starters: readonly AppStarterChip[] | undefined,
  confirmedZeroOwnMessages: boolean
) => Boolean(state && state.revision === 0 && !state.cleared && starters?.length && confirmedZeroOwnMessages)

const pendingDismissals = new Map<string, Map<string, { attempts: number }>>()
const chipsCache = new Map<string, { value: AppBotChatChipsResponse; at: number }>()
const dismissFloors = new Map<string, { revision: number; epoch: number }>()
let dismissEpoch = 0
let retainedAccount: string | null | undefined

export const chatChipsScopeKey = (accountKey: string, slug: string, roomId: string) => `${accountKey}\u0000${slug}\u0000${roomId}`
const accountRetained = (scope: string) => retainedAccount === undefined || (retainedAccount !== null && scope.startsWith(`${retainedAccount}\u0000`))

function pendingFor(scope: string) {
  let e = pendingDismissals.get(scope)
  if (!e) { e = new Map(); pendingDismissals.set(scope, e) }
  return e
}

function dropPending(scope: string, instanceId: string) {
  const e = pendingDismissals.get(scope)
  e?.delete(instanceId)
  if (e && e.size === 0) { pendingDismissals.delete(scope) }
}

function cachedChips(scope: string, at: number): AppBotChatChipsResponse | null {
  const e = scope ? chipsCache.get(scope) : undefined
  if (!e) { return null }
  if (at - e.at >= CHAT_CHIPS_CACHE_TTL_MS) { chipsCache.delete(scope); return null }
  return e.value
}

export function retainChatChipsAccount(accountKey: string | null) {
  retainedAccount = accountKey
  for (const store of [pendingDismissals, chipsCache, dismissFloors]) {
    for (const scope of [...store.keys()]) {
      if (!accountKey || !scope.startsWith(`${accountKey}\u0000`)) { store.delete(scope) }
    }
  }
}

export const pendingChatChipDismissals = (scope: string) => [...(pendingDismissals.get(scope)?.keys() ?? [])]
export function resetChatChipDismissals() {
  pendingDismissals.clear(); chipsCache.clear(); dismissFloors.clear(); dismissEpoch = 0; retainedAccount = undefined
}

export interface UseAppBotChatChipsInput {
  bridge: ChatChipsBridge | undefined; accountKey: string; app: AppDescriptor | undefined; roomId: string
  eligible: boolean; latestBotMessageId: string | undefined; signalRevision?: number; now?: () => number
}

export interface AppBotChatChipsState {
  state: AppBotChatChipsResponse | null; chips: BotApiNativeChatChip[]
  dismiss(chip: BotApiNativeChatChip): void; refresh(): void
}

export function useAppBotChatChips(input: UseAppBotChatChipsInput): AppBotChatChipsState {
  const { bridge, accountKey, app, roomId, eligible, latestBotMessageId, signalRevision } = input
  const now = input.now ?? Date.now
  const nowRef = useRef(now); nowRef.current = now
  const appId = app?.app_id, slug = app?.app
  const scope = eligible && accountKey && slug ? chatChipsScopeKey(accountKey, slug, roomId) : ''

  const [result, setResult] = useState<{ scope: string; value: AppBotChatChipsResponse } | null>(null)
  const [failedScope, setFailedScope] = useState('')
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [clock, setClock] = useState(() => now())
  const seq = useRef(0), scopeRef = useRef(scope), lastRead = useRef(0), alive = useRef(true)
  scopeRef.current = scope
  const inFlight = useRef<{ ticket: number; scope: string; done: Promise<AppBotChatChipsResponse | null> } | null>(null)
  const current = scope ? (result?.scope === scope ? result.value : cachedChips(scope, now())) : null
  const heldRef = useRef({ scope, value: current }); heldRef.current = { scope, value: current }
  const dismissRef = useRef<(chip: BotApiNativeChatChip, revision: number) => void>(() => {})

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { retainChatChipsAccount(accountKey || null) }, [accountKey])

  const read = useCallback((): Promise<AppBotChatChipsResponse | null> | null => {
    if (typeof bridge?.botChips !== 'function' || !scope || !appId || !alive.current) { return null }
    const ticket = ++seq.current, asked = scope, issuedEpoch = dismissEpoch
    lastRead.current = nowRef.current()
    let reading: Promise<AppBotChatChipsResponse>
    try { reading = bridge.botChips(appId, roomId) } catch { return null }

    const done = reading.then(value => {
      if (!alive.current || ticket !== seq.current || scopeRef.current !== asked) { return null }
      const at = nowRef.current()
      const floor = dismissFloors.get(asked)
      if (floor && issuedEpoch < floor.epoch && value.revision < floor.revision) {
        const patched = cachedChips(asked, at)
        if (patched) { setResult({ scope: asked, value: patched }) }
        setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
        return null
      }
      const held = heldRef.current.scope === asked ? heldRef.current.value : null
      const applied = held && held.revision === value.revision && held.cleared === value.cleared ? held : value
      if (accountRetained(asked)) { chipsCache.set(asked, { value: applied, at }) }
      setResult({ scope: asked, value: applied }); setClock(at)
      const pending = pendingDismissals.get(asked)
      if (!pending) { setHidden(new Set()); return value }
      const present = new Set(value.chips.map(c => c.instance_id))
      for (const id of [...pending.keys()]) { if (!present.has(id)) { dropPending(asked, id) } }
      setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
      for (const chip of value.chips) { if (pending.has(chip.instance_id) && value.revision > 0) { dismissRef.current(chip, value.revision) } }
      return value
    }, () => {
      if (ticket === seq.current && scopeRef.current === asked) { setFailedScope(asked) }
      return null
    })

    inFlight.current = { ticket, scope: asked, done }
    void done.finally(() => { if (inFlight.current?.ticket === ticket) { inFlight.current = null } })
    return done
  }, [appId, bridge, roomId, scope])

  const send = useCallback((chip: BotApiNativeChatChip, revision: number) => {
    if (typeof bridge?.botChipsDismiss !== 'function' || !scope || !appId) { return }
    const asked = scope, entry = pendingFor(asked), prior = entry.get(chip.instance_id)
    if ((prior?.attempts ?? 0) >= MAX_DISMISS_ATTEMPTS) {
      dropPending(asked, chip.instance_id)
      setHidden(curr => { const next = new Set(curr); next.delete(chip.instance_id); return next })
      return
    }
    if (!prior) { entry.set(chip.instance_id, { attempts: 0 }) }
    let sending: Promise<AppBotChatChipsDismissResult>
    try { sending = bridge.botChipsDismiss(appId, { roomId, instanceId: chip.instance_id, expectedRevision: revision }) } catch { return }

    void sending.then(outcome => {
      if (outcome.kind === 'dismissed') {
        if (alive.current && scopeRef.current === asked) { seq.current += 1 }
        dropPending(asked, chip.instance_id)
        if (accountRetained(asked)) {
          dismissEpoch += 1
          dismissFloors.set(asked, { revision: Math.max(dismissFloors.get(asked)?.revision ?? 0, outcome.revision), epoch: dismissEpoch })
          const c = chipsCache.get(asked)
          if (c) { chipsCache.set(asked, { at: c.at, value: { ...c.value, revision: Math.max(c.value.revision, outcome.revision), chips: c.value.chips.filter(e => e.instance_id !== chip.instance_id) } }) }
        }
        if (alive.current && scopeRef.current === asked) {
          setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? []))
          setResult(curr => {
            const base = curr?.scope === asked ? curr.value : (chipsCache.get(asked)?.value ?? null)
            return base ? { scope: asked, value: { ...base, revision: Math.max(base.revision, outcome.revision), chips: base.chips.filter(e => e.instance_id !== chip.instance_id) } } : curr
          })
        }
        return
      }
      if (outcome.kind === 'not_dismissed') {
        dropPending(asked, chip.instance_id)
        if (scopeRef.current === asked) { setHidden(new Set(pendingDismissals.get(asked)?.keys() ?? [])); read() }
        return
      }
      const p = pendingDismissals.get(asked)?.get(chip.instance_id)
      if (p) { p.attempts += 1 }
      if (scopeRef.current === asked) { read() }
    }, () => {})
  }, [appId, bridge, read, roomId, scope])

  dismissRef.current = send

  const dismiss = useCallback((chip: BotApiNativeChatChip) => {
    if (!chip.dismissible || !scope || !current) { return }
    setHidden(curr => new Set(curr).add(chip.instance_id))
    pendingFor(scope).set(chip.instance_id, { attempts: 0 })
    send(chip, current.revision)
  }, [current, scope, send])

  useEffect(() => {
    setHidden(new Set(scope ? (pendingDismissals.get(scope)?.keys() ?? []) : []))
    setClock(nowRef.current())
    read()
    if (!scope) { return }
    const again = (force: boolean) => {
      setClock(nowRef.current())
      const joined = inFlight.current?.scope === scope ? inFlight.current.done : null
      if (joined) {
        if (force) { void joined.then(v => { if (v === null && !inFlight.current && alive.current && scopeRef.current === scope) { read() } }) }
        return
      }
      if (force || nowRef.current() - lastRead.current >= CHAT_CHIPS_FOCUS_MIN_GAP_MS) { read() }
    }
    const onFocus = () => again(false), onOnline = () => again(true)
    const onVisible = () => { if (document.visibilityState === 'visible') { again(false) } }
    window.addEventListener('focus', onFocus); window.addEventListener('online', onOnline); document.addEventListener('visibilitychange', onVisible)
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('online', onOnline); document.removeEventListener('visibilitychange', onVisible) }
  }, [read, scope])

  const seenBotMessage = useRef(latestBotMessageId)
  useEffect(() => {
    if (!scope || latestBotMessageId === seenBotMessage.current) { seenBotMessage.current = latestBotMessageId; return }
    seenBotMessage.current = latestBotMessageId
    let baseline = heldRef.current.scope === scope ? (heldRef.current.value?.revision ?? null) : null
    let step = 0, timer: ReturnType<typeof setTimeout> | undefined, stopped = false
    const next = () => {
      if (stopped || step >= CHAT_CHIPS_MESSAGE_BACKOFF_MS.length) { return }
      const delay = CHAT_CHIPS_MESSAGE_BACKOFF_MS[step]! - (step > 0 ? CHAT_CHIPS_MESSAGE_BACKOFF_MS[step - 1]! : 0)
      step += 1
      timer = setTimeout(() => {
        timer = undefined
        const reading = inFlight.current?.scope === scope ? inFlight.current.done : read()
        if (!reading) { return }
        void reading.then(v => {
          if (stopped) { return }
          if (v) { if (baseline === null) { baseline = v.revision } else if (v.revision > baseline) { return } }
          next()
        })
      }, delay)
    }
    next()
    return () => { stopped = true; if (timer !== undefined) { clearTimeout(timer) } }
  }, [latestBotMessageId, read, scope])

  const viewClock = result?.scope === scope ? clock : Math.max(clock, now())
  const heldRevision = current?.revision ?? (failedScope === scope && scope ? 0 : undefined)
  const askedRevision = useRef<{ scope: string; revision: number } | null>(null)
  useEffect(() => {
    if (!scope || signalRevision === undefined || heldRevision === undefined || signalRevision <= heldRevision) { return }
    if (askedRevision.current?.scope === scope && signalRevision <= askedRevision.current.revision) { return }
    const timer = setTimeout(() => { askedRevision.current = { scope, revision: signalRevision }; read() }, CHAT_CHIPS_REVISION_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [heldRevision, read, scope, signalRevision])

  const chips = useMemo(() => {
    if (!current) { return [] }
    const pending = pendingDismissals.get(scope)
    return effectiveChatChips(current.chips, viewClock).filter(c => !hidden.has(c.instance_id) && !pending?.has(c.instance_id))
  }, [current, hidden, scope, viewClock])

  useEffect(() => {
    if (!current) { return }
    const next = current.chips.reduce<number | null>((soonest, c) => c.expires_at > viewClock && (soonest === null || c.expires_at < soonest) ? c.expires_at : soonest, null)
    if (next === null) { return }
    const timer = setTimeout(() => setClock(nowRef.current()), Math.min(MAX_TIMER_MS, Math.max(0, next - viewClock) + 1))
    return () => clearTimeout(timer)
  }, [current, viewClock])

  return { state: current, chips, dismiss, refresh: useCallback(() => { void read() }, [read]) }
}
