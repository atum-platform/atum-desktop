import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { MatrixAgentView, MatrixSnapshot } from '../../shared/matrix'
import {
  type AssistantReachBlockEntry,
  type AssistantReachBlockResult,
  type AssistantReachFailure,
  type AssistantReachPolicy,
  type AssistantReachUnblockInput,
  type AssistantReachUnblockResult,
  type AssistantReachUpdateInput,
  type AssistantReachUpdateResult,
  isValidAssistantReachAssistantId,
  type MatrixAssistantReachBridge
} from '../../shared/matrix-assistant-reach'

/**
 * D2 renderer state for one owned assistant's contacts reach (Platform #1220 & #1229).
 *
 * - `hidden`: this build or Shell does not offer reach (`404`, `matrix_503`, or a policy without the reach
 *   fields). Nothing is drawn; the owner never sees a guessed "Off".
 * - `error`: the read failed for another reason. The settings row shows the locked read-error banner.
 *
 * Every answer is fenced by the account, the assistant, and a generation: a late reply for a previous
 * account, assistant, or an older request never overwrites newer state, and nothing lands after unmount.
 */
export type AssistantReachView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'hidden' }
  | { status: 'error' }
  | { status: 'ready'; policy: AssistantReachPolicy }

export type AssistantReachBlocksView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'hidden' }
  | { status: 'error' }
  | { status: 'ready'; blocks: readonly AssistantReachBlockEntry[] }

function reachBridge(): MatrixAssistantReachBridge | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.assistantReach
  } catch {
    return undefined
  }
}

function identityOf(snapshot: MatrixSnapshot): { userId: string; deviceId: string } | undefined {
  const identity = snapshot.state === 'signed_out' ? undefined : snapshot.identity

  return identity?.userId && identity.deviceId ? { userId: identity.userId, deviceId: identity.deviceId } : undefined
}

/** `hidden` for a switched-off or older Shell; `error` for anything that may be transient. */
export function assistantReachReadOutcome(failure: AssistantReachFailure): 'hidden' | 'error' {
  return failure.code === 'unsupported' || failure.code === 'disabled' ? 'hidden' : 'error'
}

// Shell forwards the route's [assistantId] directly as p_agent (assistants.principal).
// The separate roster record ID only indicates an owner-authorized platform record.
export function reachAgentPrincipal(agent: MatrixAgentView | undefined): string | undefined {
  return isValidAssistantReachAssistantId(agent?.assistantId) ? agent?.principal : undefined
}

export interface UseAssistantReach {
  view: AssistantReachView
  refresh(): void
  /** Sends one owner-confirmed write; a stale or superseded answer resolves but changes nothing on screen. */
  update(input: Omit<AssistantReachUpdateInput, 'assistantId'>): Promise<AssistantReachUpdateResult>
}

