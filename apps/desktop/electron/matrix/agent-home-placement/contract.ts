/**
 * The Mac side of `atum.agent-home/2.1` (frozen pack: `contracts/atum-agent-home-v2.1`, platform
 * `spec/agent-home/v2.1`, `@atum/protocol` 0.7.35 `agent-home-placement.ts`).
 *
 * One agent has exactly one writable home: the cloud, or one exact Mac `deviceServiceId`. The
 * platform owns the placement record, its epochs and its time. This module is the Mac's reading
 * and writing of that contract and nothing else: strict parsers for what the platform answers
 * (never repaired, anything else is `null`), the signed bytes of what this Mac says, and the
 * portable path grammar that decides what a checkpoint may carry.
 */
import { createHash } from 'node:crypto'

import { z } from 'zod'

import { canonicalJson } from '../device/canonical'

export const AGENT_HOME_PROFILE = 'atum.agent-home/2.1'
export const AGENT_HOME_WIRE_HEADER = 'Atum-Agent-Home-Wire'
export const AGENT_HOME_WIRE_VERSION = '2.1'

const NUL = String.fromCharCode(0)

/** `utf8("atum.agent-home/2.1" NUL action NUL canonicalJson(body without meta.signature))`. */
export const AGENT_HOME_SIGNING_DOMAIN = `${AGENT_HOME_PROFILE}${NUL}`

/** Every executor frame lives at most two hours (`executorAuthentication.expiry`). */
export const SIGNED_MESSAGE_MAX_MS = 7_200_000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const B64U_SHA256 = /^[A-Za-z0-9_-]{43}$/u
const B64U_SIGNATURE = /^[A-Za-z0-9_-]{86}$/u
const MATRIX_USER = /^@[!-9;-~]+:[!-~]+$/u

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)
export const isSha256 = (value: unknown): value is string => typeof value === 'string' && SHA256.test(value)
export const isKeyId = (value: unknown): value is string => typeof value === 'string' && B64U_SHA256.test(value)

const zUuid = z.string().regex(UUID)
const zSha256 = z.string().regex(SHA256)
const zKeyId = z.string().regex(B64U_SHA256)
const zSignature = z.string().regex(B64U_SIGNATURE)
const zMatrixUser = z.string().min(4).max(1024).regex(MATRIX_USER)
const zPositive = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zNonnegative = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

const parseWith = <T>(schema: z.ZodType<T>, value: unknown): T | null => {
  const result = schema.safeParse(value)

  return result.success ? result.data : null
}

// --------------------------------------------------------------------------------- placement

export type HomeLocation = { kind: 'cloud' } | { kind: 'mac'; deviceServiceId: string }

const HomeLocationSchema: z.ZodType<HomeLocation> = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('cloud') }),
  z.strictObject({ kind: z.literal('mac'), deviceServiceId: zUuid })
])

export const parseLocation = (value: unknown): HomeLocation | null => parseWith(HomeLocationSchema, value)

export function sameLocation(left: HomeLocation, right: HomeLocation): boolean {
  return (
    left.kind === right.kind &&
    (left.kind === 'cloud' ||
      left.deviceServiceId === (right as Extract<HomeLocation, { kind: 'mac' }>).deviceServiceId)
  )
}

export type MoveIntent = 'manual' | 'automatic_failover' | 'sleep_handoff' | 'go_home_when_idle'
export type MoveStatus = 'requested' | 'draining' | 'ready_to_commit' | 'committed' | 'aborted' | 'superseded'

const MoveIntentSchema = z.enum(['manual', 'automatic_failover', 'sleep_handoff', 'go_home_when_idle'])
const MoveStatusSchema = z.enum(['requested', 'draining', 'ready_to_commit', 'committed', 'aborted', 'superseded'])

export interface HomeMove {
  moveId: string
  idempotencyKey: string
  intent: MoveIntent
  status: MoveStatus
  source: HomeLocation
  target: HomeLocation
  expectedHomeEpoch: number
  expectedPlacementRevision: number
  requestedAtPlatform: number
}

const HomeMoveSchema: z.ZodType<HomeMove> = z
  .strictObject({
    moveId: zUuid,
    idempotencyKey: zUuid,
    intent: MoveIntentSchema,
    status: MoveStatusSchema,
    source: HomeLocationSchema,
    target: HomeLocationSchema,
    expectedHomeEpoch: zPositive,
    expectedPlacementRevision: zPositive,
    requestedAtPlatform: zNonnegative
  })
  .refine(row => !sameLocation(row.source, row.target))

