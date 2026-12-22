/**
 * The owner's saved Mac order (`atum.work-route/1.9` `work_relay_priority_read` / `_set`). A preference, never a grant:
 * it only orders Macs that may already answer with the owner's AI plan. An empty order is Automatic, and only the
 * platform's own word makes it so: a read or write that failed is its error, never an empty order.
 */
export const WORK_RELAY_PRIORITY_MAX = 16

export interface WorkRelayPriority {
  /** 0 until the owner first saves an order. The next write must name the revision it was made from. */
  revision: number
  /** Full device service ids, first tried first. */
  deviceOrder: readonly string[]
}

/** The platform's refusals. The status crosses with its code, so a conflict is never read as an outage. */
export const WORK_RELAY_PRIORITY_ERRORS = {
  400: 'invalid',
  403: 'denied',
  409: 'matrix_conflict',
  503: 'unavailable'
} as const
export type WorkRelayPriorityStatus = keyof typeof WORK_RELAY_PRIORITY_ERRORS

export interface WorkRelayPriorityFailure {
  ok: false
  status: WorkRelayPriorityStatus
  code: (typeof WORK_RELAY_PRIORITY_ERRORS)[WorkRelayPriorityStatus]
}

/** A value, not a thrown error: Electron keeps only an error's message across the window's request. */
export type WorkRelayPriorityResult = ({ ok: true } & WorkRelayPriority) | WorkRelayPriorityFailure

/** One of the owner's enrolled Macs, with only what a source actually said about it. */
export interface WorkOwnerMac {
  id: string
  /** The owner's own name for it, from the device registry. Never a hostname or an id. */
  name?: string
  thisMac: boolean
  /** Absent when no source said. An unreachable Mac is not evidence of anything else about it. */
  liveness?: 'online' | 'sleeping' | 'offline'
  /** From that Mac's own Work floor record. Absent when it could not be read. */
  companyOnly?: boolean
}

export type WorkOwnerMacsResult = { ok: true; macs: readonly WorkOwnerMac[] } | { ok: false }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

export function workRelayPriorityFailure(status: WorkRelayPriorityStatus): WorkRelayPriorityFailure {
  return { ok: false, status, code: WORK_RELAY_PRIORITY_ERRORS[status] }
}

/** 0 to 16 unique canonical device ids, or null. */
export function parseWorkRelayDeviceOrder(value: unknown): string[] | null {
  return Array.isArray(value) && value.length <= WORK_RELAY_PRIORITY_MAX &&
    value.every((id): id is string => typeof id === 'string' && UUID.test(id)) && new Set(value).size === value.length
    ? [...value]
    : null
}

export function isWorkRelayPriorityRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** The platform's reply, exactly: a shape this version does not know is not an order. */
export function parseWorkRelayPriority(value: unknown): WorkRelayPriority | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) {
    return null
  }

  const row = value as Record<string, unknown>
  const deviceOrder = parseWorkRelayDeviceOrder(row.deviceOrder)

  return isWorkRelayPriorityRevision(row.revision) && deviceOrder && (row.revision > 0 || deviceOrder.length === 0)
    ? { revision: row.revision, deviceOrder }
    : null
}

/** A Mac's place in the order, from 1, matched on its whole id. Undefined for a Mac the owner did not place. */
export function workRelayPriorityRank(priority: WorkRelayPriority | undefined, id: string): number | undefined {
  const index = priority?.deviceOrder.indexOf(id) ?? -1

  return index < 0 ? undefined : index + 1
}

/** Placed Macs first, by rank. The rest keep the order they came in. */
export function sortByWorkRelayRank<T extends { priorityRank?: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (a.priorityRank ?? Infinity) === (b.priorityRank ?? Infinity)
    ? 0
    : (a.priorityRank ?? Infinity) - (b.priorityRank ?? Infinity))
}