export function useAssistantReach(snapshot: MatrixSnapshot, assistantId: string | undefined): UseAssistantReach {
  const identity = identityOf(snapshot)
  const valid = isValidAssistantReachAssistantId(assistantId) ? assistantId : undefined
  const key = identity && valid && reachBridge() ? `${identity.userId}|${identity.deviceId}|${valid}` : ''
  const [state, setState] = useState<{ key: string; view: AssistantReachView }>({ key: '', view: { status: 'idle' } })
  const generation = useRef(0)
  const latest = useRef({ identity, key, valid })
  latest.current = { identity, key, valid }

  const load = useCallback(() => {
    const { identity: who, key: current, valid: id } = latest.current
    const bridge = reachBridge()
    const serial = ++generation.current

    if (!current || !who || !id || !bridge) {
      setState({ key: current, view: { status: 'idle' } })

      return
    }

    setState({ key: current, view: { status: 'loading' } })

    void bridge
      .read(id, who)
      .catch((): AssistantReachFailure => ({ ok: false, code: 'unavailable' }))
      .then(result => {
        if (serial !== generation.current || latest.current.key !== current) {
          return
        }

        if (result.ok) {
          setState({ key: current, view: result.policy.supported ? { status: 'ready', policy: result.policy } : { status: 'hidden' } })
        } else {
          setState({ key: current, view: { status: assistantReachReadOutcome(result) } })
        }
      })
  }, [])

  useEffect(() => {
    load()

    return () => {
      // Unmount or a new account/assistant: every answer still in flight is now stale.
      generation.current += 1
    }
  }, [key, load])

  const update = useCallback(
    async (input: Omit<AssistantReachUpdateInput, 'assistantId'>): Promise<AssistantReachUpdateResult> => {
      const { identity: who, key: current, valid: id } = latest.current
      const bridge = reachBridge()

      if (!current || !who || !id || !bridge) {
        return { ok: false, code: 'authentication' }
      }

      const serial = ++generation.current
      let result: AssistantReachUpdateResult

      try {
        result = await bridge.update({ ...input, assistantId: id }, who)
      } catch {
        result = { ok: false, code: 'unavailable' }
      }

      if (serial === generation.current && latest.current.key === current) {
        if (result.ok) {
          setState({ key: current, view: { status: 'ready', policy: result.policy } })
        } else if (result.code === 'conflict') {
          // Someone else changed the policy: show what is stored now.
          load()
        }
      }

      return result
    },
    [load]
  )

  const view = state.key === key && key ? state.view : key ? { status: 'loading' as const } : { status: 'idle' as const }

  return { view, refresh: load, update }
}

interface BlocksScopeState {
  status: 'loading' | 'ready' | 'hidden' | 'error'
  blocks: readonly AssistantReachBlockEntry[]
  serial: number
}

interface BlocksStoreState {
  account: string
  scopes: Readonly<Record<string, BlocksScopeState>>
}

/**
 * Persistent block status hydrated from `GET /agents/:assistantId/contacts/blocks` (#1229), fenced per
 * account + assistant + generation. Scopes clear when their last live subscriber unmounts so reloads and
 * re-opens always hydrate fresh from Shell.
 */
const $blocks = atom<BlocksStoreState>({ account: '', scopes: {} })
const activeBlockSubscribers = new Map<string, number>()
let nextBlocksSerial = 0

function blocksScopeToView(scope: BlocksScopeState): AssistantReachBlocksView {
  return scope.status === 'ready' ? { status: 'ready', blocks: scope.blocks } : { status: scope.status }
}

function loadAssistantReachBlocks(
  account: string,
  assistantId: string,
  identity: { userId: string; deviceId: string }
): void {
  const bridge = reachBridge()

  if (!bridge || typeof bridge.listBlocks !== 'function') {
    return
  }

  const serial = ++nextBlocksSerial
  const previous = $blocks.get()
  const scopes = previous.account === account ? { ...previous.scopes } : {}
  scopes[assistantId] = { status: 'loading', blocks: [], serial }
  $blocks.set({ account, scopes })

  void bridge
    .listBlocks(assistantId, identity)
    .catch((): AssistantReachFailure => ({ ok: false, code: 'unavailable' }))
    .then(result => {
      const current = $blocks.get()
      const scope = current.scopes[assistantId]

      // Stale account, assistant unmounted, or a newer load/mutation superseded this response: drop it.
      if (current.account !== account || !scope || scope.serial !== serial) {
        return
      }

      const nextScope: BlocksScopeState = result.ok
        ? { status: 'ready', blocks: result.blocks, serial }
        : { status: assistantReachReadOutcome(result), blocks: [], serial }

      $blocks.set({
        account,
        scopes: { ...current.scopes, [assistantId]: nextScope }
      })
    })
}

function upsertBlockEntry(
  entries: readonly AssistantReachBlockEntry[],
  visitorMxid: string,
  blockAllAssistants: boolean
): AssistantReachBlockEntry[] {
  const existing = entries.find(entry => entry.visitorMxid === visitorMxid)
  const next: AssistantReachBlockEntry = {
    visitorMxid,
    visitorPrincipal: existing?.visitorPrincipal ?? '',
    blockAllAssistants,
    blockedAt: existing?.blockedAt ?? new Date().toISOString()
  }

  return existing
    ? entries.map(entry => (entry.visitorMxid === visitorMxid ? next : entry))
    : [...entries, next]
}

