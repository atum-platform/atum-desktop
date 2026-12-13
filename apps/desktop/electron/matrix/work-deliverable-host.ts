import { randomUUID } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { readJson, writeFileDurably } from '../work/session/files'
import { workSessionPaths } from '../work/session/paths'
import { Serial } from '../work/session/serial'
import {
  parseWorkDeliverableId,
  type WorkDeliverableId,
  type WorkDeliverableReply,
  type WorkDeliverableStatus
} from '../work/sidecar/deliverable-contract'

import {
  isValidPlacementReceipt,
  isValidReplaceIntent,
  parseWorkDeliverableResult,
  type WorkDeliverablePlacementReceipt,
  type WorkDeliverableReplaceIntent,
  type WorkDeliverableResult,
  type WorkDeliverables,
  type WorkDeliverableScope
} from './work-deliverable'

interface WorkDeliverableRunRecord {
  runId: string
  outputRoot: string
  scope?: WorkDeliverableScope
  result?: WorkDeliverableResult
  status?: WorkDeliverableStatus
  replaced?: boolean
  fallbackSibling?: boolean
}

export interface WorkDeliverableRecord extends WorkDeliverableId {
  ownerKey: string
  outputRoot: string
  scope?: WorkDeliverableScope
  result?: WorkDeliverableResult
  status?: WorkDeliverableStatus
  /** Durable placement receipt (`contentSha256` + `driveRevision`) authorizing conditional replace pre-checks. */
  placementReceipt?: WorkDeliverablePlacementReceipt
  /** Durable intent persisted before conditional replace commit and marked `pending_reconcile` on ambiguous responses. */
  replaceIntent?: WorkDeliverableReplaceIntent
  /** Per-run records for multi-revision artifacts sharing one `artifactId` within one `threadId`. */
  runs?: Record<string, WorkDeliverableRunRecord>
}

interface WorkDeliverableOwner {
  key: string
  root: string
}

function recordPath(owner: WorkDeliverableOwner, artifactId: string) {
  return path.join(workSessionPaths(owner).work, 'deliverable-receipts', artifactId + '.json')
}

function isRecordShape(value: unknown): value is WorkDeliverableRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {return false}
  const candidate = value as Partial<WorkDeliverableRecord>

  return typeof candidate.ownerKey === 'string' && candidate.ownerKey.length > 0 &&
    typeof candidate.artifactId === 'string' && candidate.artifactId.length > 0 &&
    typeof candidate.threadId === 'string' && candidate.threadId.length > 0 &&
    typeof candidate.runId === 'string' && candidate.runId.length > 0 &&
    typeof candidate.outputRoot === 'string' && candidate.outputRoot.length > 0
}

function getRunRecord(record: WorkDeliverableRecord, runId: string): WorkDeliverableRunRecord | undefined {
  if (record.runs && Object.hasOwn(record.runs, runId)) {
    return record.runs[runId]
  }

  if (record.runId === runId) {
    return {
      runId: record.runId,
      outputRoot: record.outputRoot,
      scope: record.scope,
      result: record.result,
      status: record.status
    }
  }

  return undefined
}

function ensureRuns(record: WorkDeliverableRecord): Record<string, WorkDeliverableRunRecord> {
  const runs: Record<string, WorkDeliverableRunRecord> = { ...(record.runs ?? {}) }

  if (!Object.hasOwn(runs, record.runId)) {
    runs[record.runId] = {
      runId: record.runId,
      outputRoot: record.outputRoot,
      ...(record.scope ? { scope: record.scope } : {}),
      ...(record.result ? { result: record.result } : {}),
      ...(record.status ? { status: record.status } : {})
    }
  }

  return runs
}

function readRecordForPin(
  owner: WorkDeliverableOwner,
  id: WorkDeliverableId
): { state: 'missing' } | { state: 'corrupt' } | { state: 'valid'; record: WorkDeliverableRecord } {
  let raw: unknown

  try {
    raw = readJson(recordPath(owner, id.artifactId))
  } catch {
    return { state: 'corrupt' }
  }

  if (raw === undefined) {return { state: 'missing' }}

  if (!isRecordShape(raw)) {return { state: 'corrupt' }}

  if (raw.ownerKey !== owner.key || raw.artifactId !== id.artifactId || raw.threadId !== id.threadId) {
    throw new Error('work_deliverable_identity_changed')
  }

  return { state: 'valid', record: raw }
}