export const parseMove = (value: unknown): HomeMove | null => parseWith(HomeMoveSchema, value)

export interface HomePlacement {
  ownerUserId: string
  agentPrincipal: string
  homeId: string
  location: HomeLocation
  homeEpoch: number
  placementRevision: number
  selectedGeneration: number
  rollbackFloorGeneration: number
  activeMove: HomeMove | null
  policyRevision: number
}

const HomePlacementSchema: z.ZodType<HomePlacement> = z
  .strictObject({
    ownerUserId: zMatrixUser,
    agentPrincipal: zUuid,
    homeId: zUuid,
    location: HomeLocationSchema,
    homeEpoch: zPositive,
    placementRevision: zPositive,
    selectedGeneration: zPositive,
    rollbackFloorGeneration: zPositive,
    activeMove: HomeMoveSchema.nullable(),
    policyRevision: zPositive
  })
  .refine(
    row =>
      row.selectedGeneration >= row.rollbackFloorGeneration &&
      (row.activeMove === null || row.activeMove.status !== 'committed')
  ) as z.ZodType<HomePlacement>

export const parsePlacement = (value: unknown): HomePlacement | null => parseWith(HomePlacementSchema, value)

// --------------------------------------------------------------------------------- the fence

/** The lease half of the fence: what a readiness report carries. */
export interface HomeLeaseFence {
  ownerUserId: string
  agentPrincipal: string
  homeId: string
  homeEpoch: number
  executorTerm: number
  leaseId: string
  leaseExpiresAtPlatform: number
}

export type HomeOperation = { kind: 'invocation' | 'job'; id: string }

/** The whole fence: the lease plus the invocation or job the effect belongs to. */
export interface HomeAuthorityFence extends HomeLeaseFence {
  operation: HomeOperation
}

const leaseFenceShape = {
  ownerUserId: zMatrixUser,
  agentPrincipal: zUuid,
  homeId: zUuid,
  homeEpoch: zPositive,
  executorTerm: zPositive,
  leaseId: zUuid,
  leaseExpiresAtPlatform: zNonnegative
}

const HomeLeaseFenceSchema: z.ZodType<HomeLeaseFence> = z.strictObject(leaseFenceShape)

const HomeAuthorityFenceSchema: z.ZodType<HomeAuthorityFence> = z.strictObject({
  ...leaseFenceShape,
  operation: z.strictObject({ kind: z.enum(['invocation', 'job']), id: zUuid })
})

export const validLeaseFence = (value: unknown): value is HomeLeaseFence => HomeLeaseFenceSchema.safeParse(value).success

export const validAuthorityFence = (value: unknown): value is HomeAuthorityFence =>
  HomeAuthorityFenceSchema.safeParse(value).success

// ---------------------------------------------------------------------------- the signed frame

export type HomeSignedAction =
  | 'MacJobFire'
  | 'MacJobOccurrence'
  | 'MacJobGrant'
  | 'MacJobSnapshot'
  | 'MacJobModel'
  | 'DrainAck'
  | 'CheckpointReserve'
  | 'CheckpointCommit'
  | 'ReadinessReport'
  // The archive and key routes (atum-platform #664): one action per call, so none can be replayed as another.
  | 'HomeKeyRead'
  | 'CheckpointArchiveBegin'
  | 'CheckpointArchiveFinalize'
  | 'CheckpointArchiveDownload'

export interface ExecutorSignedMeta {
  requestId: string
  commandId: string
  /** A Mac signs as `mac_executor`; the cloud's workload frames (read from fixtures) differ only here. */
  signer: 'mac_executor' | 'cloud_workload'
  signerKeyId: string
  deviceServiceId: string
  sequence: number
  issuedAt: number
  expiresAt: number
  nonce: string
  signature: string
}

const ExecutorMetaSchema: z.ZodType<ExecutorSignedMeta> = z
  .strictObject({
    requestId: zUuid,
    commandId: zUuid,
    signer: z.enum(['mac_executor', 'cloud_workload']),
    signerKeyId: zKeyId,
    deviceServiceId: zUuid,
    sequence: zPositive,
    issuedAt: zNonnegative,
    expiresAt: zNonnegative,
    nonce: zKeyId,
    signature: zSignature
  })
  .refine(row => row.expiresAt > row.issuedAt && row.expiresAt <= row.issuedAt + SIGNED_MESSAGE_MAX_MS)