function reconcileBlockedEntry(
  account: string,
  assistantId: string,
  visitorMxid: string,
  blockAllAssistants: boolean
): void {
  const previous = $blocks.get()
  const scopes = previous.account === account ? { ...previous.scopes } : {}
  const serial = ++nextBlocksSerial
  const target = scopes[assistantId]

  if (target) {
    scopes[assistantId] = {
      status: 'ready',
      blocks: upsertBlockEntry(target.blocks, visitorMxid, blockAllAssistants),
      serial
    }
  } else if (activeBlockSubscribers.has(`${account}|${assistantId}`)) {
    scopes[assistantId] = {
      status: 'ready',
      blocks: upsertBlockEntry([], visitorMxid, blockAllAssistants),
      serial
    }
  }

  if (blockAllAssistants) {
    for (const [id, scope] of Object.entries(scopes)) {
      if (id !== assistantId && scope.status === 'ready') {
        scopes[id] = {
          status: 'ready',
          blocks: upsertBlockEntry(scope.blocks, visitorMxid, true),
          serial: ++nextBlocksSerial
        }
      }
    }
  }

  $blocks.set({ account, scopes })
}

function reconcileUnblockedEntry(
  account: string,
  assistantId: string,
  visitorMxid: string,
  clearAllAssistants: boolean
): void {
  const previous = $blocks.get()

  if (previous.account !== account) {
    return
  }

  const scopes = { ...previous.scopes }
  const target = scopes[assistantId]
  const wasGlobal = target?.blocks.some(entry => entry.visitorMxid === visitorMxid && entry.blockAllAssistants) ?? false

  if (target) {
    scopes[assistantId] = {
      status: 'ready',
      blocks: target.blocks.filter(entry => entry.visitorMxid !== visitorMxid),
      serial: ++nextBlocksSerial
    }
  }

  if (clearAllAssistants || wasGlobal) {
    for (const [id, scope] of Object.entries(scopes)) {
      if (id !== assistantId && scope.status === 'ready') {
        scopes[id] = {
          status: 'ready',
          blocks: scope.blocks.filter(entry => entry.visitorMxid !== visitorMxid),
          serial: ++nextBlocksSerial
        }
      }
    }
  }

  $blocks.set({ account, scopes })
}

export interface UseAssistantReachBlocks {
  view: AssistantReachBlocksView
  refresh(): void
}

