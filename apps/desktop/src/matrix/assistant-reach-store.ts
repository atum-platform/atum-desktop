import { useStore } from '@nanostores/react'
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

import { createAccountFencedStore } from './account-fenced-store'
import { agentRuntimePrincipal } from './agent-runtime-principal'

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

// A mutation receipt only supplies these two fields. Never invent a principal or timestamp.
type BlockStatus = Pick<AssistantReachBlockEntry, 'visitorMxid' | 'blockAllAssistants'>

export type AssistantReachBlocksView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'hidden' }
  | { status: 'error' }
  | { status: 'ready'; blocks: readonly BlockStatus[] }

function reachBridge(): MatrixAssistantReachBridge | undefined {
  return blocksFencedStore.bridge()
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
  return agentRuntimePrincipal(agent)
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
  blocks: readonly BlockStatus[]
  serial: number
}

/**
 * Persistent block status hydrated from `GET /agents/:assistantId/contacts/blocks` (#1229), fenced per
 * account + assistant + generation. Scopes clear when their last live subscriber unmounts so reloads and
 * re-opens always hydrate fresh from Shell.
 */
const blocksFencedStore = createAccountFencedStore<
  { scopes: Readonly<Record<string, BlocksScopeState>> },
  MatrixAssistantReachBridge
>({
  initialSlice: () => ({ scopes: {} }),
  resolveDefaultBridge: () => (typeof window === 'undefined' ? undefined : window.atumMatrix?.assistantReach),
  syncWithHandles: false
})
const $blocks = blocksFencedStore.$store
const activeBlockSubscribers = new Map<string, number>()
let nextBlocksSerial = 0

function blocksAccountOf(state: { owner: string; deviceId: string }): string {
  return state.owner && state.deviceId ? `${state.owner}|${state.deviceId}` : ''
}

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
  const generation = blocksFencedStore.bindOwner(identity)
  blocksFencedStore.update(generation, current => ({
    ...current,
    scopes: { ...current.scopes, [assistantId]: { status: 'loading', blocks: [], serial } }
  }))

  void bridge
    .listBlocks(assistantId, identity)
    .catch((): AssistantReachFailure => ({ ok: false, code: 'unavailable' }))
    .then(result => {
      const current = $blocks.get()
      const scope = current.scopes[assistantId]

      // Stale account, assistant unmounted, or a newer load/mutation superseded this response: drop it.
      if (current.generation !== generation || blocksAccountOf(current) !== account || !scope || scope.serial !== serial) {
        return
      }

      const nextScope: BlocksScopeState = result.ok
        ? { status: 'ready', blocks: effectiveBlocks(result.blocks), serial }
        : { status: assistantReachReadOutcome(result), blocks: [], serial }

      blocksFencedStore.update(generation, state => ({
        ...state,
        scopes: { ...state.scopes, [assistantId]: nextScope }
      }))
    })
}

function upsertBlockEntry(
  entries: readonly BlockStatus[],
  visitorMxid: string,
  blockAllAssistants: boolean
): BlockStatus[] {
  const existing = entries.find(entry => entry.visitorMxid === visitorMxid)
  const next = { visitorMxid, blockAllAssistants }

  return existing
    ? entries.map(entry => (entry.visitorMxid === visitorMxid ? next : entry))
    : [...entries, next]
}

// 0645 can return both rows for one visitor, in either order. A global block always wins.
function effectiveBlocks(entries: readonly AssistantReachBlockEntry[]): AssistantReachBlockEntry[] {
  const byVisitor = new Map<string, AssistantReachBlockEntry>()

  for (const entry of entries) {
    if (!byVisitor.has(entry.visitorMxid) || entry.blockAllAssistants) {
      byVisitor.set(entry.visitorMxid, entry)
    }
  }

  return [...byVisitor.values()]
}

// Match the server's owner/visitor serialization across both cards and all assistants.
const pendingBlockWrites = new Set<string>()

