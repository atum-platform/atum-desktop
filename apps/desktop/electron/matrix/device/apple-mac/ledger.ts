/**
 * Durable per-owner local write ledger (`effect_id`) for `atum.apple-mac/1`.
 *
 * State machine (`write_effect`):
 *   pending --saved-------------------> done
 *   pending --not_saved---------------> done
 *   pending --save_threw--------------> outcome_unknown
 *   pending --launch_found_pending----> outcome_unknown
 *   pending --jxa_timeout_after_write-> outcome_unknown
 *
 * `done` and `outcome_unknown` are terminal. Atomic 0600 JSON persistence per owner.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  APPLE_MAC_PARAMS,
  type AppleMacOp,
  type AppleMacResponseEnvelope,
  canonicalArgsDigest
} from './contract'

export type WriteEffectState = 'pending' | 'done' | 'outcome_unknown'

export type WriteEffectEvent =
  | 'saved'
  | 'not_saved'
  | 'save_threw'
  | 'launch_found_pending'
  | 'jxa_timeout_after_write'

export interface LedgerBeginFacts {
  readonly record: 'absent' | WriteEffectState
  readonly completion: boolean
  readonly completions_begun_for_owner_turn: number
  readonly ledger_full: boolean
  readonly same_write?: boolean
}

export type LedgerBeginDecision =
  | 'proceed'
  | 'replay'
  | 'outcome_unknown'
  | 'conflict'
  | 'limit_reached'
  | 'unavailable'

/** Pure `write_effect` transition table. Returns `null` for illegal transitions. */
export function transitionWriteEffect(state: WriteEffectState, event: WriteEffectEvent): WriteEffectState | null {
  if (state !== 'pending') {
    return null
  }

  switch (event) {
    case 'saved':
    case 'not_saved':
      return 'done'

    case 'save_threw':
    case 'launch_found_pending':
    case 'jxa_timeout_after_write':
      return 'outcome_unknown'
  }
}

/** Pure decision table matching `vector.ledger-begin` in `atum.apple-mac/1`. */
export function evaluateLedgerBegin(facts: LedgerBeginFacts): LedgerBeginDecision {
  if (facts.record !== 'absent') {
    if (facts.same_write === false) {
      return 'conflict'
    }

    if (facts.record === 'done') {
      return 'replay'
    }

    return 'outcome_unknown'
  }

  if (facts.completion && facts.completions_begun_for_owner_turn >= APPLE_MAC_PARAMS.completions_per_owner_turn_max) {
    return 'limit_reached'
  }

  if (facts.ledger_full) {
    return 'unavailable'
  }

  return 'proceed'
}

export interface AppleMacWriteRecord {
  readonly effect_id: string
  readonly owner_id: string
  readonly owner_turn_id: string
  readonly op: AppleMacOp
  readonly args_digest: string
  readonly state: WriteEffectState
  readonly created_at: number
  readonly updated_at: number
  readonly response?: AppleMacResponseEnvelope
}

interface PersistedLedgerFile {
  readonly v: 1
  readonly owner_id: string
  readonly records: Record<string, AppleMacWriteRecord>
}

export interface AppleMacWriteLedgerOptions {
  /** Directory storing per-owner 0600 ledger JSON files. */
  readonly directory: string
  /** Owner identifier (scoped per enrolled owner). */
  readonly ownerId: string
  /** Maximum retained entries before rejecting new writes with `unavailable`. */
  readonly maxEntries?: number
  readonly now?: () => number
}

export type AppleMacLedgerBeginResult =
  | { readonly decision: 'proceed'; readonly record: AppleMacWriteRecord }
  | { readonly decision: 'replay'; readonly record: AppleMacWriteRecord }
  | { readonly decision: 'outcome_unknown'; readonly record: AppleMacWriteRecord }
  | { readonly decision: 'conflict' }
  | { readonly decision: 'limit_reached' }
  | { readonly decision: 'unavailable' }

function ownerFileSlug(ownerId: string): string {
  return createHash('sha256').update(ownerId, 'utf8').digest('hex').slice(0, 24)
}

