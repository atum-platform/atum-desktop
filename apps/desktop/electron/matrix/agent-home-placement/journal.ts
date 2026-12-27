/**
 * What this Mac remembers about an agent's home between restarts, in the device's encrypted store.
 *
 * Everything the platform decides (who the home is, which generation is selected) is read from the
 * platform; this journal holds only what the platform cannot know about this Mac: which checkpoint
 * it had reserved, which move it was part of and how far it got, which epoch it last activated the
 * agent at, and whether it has ever seen the agent under the placement model (`managed`).
 * A journal that cannot be read is treated as no journal: every step it guards re-reads the platform,
 * and the platform's reservation and move are idempotent by id, so a lost journal costs a retry, never
 * a wrong effect.
 */
import path from 'node:path'

import { z } from 'zod'

import type { CheckpointReason } from './contract'
import { isSha256, isUuid } from './contract'

export type CheckpointPhase = 'reserved' | 'captured' | 'sealed' | 'uploaded' | 'committing'

export interface JournalCheckpoint {
  checkpointId: string
  reason: CheckpointReason
  phase: CheckpointPhase
  startedAt: number
  generation?: number
  parentGeneration?: number
  homeEpoch?: number
  manifestSha256?: string
  /** The capture's content digest, kept so a commit that landed before a crash can be recognised and recorded. */
  contentSha256?: string
  /** What the home looked like to the cheap change check when it was captured (see `lastFingerprint`). */
  fingerprintSha256?: string
  /**
   * The sealed archive this checkpoint uploads, recorded the moment it is complete and before any byte of it leaves: where
   * it is staged, how long it is, and its SHA-256. A restart that finds the reservation again checks those exact bytes
   * against this record and uploads them (the platform holds one archive per reservation, and may hold this one already);
   * it never seals a second archive for the same reservation.
   */
  sealed?: { path: string; bytes: number; sha256: string }
}

/** The Mac's part in one move, from the source's drain to the target's activation. */
export type MoveRole = 'source' | 'target'

export type MovePhase =
  /** Source: the move was seen; no new work is admitted. */
  | 'draining'
  /** Source: the final checkpoint is committed and the drain acknowledged. */
  | 'drained'
  /** Target: the selected generation is being fetched and verified without writes. */
  | 'verifying'
  /** Target: the portable import was authenticated before the move commit. */
  | 'imported'
  /** Target: the move committed and its enrollment/local home is being created. */
  | 'materializing'
  /** Target: the selected generation is being fetched and restored. */
  | 'restoring'
  /** Target: restored and verified; waiting to commit the move. */
  | 'restored'
  /** Target: the commit was sent; the answer was not seen. */
  | 'committing'
  /** Target: the move is committed; this Mac is the home and is activating. */
  | 'activating'

export interface JournalMove {
  moveId: string
  idempotencyKey: string
  role: MoveRole
  phase: MovePhase
  /** The home epoch and revision the platform's move names; the commit is a CAS on them. */
  expectedHomeEpoch: number
  expectedPlacementRevision: number
  generation?: number
  /** The job id the source's drain acknowledgement and its final checkpoint are both fenced by. */
  operationId?: string
  startedAt: number
  /** Failed tries at the step this phase is waiting on, so a move that cannot finish is ended, not retried for ever. */
  attempts?: number
  /** When the move was last seen ready for its target to commit, on this Mac's clock. */
  readySince?: number
  /** Target archive restored at this epoch; startup retries must not overwrite it. */
  restoredEpoch?: number
  /** Startup was issued after the model gate passed; do not select or restart again on journal recovery. */
  activationStarted?: boolean
  /** Owner-accepted source recovery, without a source acknowledgement. */
  forced?: boolean
  /** When the source's drain was acknowledged: a checkpoint reserved before it is dead, one after it is the move's. */
  ackedAt?: number
}

export interface HomeJournal {
  v: 1
  agent: string
  /** Seen under the placement model (an epoch beyond the first, or a move): the platform is the authority. */
  managed: boolean
  /**
   * This Mac is not the home of the agent (it moved away, or was never the home of a managed agent) and must not
   * run it. Kept here so a restart, before the platform has been asked, still leaves the agent stopped.
   */
  standDown?: true
  /**
   * The saved home-default model is not (yet) this Mac's own, so the agent takes no turn: kept here so a restart, before
   * the platform has been asked, still leaves it stopped (`holds.ts`). Lifted only when the choice is applied here.
   */
  modelHold?: true
  /** The home epoch this Mac last activated the agent at. */
  activatedEpoch?: number
  homeId?: string
  checkpoint?: JournalCheckpoint
  move?: JournalMove
  /** The newest committed generation this Mac captured or restored, so an unchanged home is not captured again. */
  lastGeneration?: number
  lastContentSha256?: string
  /**
   * The cheap fingerprint (paths, sizes and modification times of what a capture carries) the home had when that
   * generation was captured or restored: the checkpoint cadence compares the home's fingerprint now with it to
   * tell whether anything changed, without capturing.
   */
  lastFingerprint?: string
  lastCommittedAt?: number
}