/** A well-formed executor frame header: ES256 sizes, a positive window of at most two hours. */
export const validExecutorMeta = (value: unknown): value is ExecutorSignedMeta =>
  ExecutorMetaSchema.safeParse(value).success

/**
 * What a Mac executor signs: the domain, the action (so a drain can never be replayed as a
 * checkpoint), and the canonical JSON of the whole body with only `meta.signature` removed. The
 * platform's Shell builds the same bytes (`agentHomeSignedBytes`, matrix-agent-home.ts) and checks
 * them with the pinned key.
 */
export function agentHomeSignedBytes<T extends { meta: Omit<ExecutorSignedMeta, 'signature'> }>(
  action: HomeSignedAction,
  body: T
): Buffer {
  const { signature: _signature, ...meta } = body.meta as ExecutorSignedMeta
  const unsigned = { ...body, meta }

  return Buffer.from(`${AGENT_HOME_SIGNING_DOMAIN}${action}${NUL}${canonicalJson(unsigned)}`, 'utf8')
}

// ------------------------------------------------------------ the portable path grammar (§ checkpointPolicy)

export const PORTABLE_CATEGORIES = [
  'memory',
  'skills',
  'non_secret_config',
  'routine_definitions',
  'portable_app_data'
] as const

export type PortableCategory = (typeof PORTABLE_CATEGORIES)[number]

export const PORTABLE_PATH_ROOTS: Record<PortableCategory, string> = {
  memory: 'memory/',
  skills: 'skills/',
  non_secret_config: 'config/',
  routine_definitions: 'routines/',
  portable_app_data: 'apps/portable/'
}

export const PORTABLE_SKIP_REASONS = [
  'invalid_relative_path',
  'outside_category',
  'credential_or_key_material',
  'browser_profile',
  'database_or_sidecar',
  'package_tree',
  'machine_workspace',
  'non_regular_file',
  'symlink_escape'
] as const

export type PortableSkipReason = (typeof PORTABLE_SKIP_REASONS)[number]

