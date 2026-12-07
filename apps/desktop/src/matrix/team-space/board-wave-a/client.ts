import { atom } from 'nanostores'

import {
  matrixBoardWaveABridge,
  type WaveAAnswers,
  type WaveACommand,
  type WaveAOperation,
  type WaveAResult
} from '../../../../shared/matrix-team-space-board-wave-a'

/**
 * The renderer's typed seam onto `atumMatrix.companies.boardWaveA`. Main already validated the command and
 * parsed the answer; this only narrows the answer's type by operation. Without the bridge (an older preload)
 * every call answers `missing`, which keeps the existing board.
 */
type CommandOf<C, O> = C extends { operation: infer P } ? (O extends P ? Omit<C, 'operation'> & { operation: O } : never) : never

/** The command shape for one operation (block and unblock share a shape, as do link and unlink). */
export type WaveACommandOf<O extends WaveAOperation> = CommandOf<WaveACommand, O>

export interface WaveAClient {
  call<C extends WaveACommand>(command: C): Promise<WaveAResult<WaveAAnswers[C['operation']]>>
}

export function boardWaveABridge() {
  if (typeof window === 'undefined') {
    return undefined
  }

  const matrix = (window as unknown as { atumMatrix?: { companies?: unknown } }).atumMatrix

  return matrixBoardWaveABridge(matrix?.companies)
}

export function waveAClient(companyId: string): WaveAClient {
  return {
    async call(command) {
      const bridge = boardWaveABridge()

      if (!bridge) {
        return { ok: false, error: 'missing' }
      }

      try {
        return (await bridge.call({ companyId, command })) as WaveAResult<never>
      } catch {
        return { ok: false, error: 'unavailable' }
      }
    }
  }
}

/**
 * What a grouped read last said about the route, per account and company (the workspace's company scope):
 * `on` serves Wave A, `off` keeps the old board. Remembered for the session so switching tabs never flashes
 * the wrong board; every mount re-probes quietly. Another account on the same company never inherits it.
 */
export type WaveAAvailability = 'on' | 'off'
export const $waveAAvailability = atom<Readonly<Record<string, WaveAAvailability>>>({})

export function rememberWaveAAvailability(scope: string, value: WaveAAvailability): void {
  const current = $waveAAvailability.get()

  if (current[scope] !== value) {
    $waveAAvailability.set({ ...current, [scope]: value })
  }
}

/**
 * Card answers carry no read time, and approval decisions leave `card.revision` unchanged, so revision alone
 * cannot tell a fresher answer from a stale one. Every card read is stamped with the order it was issued in;
 * of two answers at the same revision, the later-issued one wins.
 */
let fetchSequence = 0
const cardTokens = new WeakMap<object, number>()

export function nextWaveAFetchToken(): number {
  fetchSequence += 1

  return fetchSequence
}

export function stampWaveACards<T extends object>(cards: readonly T[], token: number): void {
  for (const card of cards) {
    cardTokens.set(card, token)
  }
}

export function waveACardToken(card: object): number {
  return cardTokens.get(card) ?? 0
}

export function newRequestId(): string {
  return globalThis.crypto.randomUUID()
}
