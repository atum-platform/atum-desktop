import { readJson, removeDurably, writeFileDurably } from './files'

export const WORK_PORT_RECORD_VERSION = 1
export const MAX_WORK_PORT_HISTORY = 16

export interface WorkPortHistoryEntry {
  port: number
  lastUsedAt: string
}

export interface WorkPortRecord {
  version: 1
  preferred: number
  history: WorkPortHistoryEntry[]
}

export function isValidLoopbackPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535
}

export function portFromLoopbackOrigin(origin: string): number | undefined {
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/u.exec(origin)
  if (!match) {
    return undefined
  }

  const port = Number(match[1])

  return isValidLoopbackPort(port) ? port : undefined
}

export function readWorkPort(path: string): WorkPortRecord | undefined {
  let raw: unknown

  try {
    raw = readJson(path)
  } catch {
    return undefined
  }

  if (!raw || typeof raw !== 'object') {
    return undefined
  }

  const record = raw as Record<string, unknown>

  if (record.version !== WORK_PORT_RECORD_VERSION || !isValidLoopbackPort(record.preferred)) {
    return undefined
  }

  const history: WorkPortHistoryEntry[] = []
  const seen = new Set<number>()

  if (Array.isArray(record.history)) {
    for (const item of record.history) {
      if (!item || typeof item !== 'object') {
        continue
      }

      const row = item as Record<string, unknown>
      if (!isValidLoopbackPort(row.port) || typeof row.lastUsedAt !== 'string' || seen.has(row.port)) {
        continue
      }

      seen.add(row.port)
      history.push({ port: row.port, lastUsedAt: row.lastUsedAt })
      if (history.length >= MAX_WORK_PORT_HISTORY) {
        break
      }
    }
  }

  return {
    version: WORK_PORT_RECORD_VERSION,
    preferred: record.preferred,
    history
  }
}

export function recordWorkPort(path: string, port: number, now: Date = new Date()): WorkPortRecord {
  if (!isValidLoopbackPort(port)) {
    throw new RangeError('invalid_work_port')
  }

  const previous = readWorkPort(path)
  const timestamp = now.toISOString()
  const history: WorkPortHistoryEntry[] = [
    { port, lastUsedAt: timestamp },
    ...(previous?.history.filter(entry => entry.port !== port) ?? [])
  ].slice(0, MAX_WORK_PORT_HISTORY)

  const next: WorkPortRecord = {
    version: WORK_PORT_RECORD_VERSION,
    preferred: port,
    history
  }

  writeFileDurably(path, JSON.stringify(next, null, 2) + '\n')

  return next
}

export function removeWorkPort(path: string): void {
  removeDurably(path)
}