const CONTROL_CHARACTERS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]`,
  'u'
)

const PACKAGE_DIRECTORIES = new Set(['node_modules', 'site-packages', 'venv', '.venv', 'package', 'packages'])

const BROWSER_DIRECTORIES = new Set([
  'browser',
  'browsers',
  'chrome',
  'chromium',
  'firefox',
  'safari',
  'user data',
  '.mozilla',
  'google-chrome',
  'default'
])

const CREDENTIAL_DIRECTORIES = new Set(['.ssh', '.gnupg', '.aws', '.kube'])
const CREDENTIAL_NAMES = new Set(['.netrc', '.npmrc', '.pypirc', '.git-credentials'])
const CREDENTIAL_PREFIXES = ['id_rsa', 'id_ed25519', 'id_ecdsa']
const CREDENTIAL_SUFFIXES = ['.pem', '.key', '.p12', '.pfx']

function fileSkipReason(fileName: string): PortableSkipReason | null {
  const name = fileName.toLocaleLowerCase('en-US')

  if (
    name.startsWith('cookies') ||
    name.startsWith('login data') ||
    name === 'local state' ||
    name.startsWith('web data')
  ) {
    return 'browser_profile'
  }

  if (
    name === 'auth.json' ||
    (name.startsWith('credentials') && name.endsWith('.json')) ||
    name.startsWith('.env') ||
    CREDENTIAL_NAMES.has(name) ||
    name.includes('.keychain') ||
    CREDENTIAL_PREFIXES.some(prefix => name.startsWith(prefix)) ||
    CREDENTIAL_SUFFIXES.some(suffix => name.endsWith(suffix))
  ) {
    return 'credential_or_key_material'
  }

  if (name.endsWith('.db') || name.includes('.sqlite') || name.endsWith('-wal') || name.endsWith('-shm') || name.endsWith('-journal')) {
    return 'database_or_sidecar'
  }

  return null
}

export type PortableClassification =
  | { outcome: 'included'; normalizedPath: string }
  | { outcome: 'skipped'; reasonCode: PortableSkipReason }

/**
 * A byte-for-byte port of the platform's `classifyAgentHomePortablePath`: the one decision on
 * whether a relative path may travel in a checkpoint. NFC names and spaces are admitted; absolute
 * and parent paths, control characters, credentials, key material, browser stores, databases and
 * their sidecars, package trees and `workspace/` are not. A name that merely contains `secret`
 * or `token`, `package.json` and lockfiles are ordinary files.
 */
export function classifyPortablePath(category: PortableCategory, path: string): PortableClassification {
  if (path !== path.normalize('NFC') || path.startsWith('/') || path.includes('\\') || CONTROL_CHARACTERS.test(path)) {
    return { outcome: 'skipped', reasonCode: 'invalid_relative_path' }
  }

  const parts = path.split('/')

  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    return { outcome: 'skipped', reasonCode: 'invalid_relative_path' }
  }

  const rootParts = PORTABLE_PATH_ROOTS[category].slice(0, -1).split('/')

  if (parts.length <= rootParts.length || rootParts.some((part, index) => parts[index] !== part)) {
    return { outcome: 'skipped', reasonCode: 'outside_category' }
  }

  const lower = parts.map(part => part.toLocaleLowerCase('en-US'))

  if (lower.some(part => PACKAGE_DIRECTORIES.has(part))) {
    return { outcome: 'skipped', reasonCode: 'package_tree' }
  }

  if (lower.some(part => part === 'workspace')) {
    return { outcome: 'skipped', reasonCode: 'machine_workspace' }
  }

  if (lower.some(part => BROWSER_DIRECTORIES.has(part) || part.startsWith('profile '))) {
    return { outcome: 'skipped', reasonCode: 'browser_profile' }
  }

  if (
    lower.some(part => CREDENTIAL_DIRECTORIES.has(part)) ||
    lower.some((part, index) => part === '.config' && lower[index + 1] === 'gcloud')
  ) {
    return { outcome: 'skipped', reasonCode: 'credential_or_key_material' }
  }

  const reason = fileSkipReason(parts[parts.length - 1]!)

  return reason === null ? { outcome: 'included', normalizedPath: path } : { outcome: 'skipped', reasonCode: reason }
}

// ------------------------------------------------------------------------ the portable manifest

export interface PortableManifestEntry {
  category: PortableCategory
  path: string
  sha256: string
  bytes: number
  stable: true
  fileType: 'regular_file'
  symlinkTraversal: 'none'
}

/** What a checkpoint never carries, stated in every manifest (`contentPolicy`). */
export const PORTABLE_CONTENT_POLICY = {
  memory: 'included',
  skills: 'included',
  nonSecretConfig: 'included',
  routineDefinitions: 'included',
  portableAppData: 'included',
  sessionHistoryStateDb: 'excluded',
  packages: 'excluded',
  browserSessions: 'excluded',
  machineWorkspace: 'excluded',
  credentials: 'excluded_all'
} as const

export const PORTABLE_ENCRYPTION = {
  encrypted: true,
  keyScope: 'owner_agent_home',
  credentialMaterialIncluded: false
} as const

export interface PortableManifest {
  homeId: string
  generation: number
  parentGeneration: number
  producingHomeEpoch: number
  manifestSha256: string
  entries: PortableManifestEntry[]
  encryption: typeof PORTABLE_ENCRYPTION
  contentPolicy: typeof PORTABLE_CONTENT_POLICY
}

const MAX_MANIFEST_ENTRIES = 100_000
const PortableCategorySchema = z.enum(PORTABLE_CATEGORIES)
const PortableSkipReasonSchema = z.enum(PORTABLE_SKIP_REASONS)

const PortableManifestEntrySchema: z.ZodType<PortableManifestEntry> = z
  .strictObject({
    category: PortableCategorySchema,
    path: z.string().min(1).max(4096),
    sha256: zSha256,
    bytes: zNonnegative,
    stable: z.literal(true),
    fileType: z.literal('regular_file'),
    symlinkTraversal: z.literal('none')
  })
  .refine(entry => classifyPortablePath(entry.category, entry.path).outcome === 'included')

const PortableEncryptionSchema = z.strictObject({
  encrypted: z.literal(true),
  keyScope: z.literal(PORTABLE_ENCRYPTION.keyScope),
  credentialMaterialIncluded: z.literal(false)
})

const PortableContentPolicySchema = z.strictObject({
  memory: z.literal('included'),
  skills: z.literal('included'),
  nonSecretConfig: z.literal('included'),
  routineDefinitions: z.literal('included'),
  portableAppData: z.literal('included'),
  sessionHistoryStateDb: z.literal('excluded'),
  packages: z.literal('excluded'),
  browserSessions: z.literal('excluded'),
  machineWorkspace: z.literal('excluded'),
  credentials: z.literal('excluded_all')
})

const PortableManifestSchema: z.ZodType<PortableManifest> = z
  .strictObject({
    homeId: zUuid,
    generation: zPositive,
    parentGeneration: zPositive,
    producingHomeEpoch: zPositive,
    manifestSha256: zSha256,
    entries: z.array(PortableManifestEntrySchema).min(1).max(MAX_MANIFEST_ENTRIES),
    encryption: PortableEncryptionSchema,
    contentPolicy: PortableContentPolicySchema
  })
  .refine(row => {
    if (row.parentGeneration >= row.generation) {
      return false
    }

    const seen = new Set<string>()

    for (const entry of row.entries) {
      if (seen.has(entry.path)) {
        return false
      }

      seen.add(entry.path)
    }

    return true
  })

/**
 * A manifest as the contract states it. A path outside the closed grammar, an unencrypted or
 * credential-bearing manifest, a parent that does not precede the generation, or any content
 * policy other than the frozen one is refused whole.
 */
export const parsePortableManifest = (value: unknown): PortableManifest | null => parseWith(PortableManifestSchema, value)

/**
 * The digest a checkpoint commits as `manifestSha256`: SHA-256 of the canonical manifest with that
 * one field left out. The contract leaves the function to the executor; it is fixed here so the
 * Python capture, this module and a restoring Mac agree on it.
 */
export function portableManifestDigest(manifest: Omit<PortableManifest, 'manifestSha256'> | PortableManifest): string {
  const { manifestSha256: _digest, ...rest } = manifest as PortableManifest

  return createHash('sha256').update(canonicalJson(rest), 'utf8').digest('hex')
}

export interface CheckpointSkippedPath {
  category: PortableCategory
  reasonCode: PortableSkipReason
  count: number
  /** SHA-256 of the skipped paths (sorted, one per line): a name is never recorded. */
  pathSha256: string
}

const SkippedPathsSchema: z.ZodType<CheckpointSkippedPath[]> = z
  .array(
    z.strictObject({
      category: PortableCategorySchema,
      reasonCode: PortableSkipReasonSchema,
      count: zPositive,
      pathSha256: zSha256
    })
  )
  .max(MAX_MANIFEST_ENTRIES)

export const parseSkippedPaths = (value: unknown): CheckpointSkippedPath[] | null => parseWith(SkippedPathsSchema, value)

// ----------------------------------------------------------------------- what the platform answers

const REFUSAL_REASONS = [
  'wrong_owner',
  'wrong_agent',
  'wrong_home',
  'stale_home_epoch',
  'stale_executor_term',
  'wrong_operation',
  'wrong_lease',
  'lease_expired',
  'wrong_signer_location',
  'unpinned_signer_key',
  'bad_signature',
  'signature_expired',
  'stale_authority',
  'replayed',
  'move_in_progress'
] as const

/** Why an authority check refused (`AuthorityRefusedSchema`), plus the readiness route's own word. */
export type HomeRefusalReason = (typeof REFUSAL_REASONS)[number]

const RefusalSchema = z.strictObject({
  outcome: z.literal('refused'),
  reason: z.enum(REFUSAL_REASONS)
})

export const parseRefusal = (value: unknown): { outcome: 'refused'; reason: HomeRefusalReason } | null =>
  parseWith(RefusalSchema, value)

const POWER_STATES = ['awake', 'asleep_wakeable', 'asleep_not_wakeable', 'unknown'] as const

export type HomePowerState = (typeof POWER_STATES)[number]

const PowerStateSchema = z.enum(POWER_STATES)

export interface HomeReadinessObservation {
  ownerUserId: string
  agentPrincipal: string
  homeId: string
  homeEpoch: number
  receivedAtPlatform: number
  lastReadyAtPlatform: number | null
  reachable: boolean
  powerState: HomePowerState
}

const ReadinessObservationSchema = z
  .strictObject({
    ownerUserId: zMatrixUser,
    agentPrincipal: zUuid,
    homeId: zUuid,
    homeEpoch: zPositive,
    receivedAtPlatform: zNonnegative,
    lastReadyAtPlatform: zNonnegative.nullable(),
    reachable: z.boolean(),
    powerState: PowerStateSchema,
    basis: z.literal('authenticated_agent_service_readiness')
  })
  .refine(
    row =>
      (row.lastReadyAtPlatform === null || row.lastReadyAtPlatform <= row.receivedAtPlatform) &&
      !(row.reachable && row.powerState === 'asleep_not_wakeable')
  )
  .transform(({ basis: _basis, ...rest }): HomeReadinessObservation => rest as HomeReadinessObservation)

export const parseReadinessObservation = (value: unknown): HomeReadinessObservation | null =>
  parseWith(ReadinessObservationSchema, value)

export interface HomeReadinessReport {
  meta: ExecutorSignedMeta
  fence: HomeLeaseFence
  reportedAtLocal: number
  powerState: HomePowerState
  checks: { homeAccessible: boolean; runtimeUsable: boolean; matrixIntakeWorking: boolean }
}

const ReadinessReportSchema: z.ZodType<HomeReadinessReport> = z.strictObject({
  meta: ExecutorMetaSchema,
  fence: HomeLeaseFenceSchema,
  reportedAtLocal: zNonnegative,
  powerState: PowerStateSchema,
  checks: z.strictObject({
    homeAccessible: z.boolean(),
    runtimeUsable: z.boolean(),
    matrixIntakeWorking: z.boolean()
  })
})

/** What this Mac sends to `…/home/readiness`: the agent service's three facts, never device-hub presence. */
export const validReadinessReport = (value: unknown): value is HomeReadinessReport =>
  ReadinessReportSchema.safeParse(value).success

export type CheckpointReason = 'cadence_dirty' | 'idle' | 'manual' | 'move_drain'

export interface CheckpointCapture {
  meta: ExecutorSignedMeta
  fence: HomeAuthorityFence
  expectedPlacementRevision: number
  generation: number
  parentGeneration: number
  dirty: true
  reason: CheckpointReason
  manifestSha256: string
  includedFiles: number
  skipped: CheckpointSkippedPath[]
  consistency: { writersQuiesced: true; sqliteMethod: 'sqlite_backup'; stableFilesStaged: true }
}

const CheckpointCaptureSchema: z.ZodType<CheckpointCapture> = z
  .strictObject({
    meta: ExecutorMetaSchema,
    fence: HomeAuthorityFenceSchema,
    expectedPlacementRevision: zPositive,
    generation: zPositive,
    parentGeneration: zPositive,
    dirty: z.literal(true),
    reason: z.enum(['cadence_dirty', 'idle', 'manual', 'move_drain']),
    manifestSha256: zSha256,
    includedFiles: zPositive,
    skipped: SkippedPathsSchema,
    consistency: z.strictObject({
      writersQuiesced: z.literal(true),
      sqliteMethod: z.literal('sqlite_backup'),
      stableFilesStaged: z.literal(true)
    })
  })
  .refine(row => row.parentGeneration < row.generation)

/**
 * The capture record (`home.checkpoint.capture`): what one capture included and what it skipped,
 * by category, reason, count and path digest only. The platform's routes of this slice do not take
 * it, so a capture keeps it beside the sealed archive and in the local journal.
 */
export const validCheckpointCapture = (value: unknown): value is CheckpointCapture =>
  CheckpointCaptureSchema.safeParse(value).success

export type MoveRequestOutcome = {
  outcome: 'requested' | 'replay' | 'superseded_previous'
  move: HomeMove
  placement: HomePlacement
}

const MoveRequestOutcomeSchema: z.ZodType<MoveRequestOutcome> = z.strictObject({
  outcome: z.enum(['requested', 'replay', 'superseded_previous']),
  move: HomeMoveSchema,
  placement: HomePlacementSchema
})

export function parseMoveRequestResult(value: unknown, agent: string): MoveRequestOutcome | null {
  const parsed = parseWith(MoveRequestOutcomeSchema, value)

  return parsed && parsed.placement.agentPrincipal === agent ? parsed : null
}

export type MoveCommitOutcome =
  | {
      outcome: 'committed'
      homeEpoch: number
      placementRevision: number
      selectedGeneration: number
      rollbackFloorGeneration: number
      committedAtPlatform: number
      placement: HomePlacement
    }
  | { outcome: 'already_committed'; homeEpoch: number; placementRevision: number; committedAtPlatform: number }

const MoveCommitOutcomeSchema: z.ZodType<MoveCommitOutcome> = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('already_committed'),
    homeEpoch: zPositive,
    placementRevision: zPositive,
    committedAtPlatform: zNonnegative
  }),
  z.strictObject({
    outcome: z.literal('committed'),
    homeEpoch: zPositive,
    placementRevision: zPositive,
    selectedGeneration: zPositive,
    rollbackFloorGeneration: zPositive,
    committedAtPlatform: zNonnegative,
    placement: HomePlacementSchema
  })
])

export function parseMoveCommitResult(value: unknown, agent: string): MoveCommitOutcome | null {
  const parsed = parseWith(MoveCommitOutcomeSchema, value)

  return parsed && (parsed.outcome === 'already_committed' || parsed.placement.agentPrincipal === agent) ? parsed : null
}

export type MoveAbortOutcome = 'aborted' | 'already_aborted' | 'stale_cas' | 'committed_epoch_preserved'

const MoveAbortOutcomeSchema = z.strictObject({
  outcome: z.enum(['aborted', 'already_aborted', 'stale_cas', 'committed_epoch_preserved'])
})

export const parseMoveAbortResult = (value: unknown): MoveAbortOutcome | null =>
  parseWith(MoveAbortOutcomeSchema, value)?.outcome ?? null

export type DrainAckOutcome = { outcome: 'draining' | 'replay' | 'aborted'; move: HomeMove }

const DrainAckOutcomeSchema: z.ZodType<DrainAckOutcome> = z.strictObject({
  outcome: z.enum(['draining', 'replay', 'aborted']),
  move: HomeMoveSchema
})

export const parseDrainAckResult = (value: unknown): DrainAckOutcome | null => parseWith(DrainAckOutcomeSchema, value)

export type CheckpointReserveOutcome =
  | {
      outcome: 'reserved'
      replayed: boolean
      checkpointId: string
      generation: number
      parentGeneration: number
      homeEpoch: number
      placementRevision: number
    }
  | { outcome: 'stale_revision'; placementRevision: number }

const CheckpointReserveOutcomeSchema: z.ZodType<CheckpointReserveOutcome> = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('stale_revision'), placementRevision: zPositive }),
  z
    .strictObject({
      outcome: z.literal('reserved'),
      replayed: z.boolean(),
      checkpointId: zUuid,
      generation: zPositive,
      parentGeneration: zPositive,
      homeEpoch: zPositive,
      placementRevision: zPositive
    })
    .refine(row => row.parentGeneration < row.generation)
])

export const parseCheckpointReserveResult = (value: unknown): CheckpointReserveOutcome | null =>
  parseWith(CheckpointReserveOutcomeSchema, value)

export type CheckpointCommitOutcome =
  | {
      outcome: 'committed' | 'already_committed'
      checkpointId: string
      generation: number
      selectedGeneration: number
      placementRevision: number
      manifestSha256: string
    }
  | {
      /** `reservation_expired`: the platform lets a reservation live 15 minutes and fails it after. */
      outcome: 'stale_cas' | 'verification_failed' | 'reservation_expired'
      selectedGeneration: number
      placementRevision: number
    }

const CheckpointCommitOutcomeSchema: z.ZodType<CheckpointCommitOutcome> = z.union([
  z.strictObject({
    outcome: z.enum(['stale_cas', 'verification_failed', 'reservation_expired']),
    selectedGeneration: zPositive,
    placementRevision: zPositive
  }),
  z.strictObject({
    outcome: z.enum(['committed', 'already_committed']),
    checkpointId: zUuid,
    generation: zPositive,
    selectedGeneration: zPositive,
    placementRevision: zPositive,
    manifestSha256: zSha256
  })
])

export const parseCheckpointCommitResult = (value: unknown): CheckpointCommitOutcome | null =>
  parseWith(CheckpointCommitOutcomeSchema, value)