export function useAssistantReachBlocks(
  snapshot: MatrixSnapshot,
  assistantId: string | undefined
): UseAssistantReachBlocks {
  const store = useStore($blocks)
  const identity = identityOf(snapshot)
  const valid = isValidAssistantReachAssistantId(assistantId) ? assistantId : undefined
  const account = identity ? `${identity.userId}|${identity.deviceId}` : ''
  const hasListBlocks = typeof reachBridge()?.listBlocks === 'function'
  const key = account && valid && hasListBlocks ? `${account}|${valid}` : ''
  const latest = useRef({ account, identity, valid })
  latest.current = { account, identity, valid }

  useEffect(() => {
    if (!key || !identity || !valid) {
      if ($blocks.get().account && $blocks.get().account !== account) {
        $blocks.set({ account, scopes: {} })
      }

      return
    }

    const nextCount = (activeBlockSubscribers.get(key) ?? 0) + 1
    activeBlockSubscribers.set(key, nextCount)
    const current = $blocks.get()

    if (nextCount === 1 || current.account !== account || !current.scopes[valid]) {
      loadAssistantReachBlocks(account, valid, identity)
    }

    return () => {
      const remaining = (activeBlockSubscribers.get(key) ?? 1) - 1

      if (remaining > 0) {
        activeBlockSubscribers.set(key, remaining)

        return
      }

      activeBlockSubscribers.delete(key)
      const state = $blocks.get()

      if (state.account === account && Object.hasOwn(state.scopes, valid)) {
        const scopes = { ...state.scopes }
        delete scopes[valid]
        $blocks.set({ account, scopes })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, account])

  const refresh = useCallback(() => {
    const { account: whoKey, identity: who, valid: id } = latest.current

    if (!whoKey || !who || !id) {
      return
    }

    loadAssistantReachBlocks(whoKey, id, who)
  }, [])

  const view: AssistantReachBlocksView =
    !key || !valid
      ? { status: 'idle' }
      : store.account === account && store.scopes[valid]
        ? blocksScopeToView(store.scopes[valid])
        : { status: 'loading' }

  return { view, refresh }
}

export interface UseAssistantReachBlockEntry {
  view: AssistantReachBlocksView
  entry: AssistantReachBlockEntry | undefined
  refresh(): void
}

export function useAssistantReachBlockEntry(
  snapshot: MatrixSnapshot,
  assistantId: string | undefined,
  visitorMxid: string
): UseAssistantReachBlockEntry {
  const { view, refresh } = useAssistantReachBlocks(snapshot, assistantId)
  const entry = view.status === 'ready' ? view.blocks.find(item => item.visitorMxid === visitorMxid) : undefined

  return { view, entry, refresh }
}

export function useAssistantReachBlocked(snapshot: MatrixSnapshot, assistantId: string | undefined, visitorMxid: string): boolean {
  const { entry } = useAssistantReachBlockEntry(snapshot, assistantId, visitorMxid)

  return Boolean(entry)
}

/**
 * One block from the person card. The server's receipt is recorded only if the same account is still signed
 * in; the caller decides whether its dialog is still there to show the outcome.
 */
export async function blockFromAssistant(
  snapshot: MatrixSnapshot,
  input: { assistantId: string; visitorMxid: string; blockAllAssistants: boolean },
  currentAccount: () => string
): Promise<AssistantReachBlockResult> {
  const identity = identityOf(snapshot)
  const bridge = reachBridge()

  if (!identity || !bridge) {
    return { ok: false, code: 'authentication' }
  }

  const account = `${identity.userId}|${identity.deviceId}`
  let result: AssistantReachBlockResult

  try {
    result = await bridge.block(input, identity)
  } catch {
    result = { ok: false, code: 'unavailable' }
  }

  if (result.ok && currentAccount() === account) {
    reconcileBlockedEntry(account, input.assistantId, result.receipt.visitorMxid, result.receipt.blockAllAssistants)
  }

  return result
}

/**
 * One unblock from the person card or assistant card (#1229). Never applies an optimistic unblocked state:
 * reconciles strictly from the server's honest `{blocked, unblocked, blockedAllAssistants}` read-back.
 */
export async function unblockFromAssistant(
  snapshot: MatrixSnapshot,
  input: AssistantReachUnblockInput,
  currentAccount: () => string
): Promise<AssistantReachUnblockResult> {
  const identity = identityOf(snapshot)
  const bridge = reachBridge()

  if (!identity || !bridge) {
    return { ok: false, code: 'authentication' }
  }

  if (typeof bridge.unblock !== 'function') {
    return { ok: false, code: 'unsupported' }
  }

  const account = `${identity.userId}|${identity.deviceId}`
  let result: AssistantReachUnblockResult

  try {
    result = await bridge.unblock(input, identity)
  } catch {
    result = { ok: false, code: 'unavailable' }
  }

  if (result.ok && currentAccount() === account) {
    if (result.receipt.blocked) {
      // Server honestly reported a remaining block (e.g. active global blockAllAssistants): keep blocked!
      reconcileBlockedEntry(account, input.assistantId, result.receipt.visitorMxid, result.receipt.blockedAllAssistants)
    } else {
      reconcileUnblockedEntry(account, input.assistantId, result.receipt.visitorMxid, input.unblockAllAssistants === true)
    }
  }

  return result
}

export function assistantReachAccountKey(snapshot: MatrixSnapshot): string {
  const identity = identityOf(snapshot)

  return identity ? `${identity.userId}|${identity.deviceId}` : ''
}