function readRecordAndRun(
  owner: WorkDeliverableOwner,
  id: WorkDeliverableId
): { record: WorkDeliverableRecord; run: WorkDeliverableRunRecord } | undefined {
  const raw = readJson(recordPath(owner, id.artifactId))

  if (raw === undefined) {return undefined}

  if (!isRecordShape(raw) || raw.ownerKey !== owner.key ||
      raw.artifactId !== id.artifactId || raw.threadId !== id.threadId) {
    throw new Error('work_deliverable_identity_changed')
  }

  const run = getRunRecord(raw, id.runId)

  if (!run) {
    throw new Error('work_deliverable_identity_changed')
  }

  return { record: raw, run }
}

function withRunUpdated(
  record: WorkDeliverableRecord,
  run: WorkDeliverableRunRecord
): WorkDeliverableRecord {
  const runs = ensureRuns(record)
  runs[run.runId] = run

  return {
    ...record,
    ...(record.runId === run.runId
      ? {
          outputRoot: run.outputRoot,
          ...(run.scope ? { scope: run.scope } : {}),
          ...(run.result ? { result: run.result } : {}),
          ...(run.status ? { status: run.status } : {})
        }
      : {}),
    runs
  }
}

function privateOutputRoot(owner: WorkDeliverableOwner, artifactId: string, value: unknown): string | undefined {
  const scratch = path.join(workSessionPaths(owner).home, 'scratch')

  if (typeof value !== 'string' || !path.isAbsolute(value) || path.normalize(value) !== value ||
      path.dirname(path.dirname(value)) !== scratch || path.basename(value) !== '.work-output-' + artifactId) {
    return undefined
  }

  const stat = lstatSync(value)

  if (stat.isDirectory() && stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0 && realpathSync(value) === value) {
    return value
  }
}

/** Owns admission and replay for the current Work account's private sidecar. */
export class WorkDeliverableHost {
  private readonly serial = new Serial()

  constructor(
    private readonly receiver: WorkDeliverables | undefined,
    private readonly eligibleAgents: () => Promise<string[]>
  ) {}