export class AppleMacWriteLedger {
  private readonly filePath: string
  private readonly maxEntries: number
  private readonly now: () => number
  private readonly records = new Map<string, AppleMacWriteRecord>()
  private loadedInode?: bigint
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: AppleMacWriteLedgerOptions) {
    this.maxEntries = options.maxEntries ?? 4_000
    this.now = options.now ?? (() => Date.now())
    this.filePath = path.join(options.directory, `apple-mac-ledger-${ownerFileSlug(options.ownerId)}.json`)
  }

  path(): string {
    return this.filePath
  }

  /** Serializes every ledger operation per owner so lookup, completion count, and reservation are atomic. */
  private serialize<T>(work: () => T): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.then(
      () => undefined,
      () => undefined
    )

    return next
  }

  private ensureLoaded(): void {
    // All mutations run synchronously in the single-instance main process. A
    // previous account generation may still finish a write after a switch.
    const stat = statSync(this.filePath, { bigint: true, throwIfNoEntry: false })

    if (!stat) {
      if (this.records.size) {throw new Error('apple_ledger_missing')}

      return
    }

    if (stat.ino === this.loadedInode) {return}

    const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedLedgerFile>

    if (parsed?.v !== 1 || parsed.owner_id !== this.options.ownerId ||
        !parsed.records || typeof parsed.records !== 'object' || Array.isArray(parsed.records)) {
      throw new Error('apple_ledger_invalid')
    }

    const entries = Object.entries(parsed.records)

    for (const [key, entry] of entries) {
      if (!entry || entry.effect_id !== key || entry.owner_id !== this.options.ownerId ||
          typeof entry.owner_turn_id !== 'string' || typeof entry.op !== 'string' ||
          !/^[a-f0-9]{64}$/.test(entry.args_digest) ||
          !['pending', 'done', 'outcome_unknown'].includes(entry.state)) {
        throw new Error('apple_ledger_invalid')
      }
    }

    this.records.clear()
    for (const [key, entry] of entries) {this.records.set(key, entry)}
    this.loadedInode = stat.ino
  }

  private persist(): void {
    mkdirSync(this.options.directory, { recursive: true, mode: 0o700 })

    const payload: PersistedLedgerFile = {
      v: 1,
      owner_id: this.options.ownerId,
      records: Object.fromEntries(this.records.entries())
    }

    const tmpPath = `${this.filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`
    this.loadedInode = undefined

    try {
      writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true })
      renameSync(tmpPath, this.filePath)
      this.loadedInode = statSync(this.filePath, { bigint: true }).ino
    } catch (error) {
      try {
        unlinkSync(tmpPath)
      } catch {
        // Ignore missing temp file.
      }

      throw error
    }
  }

  /**
   * Crash recovery on launch: every `pending` entry transitions to terminal
   * `outcome_unknown` via `launch_found_pending`.
   */
  reconcileOnLaunch(): Promise<number> {
    return this.serialize(() => {
      this.ensureLoaded()
      let reconciled = 0
      const ts = this.now()

      for (const [effectId, record] of this.records.entries()) {
        if (record.state === 'pending') {
          const nextState = transitionWriteEffect(record.state, 'launch_found_pending')

          if (nextState) {
            this.records.set(effectId, {
              ...record,
              state: nextState,
              updated_at: ts,
              response: undefined
            })
            reconciled += 1
          }
        }
      }

      if (reconciled > 0) {
        this.persist()
      }

      return reconciled
    })
  }

  /** Inspects a write record (for recorded-write honesty checks). */
  lookup(input: {
    readonly effect_id: string
    readonly owner_turn_id: string
    readonly op: AppleMacOp
    readonly args: Record<string, unknown>
  }): Promise<{ readonly record: 'absent' | WriteEffectState; readonly same_write?: boolean; readonly entry?: AppleMacWriteRecord }> {
    return this.serialize(() => {
      this.ensureLoaded()
      const existing = this.records.get(input.effect_id)

      if (!existing) {
        return { record: 'absent' }
      }

      const digest = canonicalArgsDigest(input.args)
      const sameWrite =
        existing.owner_turn_id === input.owner_turn_id &&
        existing.op === input.op &&
        existing.args_digest === digest

      return { record: existing.state, same_write: sameWrite, entry: existing }
    })
  }

  /** Counts all begun `reminders.complete` writes for `owner_turn_id`, including `pending` and `outcome_unknown`. */
  private completionsBegunForTurn(ownerTurnId: string): number {
    let count = 0

    for (const record of this.records.values()) {
      if (record.owner_turn_id === ownerTurnId && record.op === 'reminders.complete') {
        count += 1
      }
    }

    return count
  }

  /** Selects the oldest terminal (`done` / `outcome_unknown`) record eligible for eviction. Never selects `pending`. */
  private oldestTerminalEntry(preferredExcludeTurnId: string): [string, AppleMacWriteRecord] | undefined {
    let bestOtherTurn: [string, AppleMacWriteRecord] | undefined
    let bestSameTurn: [string, AppleMacWriteRecord] | undefined

    for (const [id, record] of this.records.entries()) {
      if (record.state === 'pending') {
        continue
      }

      if (record.owner_turn_id !== preferredExcludeTurnId) {
        if (!bestOtherTurn || record.updated_at < bestOtherTurn[1].updated_at) {
          bestOtherTurn = [id, record]
        }
      } else if (!bestSameTurn || record.updated_at < bestSameTurn[1].updated_at) {
        bestSameTurn = [id, record]
      }
    }

    return bestOtherTurn ?? bestSameTurn
  }

  /**
   * Atomically evaluates `vector.ledger-begin` and, when `proceed`, durably writes
   * a `pending` record before returning.
   */
  begin(input: {
    readonly effect_id: string
    readonly owner_turn_id: string
    readonly op: AppleMacOp
    readonly args: Record<string, unknown>
  }): Promise<AppleMacLedgerBeginResult> {
    return this.serialize(() => {
      this.ensureLoaded()
      const existing = this.records.get(input.effect_id)
      const digest = canonicalArgsDigest(input.args)
      const sameWrite = existing
        ? existing.owner_turn_id === input.owner_turn_id &&
          existing.op === input.op &&
          existing.args_digest === digest
        : undefined
      const completions = this.completionsBegunForTurn(input.owner_turn_id)

      const evicted: [string, AppleMacWriteRecord][] = []

      if (
        !existing &&
        !(input.op === 'reminders.complete' && completions >= APPLE_MAC_PARAMS.completions_per_owner_turn_max)
      ) {
        while (this.records.size >= this.maxEntries) {
          const candidate = this.oldestTerminalEntry(input.owner_turn_id)

          if (!candidate) {
            break
          }

          this.records.delete(candidate[0])
          evicted.push(candidate)
        }
      }

      const decision = evaluateLedgerBegin({
        record: existing ? existing.state : 'absent',
        completion: input.op === 'reminders.complete',
        completions_begun_for_owner_turn: completions,
        ledger_full: this.records.size >= this.maxEntries,
        ...(sameWrite !== undefined ? { same_write: sameWrite } : {})
      })

      if (decision !== 'proceed') {
        for (const [id, record] of evicted) {
          this.records.set(id, record)
        }
      }

      if (decision === 'replay' && existing) {
        return { decision: 'replay', record: existing }
      }

      if (decision === 'outcome_unknown' && existing) {
        return { decision: 'outcome_unknown', record: existing }
      }

      if (decision === 'conflict') {
        return { decision: 'conflict' }
      }

      if (decision === 'limit_reached') {
        return { decision: 'limit_reached' }
      }

      if (decision === 'unavailable') {
        return { decision: 'unavailable' }
      }

      const ts = this.now()
      const created: AppleMacWriteRecord = {
        effect_id: input.effect_id,
        owner_id: this.options.ownerId,
        owner_turn_id: input.owner_turn_id,
        op: input.op,
        args_digest: digest,
        state: 'pending',
        created_at: ts,
        updated_at: ts
      }

      this.records.set(input.effect_id, created)

      try {
        this.persist()
      } catch {
        this.records.delete(input.effect_id)

        for (const [id, record] of evicted) {
          this.records.set(id, record)
        }

        return { decision: 'unavailable' }
      }

      return { decision: 'proceed', record: created }
    })
  }

  /** Transitions a `pending` record using the `write_effect` state machine and persists atomically. */
  finish(
    effectId: string,
    event: WriteEffectEvent,
    response?: AppleMacResponseEnvelope
  ): Promise<AppleMacWriteRecord | null> {
    return this.serialize(() => {
      this.ensureLoaded()
      const existing = this.records.get(effectId)

      if (!existing) {
        return null
      }

      const nextState = transitionWriteEffect(existing.state, event)

      if (!nextState) {
        return existing
      }

      const updated: AppleMacWriteRecord = {
        ...existing,
        state: nextState,
        updated_at: this.now(),
        ...(nextState === 'done' && response ? { response } : {})
      }

      this.records.set(effectId, updated)

      try {
        this.persist()
      } catch (error) {
        this.records.set(effectId, existing)
        throw error
      }

      return updated
    })
  }

  /** Returns the current size of the owner's ledger. */
  size(): Promise<number> {
    return this.serialize(() => {
      this.ensureLoaded()

      return this.records.size
    })
  }
}