export interface JournalStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const JOURNAL_KEY_PREFIX = 'agent-home-journal-v1:'

const nonNegIntSchema = z.number().int().min(0).refine(Number.isSafeInteger)
const uuidSchema = z.string().refine(isUuid)
const sha256Schema = z.string().refine(isSha256)
const optionalInt = nonNegIntSchema.optional().catch(undefined)
const optionalUuid = uuidSchema.optional().catch(undefined)
const optionalSha256 = sha256Schema.optional().catch(undefined)
const optionalTrue = z.literal(true).optional().catch(undefined)

const sealedSchema = z.strictObject({
  path: z.string().min(1).max(4096).refine(value => path.isAbsolute(value)),
  bytes: nonNegIntSchema.refine(value => value >= 1),
  sha256: sha256Schema
})

const checkpointSchema = z.object({
  checkpointId: uuidSchema,
  reason: z.enum(['cadence_dirty', 'idle', 'manual', 'move_drain']),
  phase: z.enum(['reserved', 'captured', 'sealed', 'uploaded', 'committing']),
  startedAt: nonNegIntSchema,
  generation: optionalInt,
  parentGeneration: optionalInt,
  homeEpoch: optionalInt,
  manifestSha256: optionalSha256,
  contentSha256: optionalSha256,
  fingerprintSha256: optionalSha256,
  sealed: sealedSchema.optional().catch(undefined)
})

const moveSchema = z.object({
  moveId: uuidSchema,
  idempotencyKey: uuidSchema,
  role: z.enum(['source', 'target']),
  phase: z.enum([
    'draining',
    'drained',
    'verifying',
    'imported',
    'materializing',
    'restoring',
    'restored',
    'committing',
    'activating'
  ]),
  expectedHomeEpoch: nonNegIntSchema,
  expectedPlacementRevision: nonNegIntSchema,
  startedAt: nonNegIntSchema,
  generation: optionalInt,
  operationId: optionalUuid,
  attempts: optionalInt,
  readySince: optionalInt,
  activationStarted: optionalTrue,
  forced: optionalTrue,
  restoredEpoch: optionalInt,
  ackedAt: optionalInt
})

const journalSchema = z.object({
  v: z.literal(1),
  agent: z.string(),
  managed: z.boolean(),
  standDown: optionalTrue,
  modelHold: optionalTrue,
  activatedEpoch: optionalInt,
  homeId: optionalUuid,
  checkpoint: checkpointSchema.optional().catch(undefined),
  move: moveSchema.optional().catch(undefined),
  lastGeneration: optionalInt,
  lastContentSha256: optionalSha256,
  lastFingerprint: optionalSha256,
  lastCommittedAt: optionalInt
})

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T
}

export function emptyJournal(agent: string): HomeJournal {
  return { v: 1, agent, managed: false }
}

export class AgentHomeJournal {
  constructor(private readonly store: JournalStore) {}

  read(agent: string): HomeJournal {
    let raw: string | null = null

    try {
      raw = this.store.getItem(`${JOURNAL_KEY_PREFIX}${agent}`)
    } catch {
      return emptyJournal(agent)
    }

    if (!raw) {
      return emptyJournal(agent)
    }

    try {
      const parsed = journalSchema.safeParse(JSON.parse(raw))

      if (!parsed.success || parsed.data.agent !== agent) {
        return emptyJournal(agent)
      }

      const data = parsed.data

      return stripUndefined({
        ...data,
        checkpoint: data.checkpoint ? stripUndefined(data.checkpoint) : undefined,
        move: data.move ? stripUndefined(data.move) : undefined
      }) as HomeJournal
    } catch {
      return emptyJournal(agent)
    }
  }

  /** Applies a change and stores it durably before returning; the new journal is returned. */
  update(agent: string, change: (journal: HomeJournal) => HomeJournal | void): HomeJournal {
    const draft = structuredClone(this.read(agent))
    const changed = change(draft)
    const next: HomeJournal = changed ? changed : draft
    this.store.setItem(`${JOURNAL_KEY_PREFIX}${agent}`, JSON.stringify(next))

    return next
  }

  clear(agent: string): void {
    this.store.removeItem(`${JOURNAL_KEY_PREFIX}${agent}`)
  }
}
