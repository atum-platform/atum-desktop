import { atom } from 'nanostores'

import type { MatrixWorkBridge } from '../../../shared/matrix-work'
import {
  WORK_RELAY_PRIORITY_MAX,
  type WorkOwnerMac,
  workRelayPriorityFailure,
  type WorkRelayPriorityResult
} from '../../../shared/matrix-work-priority'

export type MacPriorityBridge = Required<Pick<MatrixWorkBridge, 'readRelayPriority' | 'setRelayPriority' | 'readOwnerMacs'>>

/** An older main has no saved order to show or change. */
export function macPriorityBridge(work: MatrixWorkBridge | undefined): MacPriorityBridge | undefined {
  return work?.readRelayPriority && work.setRelayPriority && work.readOwnerMacs ? (work as MacPriorityBridge) : undefined
}

export interface MacPriorityReady {
  status: 'ready'
  /** The revision the shown order was confirmed at: what the next save is compared with. */
  revision: number
  order: readonly string[]
  macs: readonly WorkOwnerMac[]
  /** `saved` is the platform's receipt. It never says that an assistant already uses the order. */
  note?: 'saving' | 'saved' | 'conflict' | 'write_failed' | 'read_failed'
}

export type MacPriorityState = { status: 'loading' } | { status: 'denied' } | { status: 'error' } | MacPriorityReady

export type MacPriorityEdit =
  | { kind: 'up' | 'down' | 'remove'; id: string }
  | { kind: 'reset' }

/** The order an edit makes, or null when it changes nothing. A Mac that is not placed yet moves up into the last place. */
export function editMacOrder(order: readonly string[], edit: MacPriorityEdit): string[] | null {
  if (edit.kind === 'reset') {return order.length ? [] : null}
  const index = order.indexOf(edit.id)

  if (index < 0) {return edit.kind === 'up' && order.length < WORK_RELAY_PRIORITY_MAX ? [...order, edit.id] : null}

  if (edit.kind === 'remove') {return order.filter(id => id !== edit.id)}
  const to = edit.kind === 'up' ? index - 1 : index + 1

  if (to < 0 || to >= order.length) {return null}

  const next = [...order]

  ;[next[index], next[to]] = [next[to], next[index]]

  return next
}

const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index])

/** One account's Mac order while its section is open. Another account's section starts its own. */
export function createMacPriorityStore(bridge: MacPriorityBridge) {
  const $state = atom<MacPriorityState>({ status: 'loading' })
  let reads = 0
  let saving = false

  const readOrder = () => bridge.readRelayPriority().catch((): WorkRelayPriorityResult => workRelayPriorityFailure(503))

  const settle = (priority: WorkRelayPriorityResult, macs: readonly WorkOwnerMac[] | undefined) => {
    const shown = $state.get()
    const known = shown.status === 'ready' ? shown : undefined

    if (priority.ok === false) {
      if (priority.status === 403) {
        $state.set({ status: 'denied' })
      } else if (known) {
        // The last confirmed order stays. An order that could not be read is never shown as Automatic.
        $state.set({ ...known, note: 'read_failed' })
      } else {
        $state.set({ status: 'error' })
      }

      return
    }

    const directory = macs ?? known?.macs

    if (!directory) {
      $state.set({ status: 'error' })

      return
    }

    // A read that began before another change can finish after it.
    const stale = known && known.revision > priority.revision
    // What was said about the shown order still holds only while that order does.
    const kept = known && known.revision >= priority.revision && known.note !== 'read_failed' ? known.note : undefined

    $state.set({
      status: 'ready',
      revision: stale ? known.revision : priority.revision,
      order: stale ? known.order : priority.deviceOrder,
      macs: directory,
      ...(kept ? { note: kept } : {})
    })
  }

  const load = async (): Promise<void> => {
    if (saving) {return}
    const read = ++reads

    if ($state.get().status !== 'ready') {$state.set({ status: 'loading' })}

    const [priority, directory] = await Promise.all([
      readOrder(),
      bridge.readOwnerMacs().catch(() => ({ ok: false as const }))
    ])

    if (read !== reads) {return}
    settle(priority, directory.ok ? directory.macs : undefined)
  }

  const edit = async (change: MacPriorityEdit): Promise<void> => {
    const from = $state.get()

    if (saving || from.status !== 'ready') {return}

    // Already-ranked Macs can become company-only. They can be removed, never promoted.
    if ((change.kind === 'up' || change.kind === 'down') && from.macs.some(mac => mac.id === change.id && mac.companyOnly)) {return}
    const order = editMacOrder(from.order, change)

    if (!order) {return}
    saving = true
    reads++
    $state.set({ ...from, order, note: 'saving' })

    const result = await bridge.setRelayPriority(from.revision, order)
      .catch((): WorkRelayPriorityResult => workRelayPriorityFailure(503))

    if (result.ok) {
      saving = false
      $state.set({ ...from, revision: result.revision, order: result.deviceOrder, note: 'saved' })

      return
    }

    // Read what the platform holds before saying what happened: a lost answer may have been saved.
    const latest = await readOrder()
    saving = false

    if (latest.ok) {
      const moved = latest.revision !== from.revision

      $state.set({
        ...from, revision: latest.revision, order: latest.deviceOrder,
        note: !moved ? 'write_failed' : result.status !== 409 && sameOrder(latest.deviceOrder, order) ? 'saved' : 'conflict'
      })
    } else {
      // Nothing confirms the order now, so none is shown until a read succeeds.
      $state.set({ status: latest.status === 403 ? 'denied' : 'error' })
    }
  }

  return { $state, load, edit }
}