  message(
    owner: WorkDeliverableOwner, value: unknown, current: () => boolean, signal: AbortSignal
  ): Promise<WorkDeliverableReply | undefined> {
    const id = parseWorkDeliverableId(value)

    if (!id || !value || typeof value !== 'object' || !('type' in value)) {return Promise.resolve(undefined)}
    const { artifactId } = id

    switch (value.type) {
      case 'work-deliverable-pin':
        return this.serial.run(async () => {
          if (!current() || !('outputRoot' in value)) {return false}
          const outputRoot = privateOutputRoot(owner, artifactId, value.outputRoot)

          if (!outputRoot) {return false}
          const existing = readRecordForPin(owner, id)

          if (existing.state === 'valid') {
            const existingRun = getRunRecord(existing.record, id.runId)

            if (existingRun) {
              return existingRun.outputRoot === outputRoot && Boolean(existingRun.scope)
            }
          }

          const agents = [...new Set(await this.eligibleAgents())]

          if (!current()) {return false}
          // Standalone S1 has no bound assistant. A sole active assistant is the only implicit destination.
          const placementId = randomUUID()

          const scope = agents.length === 1
            ? await this.receiver?.pin(artifactId, agents[0], outputRoot, { placementId, threadId: id.threadId })
            : undefined

          if (!current()) {return false}

          if (existing.state === 'valid') {
            const runRecord: WorkDeliverableRunRecord = {
              runId: id.runId,
              outputRoot,
              ...(scope ? { scope } : {})
            }

            const nextRecord = withRunUpdated(existing.record, runRecord)

            // Drop corrupt sub-fields rather than carrying them forward.
            if (nextRecord.placementReceipt && !isValidPlacementReceipt(nextRecord.placementReceipt)) {
              delete nextRecord.placementReceipt
            }

            if (nextRecord.replaceIntent && !isValidReplaceIntent(nextRecord.replaceIntent)) {
              delete nextRecord.replaceIntent
            }

            writeFileDurably(recordPath(owner, artifactId), JSON.stringify(nextRecord))

            return Boolean(scope)
          }

          // Fresh artifact or corrupt receipt: start cleanly with no prior placementReceipt so
          // placement falls back safely to Desktop's exclusive `Name (2)` behavior.
          const initialRun: WorkDeliverableRunRecord = {
            runId: id.runId,
            outputRoot,
            ...(scope ? { scope } : {})
          }

          const freshRecord: WorkDeliverableRecord = {
            ...id,
            ownerKey: owner.key,
            outputRoot,
            ...(scope ? { scope } : {}),
            runs: { [id.runId]: initialRun }
          }

          writeFileDurably(recordPath(owner, artifactId), JSON.stringify(freshRecord))

          return Boolean(scope)
        }).catch(() => false).then(accepted => ({ type: 'work-deliverable-pinned', artifactId, accepted }))

      case 'work-deliverable-settled':
        return this.serial.run<WorkDeliverableStatus>(async () => {
          if (!current()) {return { state: 'cancelled' }}
          let loaded: { record: WorkDeliverableRecord; run: WorkDeliverableRunRecord } | undefined

          try {
            loaded = readRecordAndRun(owner, id)
          } catch {
            return { state: 'invalid' }
          }

          const result = 'result' in value ? parseWorkDeliverableResult(value.result) : undefined

          if (!loaded || !result || (loaded.run.result && loaded.run.result.path !== result.path)) {
            return { state: 'invalid' }
          }

          const file = recordPath(owner, artifactId)
          let latestRecord = loaded.record
          let latestRun: WorkDeliverableRunRecord = loaded.run

          if (!latestRun.result) {
            latestRun = { ...latestRun, result }
            latestRecord = withRunUpdated(latestRecord, latestRun)
            writeFileDurably(file, JSON.stringify(latestRecord))
          }

          if (!latestRun.scope || !this.receiver) {
            const status = { state: 'drive_unavailable' as const }

            if (current()) {
              latestRun = { ...latestRun, result, status }
              latestRecord = withRunUpdated(latestRecord, latestRun)
              writeFileDurably(file, JSON.stringify(latestRecord))
            }

            return status
          }

          const validIntent = latestRecord.replaceIntent &&
            isValidReplaceIntent(latestRecord.replaceIntent) &&
            latestRecord.replaceIntent.runId === id.runId
            ? latestRecord.replaceIntent
            : undefined

          // Replay of an already-completed conditional replacement verifies the live receipt idempotently.
          if (latestRun.replaced && latestRun.status?.state === 'saved' && !validIntent &&
              latestRecord.placementReceipt && isValidPlacementReceipt(latestRecord.placementReceipt)) {
            const checked = await this.receiver.statusWithReceipt(
              latestRun.scope, result, latestRecord.placementReceipt, signal, { replaced: true, threadId: id.threadId }
            )

            if (current()) {
              if (checked.receipt) {
                latestRecord = { ...latestRecord, placementReceipt: checked.receipt }
              }

              latestRun = { ...latestRun, result, status: checked.status }
              latestRecord = withRunUpdated(latestRecord, latestRun)
              writeFileDurably(file, JSON.stringify(latestRecord))
            }

            return checked.status
          }

          const validPriorReceipt = !latestRun.fallbackSibling &&
            (latestRun.runId !== latestRecord.runId || Boolean(validIntent)) &&
            latestRecord.placementReceipt &&
            isValidPlacementReceipt(latestRecord.placementReceipt)
            ? latestRecord.placementReceipt
            : undefined

          const persistReplaceIntent = (intent: WorkDeliverableReplaceIntent | undefined) => {
            if (!current()) {return}

            if (intent) {
              latestRecord = { ...latestRecord, replaceIntent: intent }
            } else {
              const { replaceIntent: _removed, ...rest } = latestRecord
              latestRecord = rest
            }

            writeFileDurably(file, JSON.stringify(latestRecord))
          }

          const persistPlacementReceipt = (receipt: WorkDeliverablePlacementReceipt) => {
            if (!current()) {return}
            latestRecord = { ...latestRecord, placementReceipt: receipt }
            writeFileDurably(file, JSON.stringify(latestRecord))
          }

          const outcome = await this.receiver.receiveWithReceipt(latestRun.scope, result, signal, current, {
            threadId: id.threadId,
            runId: id.runId,
            priorReceipt: validPriorReceipt,
            replaceIntent: validIntent,
            persistReplaceIntent,
            persistPlacementReceipt
          })

          if (current()) {
            latestRun = {
              ...latestRun,
              result,
              status: outcome.status,
              ...(outcome.replaced ? { replaced: true } : {}),
              ...(outcome.fallbackSibling ? { fallbackSibling: true } : {})
            }

            if (outcome.receipt && (outcome.replaced || (!latestRecord.placementReceipt && !outcome.fallbackSibling))) {
              latestRecord = { ...latestRecord, placementReceipt: outcome.receipt }
            }

            latestRecord = withRunUpdated(latestRecord, latestRun)
            writeFileDurably(file, JSON.stringify(latestRecord))
          }

          return outcome.status
        }).catch(() => ({ state: 'retry' as const })).then(status => ({ type: 'work-deliverable-ack', artifactId, status }))

      default:
        return Promise.resolve(undefined)
    }
  }

