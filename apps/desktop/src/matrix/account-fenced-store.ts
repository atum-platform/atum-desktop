import { atom, type WritableAtom } from 'nanostores'

import type { MatrixIdentity } from '../../shared/matrix'

import { $matrixHandleDirectoryEnabled, $matrixHandles, matrixHandleAccount } from './person-handles'

/**
 * Account-generation-fenced `nanostores` state container shared by renderer stores
 * (`peer-bots`, `guest-intro`, `agent-attribution`, `contacts`, `assistant-reach`).
 *
 * Guarantees synchronous wipe on account switch, device change, or sign-out, and
 * monotonically increments `generation` so late async responses from prior scopes
 * are discarded fail-closed.
 */
export type AccountFencedState<TSlice extends object> = {
  owner: string
  deviceId: string
  generation: number
} & TSlice

export interface AccountFencedStoreOptions<TSlice extends object, TBridge> {
  /** Produces a fresh empty domain slice on init and every reset. */
  initialSlice: () => TSlice
  /** Resolves the default preload bridge (e.g. `window.atumMatrix?.peerBots`). */
  resolveDefaultBridge: () => TBridge | undefined
  /**
   * When true, synchronizes account resets with `$matrixHandles` and
   * `$matrixHandleDirectoryEnabled` (used by handle-aware singleton stores).
   * Standalone factory stores (e.g. `contacts`) leave this false.
   */
  syncWithHandles?: boolean
  /**
   * Optional hook invoked synchronously on every reset BEFORE the new atom state is published,
   * so the owning store can clear in-flight maps, timers, or locks in lockstep.
   */
  onReset?: (context: { owner: string; deviceId: string; generation: number; handleGeneration: number }) => void
}

export interface AccountFencedStore<TSlice extends object, TBridge> {
  readonly $store: WritableAtom<AccountFencedState<TSlice>>
  get(): AccountFencedState<TSlice>
  sync(): AccountFencedState<TSlice>
  bindOwner(identity: MatrixIdentity | null | undefined): number
  reset(owner?: string, deviceId?: string): number
  isCurrent(generation: number): boolean
  update(generation: number, updater: (current: AccountFencedState<TSlice>) => AccountFencedState<TSlice>): boolean
  identity(state?: AccountFencedState<TSlice>): MatrixIdentity | undefined
  bridge(explicit?: TBridge): TBridge | undefined
  setBridgeOverride(bridge: TBridge | undefined): void
}

export function createAccountFencedStore<TSlice extends object, TBridge>(
  options: AccountFencedStoreOptions<TSlice, TBridge>
): AccountFencedStore<TSlice, TBridge> {
  const syncHandles = options.syncWithHandles === true
  let generationCounter = 0
  let handleGenerationSeen = syncHandles ? matrixHandleAccount().generation : 0
  let bridgeOverride: TBridge | undefined

  const makeState = (owner: string, deviceId: string, generation: number): AccountFencedState<TSlice> => ({
    owner,
    deviceId,
    generation,
    ...options.initialSlice()
  })

  const initialOwner = syncHandles ? matrixHandleAccount().owner : ''
  const $store = atom<AccountFencedState<TSlice>>(makeState(initialOwner, '', generationCounter))

  const resetInternal = (owner: string, deviceId: string, handleGeneration: number): number => {
    generationCounter += 1
    handleGenerationSeen = handleGeneration
    options.onReset?.({ owner, deviceId, generation: generationCounter, handleGeneration })
    $store.set(makeState(owner, deviceId, generationCounter))

    return generationCounter
  }

  const sync = (): AccountFencedState<TSlice> => {
    if (syncHandles) {
      const account = matrixHandleAccount()

      if (handleGenerationSeen !== account.generation) {
        resetInternal(account.owner, '', account.generation)
      }
    }

    return $store.get()
  }

  if (syncHandles) {
    $matrixHandles.listen(() => {
      void sync()
    })

    $matrixHandleDirectoryEnabled.listen(enabled => {
      if (!enabled) {
        const account = matrixHandleAccount()
        const current = $store.get()
        resetInternal(account.owner, current.deviceId, account.generation)
      }
    })
  }

  return {
    $store,

    get(): AccountFencedState<TSlice> {
      return $store.get()
    },

    sync,

    bindOwner(identity: MatrixIdentity | null | undefined): number {
      const current = sync()
      const nextOwner = identity?.userId ?? ''
      const nextDeviceId = identity?.deviceId ?? ''

      if (current.owner !== nextOwner || current.deviceId !== nextDeviceId) {
        return resetInternal(nextOwner, nextDeviceId, syncHandles ? matrixHandleAccount().generation : 0)
      }

      return current.generation
    },

    reset(owner = '', deviceId = ''): number {
      return resetInternal(owner, deviceId, syncHandles ? matrixHandleAccount().generation : 0)
    },

    isCurrent(generation: number): boolean {
      return $store.get().generation === generation
    },

    update(
      generation: number,
      updater: (current: AccountFencedState<TSlice>) => AccountFencedState<TSlice>
    ): boolean {
      const current = $store.get()

      if (current.generation !== generation) {
        return false
      }

      $store.set(updater(current))

      return true
    },

    identity(state = $store.get()): MatrixIdentity | undefined {
      return state.owner && state.deviceId ? { userId: state.owner, deviceId: state.deviceId } : undefined
    },

    bridge(explicit?: TBridge): TBridge | undefined {
      if (explicit !== undefined) {
        return explicit
      }

      if (bridgeOverride !== undefined) {
        return bridgeOverride
      }

      try {
        return options.resolveDefaultBridge()
      } catch {
        return undefined
      }
    },

    setBridgeOverride(bridge: TBridge | undefined): void {
      bridgeOverride = bridge
    }
  }
}