async function changeBlock<T extends AssistantReachBlockResult | AssistantReachUnblockResult>(
  snapshot: MatrixSnapshot,
  input: { assistantId: string; visitorMxid: string },
  currentAccount: () => string,
  send: (bridge: MatrixAssistantReachBridge, identity: { userId: string; deviceId: string }) => Promise<T>,
  clearAll = false
): Promise<T | AssistantReachFailure> {
  const identity = identityOf(snapshot)
  const account = assistantReachAccountKey(snapshot)
  const bridge = reachBridge()

  if (!identity || !bridge || currentAccount() !== account || blocksAccountOf($blocks.get()) !== account) {
    return { ok: false, code: 'authentication' }
  }

  const { assistantId, visitorMxid } = input
  const key = JSON.stringify([account, visitorMxid])

  if (pendingBlockWrites.has(key)) {
    return { ok: false, code: 'conflict' }
  }

  const started = nextBlocksSerial
  pendingBlockWrites.add(key)
  let result: T

  try {
    result = await send(bridge, identity)
  } catch {
    return { ok: false, code: 'unavailable' }
  } finally {
    pendingBlockWrites.delete(key)
  }

  const current = $blocks.get()

  if (blocksAccountOf(current) !== account) {
    return result
  }

  if (!result.ok) {
    const target = current.scopes[assistantId]

    if (target && target.serial <= started && assistantReachReadOutcome(result) === 'hidden') {
      blocksFencedStore.update(current.generation, state => ({
        ...state,
        scopes: { ...state.scopes, [assistantId]: { status: 'hidden', blocks: [], serial: ++nextBlocksSerial } }
      }))
    }

    return result
  }

  const receipt = result.receipt
  const blocked = 'blocked' in receipt ? receipt.blocked : true
  const global = 'blockedAllAssistants' in receipt ? receipt.blockedAllAssistants : receipt.blockAllAssistants
  const scopes = { ...current.scopes }
  const reload: string[] = []

  for (const [id, scope] of Object.entries(scopes)) {
    if (scope.status === 'hidden' || (id !== assistantId && !global && !clearAll)) {
      continue
    }

    // An overlapping GET can have sampled before the write. Never synthesize a complete
    // list from one receipt, or replay an old dialog's result into a remounted card.
    if (scope.status === 'loading' || scope.serial > started || currentAccount() !== account) {
      reload.push(id)
    } else if (scope.status === 'ready') {
      scopes[id] = {
        ...scope,
        blocks: blocked
          ? upsertBlockEntry(scope.blocks, visitorMxid, global)
          : scope.blocks.filter(entry => entry.visitorMxid !== visitorMxid)
      }
    }
  }

  blocksFencedStore.update(current.generation, state => ({ ...state, scopes }))

  for (const id of reload) {
    loadAssistantReachBlocks(account, id, identity)
  }

  return result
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
  const subscribed = useRef('')

  useEffect(() => {
    if (!key || !identity || !valid) {
      if (blocksAccountOf($blocks.get()) && blocksAccountOf($blocks.get()) !== account) {
        blocksFencedStore.bindOwner(identity)
      }

      return
    }

    subscribed.current = key
    const nextCount = (activeBlockSubscribers.get(key) ?? 0) + 1
    activeBlockSubscribers.set(key, nextCount)
    const current = $blocks.get()

    if (nextCount === 1 || blocksAccountOf(current) !== account || !current.scopes[valid]) {
      loadAssistantReachBlocks(account, valid, identity)
    }

    return () => {
      subscribed.current = ''
      const remaining = (activeBlockSubscribers.get(key) ?? 1) - 1

      if (remaining > 0) {
        activeBlockSubscribers.set(key, remaining)

        return
      }

      activeBlockSubscribers.delete(key)
      const state = $blocks.get()

      if (blocksAccountOf(state) === account && Object.hasOwn(state.scopes, valid)) {
        const scopes = { ...state.scopes }
        delete scopes[valid]
        blocksFencedStore.update(state.generation, currentState => ({ ...currentState, scopes }))
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, account])

  const userId = identity?.userId
  const deviceId = identity?.deviceId
  const refresh = useCallback(() => {
    if (key && subscribed.current === key && blocksAccountOf($blocks.get()) === account && valid && userId && deviceId) {
      loadAssistantReachBlocks(account, valid, { userId, deviceId })
    }
  }, [account, key, valid, userId, deviceId])

  const view: AssistantReachBlocksView =
    !key || !valid
      ? { status: 'idle' }
      : blocksAccountOf(store) === account && store.scopes[valid]
        ? blocksScopeToView(store.scopes[valid])
        : { status: 'loading' }

  return { view, refresh }
}

export interface UseAssistantReachBlockEntry {
  view: AssistantReachBlocksView
  entry: BlockStatus | undefined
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

export function blockFromAssistant(
  snapshot: MatrixSnapshot,
  input: { assistantId: string; visitorMxid: string; blockAllAssistants: boolean },
  currentAccount: () => string
): Promise<AssistantReachBlockResult> {
  return changeBlock(snapshot, input, currentAccount, (bridge, identity) => bridge.block(input, identity))
}

export function unblockFromAssistant(
  snapshot: MatrixSnapshot,
  input: AssistantReachUnblockInput,
  currentAccount: () => string
): Promise<AssistantReachUnblockResult> {
  return changeBlock(
    snapshot,
    input,
    currentAccount,
    (bridge, identity) => typeof bridge.unblock === 'function'
      ? bridge.unblock(input, identity)
      : Promise.resolve({ ok: false, code: 'unsupported' } as const),
    input.unblockAllAssistants
  )
}

export function assistantReachAccountKey(snapshot: MatrixSnapshot): string {
  const identity = identityOf(snapshot)

  return identity ? `${identity.userId}|${identity.deviceId}` : ''
}
