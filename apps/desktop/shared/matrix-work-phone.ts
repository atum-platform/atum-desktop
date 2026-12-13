/**
 * RD-7 Mobile Work v1 (`atum.work-phone/1`) — Typed main-process IPC contract
 * and strict request parser for the Desktop Settings pane (D-RD7 Slice 2 / Slice 3).
 *
 * All responses contain safe, non-secret summaries only (never private keys, raw SPKI,
 * HMAC secrets, bearer tokens, or local workspace paths).
 */

export const MATRIX_WORK_PHONE_IPC = {
  request: 'matrix:work-phone:request'
} as const

export type WorkPhoneClassificationView = 'personal' | 'company' | 'restricted' | 'unknown'

export type WorkPhoneClassificationBasisView =
  | 'company_host'
  | 'managed_mac'
  | 'company_claim'
  | 'owner_attested'
  | null

export interface WorkPhonePairedPhone {
  phoneId: string
  displayName?: string
  phoneEpoch: number
  read: boolean
  reply: boolean
  decide: boolean
  generation: number
  pairedAt: number
}

export interface WorkPhoneDirectoryPhone {
  phoneId: string
  displayName: string
  phoneEpoch: number
  state: 'active' | 'revoked'
  /** 6-digit zero-padded comparison code (§7.2), or null if unavailable / revoked. */
  pairingCode: string | null
  paired: boolean
  grants: {
    read: boolean
    reply: boolean
    decide: boolean
  }
}

export interface WorkPhoneProjectSummary {
  projectId: string
  title: string
  classification: WorkPhoneClassificationView
  basis: WorkPhoneClassificationBasisView
  phoneEnabled: boolean
  inScope: boolean
}

export interface WorkPhoneStatementSummary {
  active: boolean
  issuedAt?: number
  expiresAt?: number
  grantCount: number
  classGen: number
}

export interface WorkPhoneStatusSnapshot {
  enabled: boolean
  managed: boolean
  bound: boolean
  pairedPhones: WorkPhonePairedPhone[]
  projects: WorkPhoneProjectSummary[]
  statement: WorkPhoneStatementSummary
}

export interface WorkPhoneConfirmInput {
  phoneId: string
  reply: boolean
  decide: boolean
}

export interface WorkPhoneUpdateGrantsInput {
  phoneId: string
  reply: boolean
  decide: boolean
}

export interface WorkPhoneRemoveInput {
  phoneId: string
}

export interface WorkPhoneAttestProjectInput {
  projectId: string
}

export interface WorkPhoneProjectSwitchInput {
  projectId: string
  enabled: boolean
}

export type MatrixWorkPhoneRequest =
  | { kind: 'status' }
  | { kind: 'listPhones' }
  | ({ kind: 'confirmPhone' } & WorkPhoneConfirmInput)
  | ({ kind: 'updatePhoneGrants' } & WorkPhoneUpdateGrantsInput)
  | ({ kind: 'removePhone' } & WorkPhoneRemoveInput)
  | ({ kind: 'attestPersonalProject' } & WorkPhoneAttestProjectInput)
  | ({ kind: 'setProjectPhoneSwitch' } & WorkPhoneProjectSwitchInput)

export interface MatrixWorkPhoneBridge {
  status(): Promise<WorkPhoneStatusSnapshot>
  listPhones(): Promise<WorkPhoneDirectoryPhone[]>
  confirmPhone(input: WorkPhoneConfirmInput): Promise<WorkPhoneStatusSnapshot>
  updatePhoneGrants(input: WorkPhoneUpdateGrantsInput): Promise<WorkPhoneStatusSnapshot>
  removePhone(input: WorkPhoneRemoveInput): Promise<WorkPhoneStatusSnapshot>
  attestPersonalProject(input: WorkPhoneAttestProjectInput): Promise<WorkPhoneStatusSnapshot>
  setProjectPhoneSwitch(input: WorkPhoneProjectSwitchInput): Promise<WorkPhoneStatusSnapshot>
}

const LOWERCASE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const OPAQUE_PROJECT_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u

/** Strict fail-closed validator for `MATRIX_WORK_PHONE_IPC.request` payloads. */
export function parseMatrixWorkPhoneRequest(value: unknown): MatrixWorkPhoneRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const keys = Object.keys(row)

  switch (row.kind) {
    case 'status':
    case 'listPhones':
      return keys.length === 1 ? { kind: row.kind } : null

    case 'confirmPhone':
    case 'updatePhoneGrants':
      return (
        keys.length === 4 &&
        typeof row.phoneId === 'string' &&
        LOWERCASE_UUID_RE.test(row.phoneId) &&
        typeof row.reply === 'boolean' &&
        typeof row.decide === 'boolean'
      )
        ? { kind: row.kind, phoneId: row.phoneId, reply: row.reply, decide: row.decide }
        : null

    case 'removePhone':
      return keys.length === 2 && typeof row.phoneId === 'string' && LOWERCASE_UUID_RE.test(row.phoneId)
        ? { kind: 'removePhone', phoneId: row.phoneId }
        : null

    case 'attestPersonalProject':
      return keys.length === 2 && typeof row.projectId === 'string' && OPAQUE_PROJECT_ID_RE.test(row.projectId)
        ? { kind: 'attestPersonalProject', projectId: row.projectId }
        : null

    case 'setProjectPhoneSwitch':
      return (
        keys.length === 3 &&
        typeof row.projectId === 'string' &&
        OPAQUE_PROJECT_ID_RE.test(row.projectId) &&
        typeof row.enabled === 'boolean'
      )
        ? { kind: 'setProjectPhoneSwitch', projectId: row.projectId, enabled: row.enabled }
        : null

    default:
      return null
  }
}