  status(owner: WorkDeliverableOwner, value: unknown): Promise<WorkDeliverableStatus | null> {
    const id = parseWorkDeliverableId(value)

    if (!id) {return Promise.resolve(null)}

    return this.serial.run<WorkDeliverableStatus | null>(async () => {
      const loaded = readRecordAndRun(owner, id)

      if (!loaded?.run.result) {return null}

      const { record, run } = loaded

      if (!this.receiver || !run.scope) {return { state: 'drive_unavailable' }}

      const file = recordPath(owner, id.artifactId)

      const validIntent = record.replaceIntent &&
        isValidReplaceIntent(record.replaceIntent) &&
        record.replaceIntent.runId === id.runId
        ? record.replaceIntent
        : undefined

      if (validIntent) {
        let latestRecord = record

        const outcome = await this.receiver.receiveWithReceipt(run.scope, run.result, undefined, () => true, {
          threadId: id.threadId,
          runId: id.runId,
          priorReceipt: record.placementReceipt && isValidPlacementReceipt(record.placementReceipt)
            ? record.placementReceipt
            : undefined,
          replaceIntent: validIntent,
          persistReplaceIntent: intent => {
            if (intent) {
              latestRecord = { ...latestRecord, replaceIntent: intent }
            } else {
              const { replaceIntent: _removed, ...rest } = latestRecord
              latestRecord = rest
            }

            writeFileDurably(file, JSON.stringify(latestRecord))
          },
          persistPlacementReceipt: receipt => {
            latestRecord = { ...latestRecord, placementReceipt: receipt }
            writeFileDurably(file, JSON.stringify(latestRecord))
          }
        })

        const nextRun: WorkDeliverableRunRecord = {
          ...run,
          status: outcome.status,
          ...(outcome.replaced ? { replaced: true } : {}),
          ...(outcome.fallbackSibling ? { fallbackSibling: true } : {})
        }

        if (outcome.receipt && (outcome.replaced || (!latestRecord.placementReceipt && !outcome.fallbackSibling))) {
          latestRecord = { ...latestRecord, placementReceipt: outcome.receipt }
        }

        latestRecord = withRunUpdated(latestRecord, nextRun)
        writeFileDurably(file, JSON.stringify(latestRecord))

        return outcome.status
      }

      const checked = await this.receiver.statusWithReceipt(
        run.scope, run.result, record.placementReceipt, undefined, { replaced: run.replaced, threadId: id.threadId }
      )

      if (checked.status.state === 'saved' && checked.receipt &&
          ((!record.placementReceipt && !run.fallbackSibling) || run.replaced)) {
        const updatedRecord = withRunUpdated(
          { ...record, placementReceipt: checked.receipt },
          { ...run, status: checked.status }
        )

        writeFileDurably(file, JSON.stringify(updatedRecord))
      }

      return checked.status.state === 'retry' && run.status?.state === 'no_room' ? run.status : checked.status
    }).catch(() => null)
  }

  learningDocument(owner: WorkDeliverableOwner, value: unknown): string | undefined {
    const id = parseWorkDeliverableId(value)

    if (!id) {return undefined}

    try {
      const loaded = readRecordAndRun(owner, id)

      if (!loaded?.run.result || privateOutputRoot(owner, id.artifactId, loaded.run.outputRoot) === undefined) {
        return undefined
      }

      const result = path.join(loaded.run.outputRoot, loaded.run.result.path)

      if (result.startsWith(loaded.run.outputRoot + path.sep) &&
          realpathSync(result) === result && lstatSync(result).isFile()) {
        return result
      }
    } catch {
      return undefined
    }
  }

  async open(owner: WorkDeliverableOwner, value: unknown, current: () => boolean): Promise<boolean> {
    const id = parseWorkDeliverableId(value)

    if (!id || !current()) {return false}

    try {
      const loaded = readRecordAndRun(owner, id)

      if (!this.receiver || !loaded?.run.scope || !loaded.run.result) {return false}
      const preview = Boolean(value && typeof value === 'object' && 'asset' in value && value.asset === 'preview')
      await this.receiver.openWithReceipt(
        loaded.run.scope,
        loaded.run.result,
        loaded.record.placementReceipt,
        current,
        preview,
        Boolean(loaded.run.replaced)
      )

      return true
    } catch {
      return false
    }
  }
}
