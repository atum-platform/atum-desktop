import { type Mock, vi } from 'vitest'

import type {
  CompanyWorkHostSnapshot,
  MatrixCompanyWorkBridge,
  MatrixCompanyWorkTeammateBridge
} from '../../../shared/company-work/ipc'

import type {
  CompanyWorkTeammateSource,
  CompanyWorkTeammateSummary,
  CompanyWorkThreadDetail,
  CompanyWorkThreadRow
} from './teammate'

export const COMPANY = 'c1111111-1111-4111-8111-1111111111ab'
export const OTHER_COMPANY = 'c2222222-2222-4222-8222-2222222222ab'
export const PROJECT = 'c6666666-6666-4666-8666-6666666666ab'
export const DESIGNATION = 'c3333333-3333-4333-8333-3333333333ab'
export const HOME = 'c4444444-4444-4444-8444-4444444444ab'
export const ALICE = 'mref_alice_company_work_test_00000000000001'
export const BOB = 'mref_bob_company_work_test_0000000000000002'

/** Every method of `T` as a Vitest mock of its own signature. */
export type Mocked<T> = { [K in keyof T]-?: T[K] extends ((...args: never[]) => unknown) | undefined ? Mock<NonNullable<T[K]>> : T[K] }

type TeammateMethod = Exclude<keyof CompanyWorkTeammateSource, 'subscribe'>

const OFF = { capable: false, entitled: false, enabled: false, allowOnce: false } as const

/** What D1-host reports with `ATUM_COMPANY_WORK_ENABLED` unset: everything off, nothing held. */
export function flagOffSnapshot(): CompanyWorkHostSnapshot {
  return {
    capability: { ...OFF },
    hostMode: 'not_designated',
    custody: { present: false, corrupt: false },
    designation: null,
    cleanup: { status: 'none', pendingTransition: null, pendingKind: null, hasPendingJournal: false },
    personalFloor: null,
    allowOnce: false
  }
}

export function hostSnapshot(patch: Partial<CompanyWorkHostSnapshot> = {}): CompanyWorkHostSnapshot {
  return { ...flagOffSnapshot(), capability: { capable: true, entitled: true, enabled: true, allowOnce: false }, ...patch }
}

export function custody(state: 'active' | 'sealed' | 'erasing' = 'active', company = COMPANY): CompanyWorkHostSnapshot['custody'] {
  return { present: true, corrupt: false, company, companyProject: PROJECT, designation: DESIGNATION, homeId: HOME, state }
}

export function activeDesignation(): NonNullable<CompanyWorkHostSnapshot['designation']> {
  return {
    id: DESIGNATION,
    epoch: 2,
    agen: 5,
    homeId: HOME,
    company: COMPANY,
    companyProject: PROJECT,
    state: 'active',
    suspendReason: null,
    fundingState: 'available',
    linkEpoch: 1,
    lastSyncAtMs: 1,
    syncFresh: true,
    profileDigest: null
  }
}

type HostOnlyBridge = Omit<MatrixCompanyWorkBridge, 'teammate' | 'designationTarget'>

export type FakeCompanyWorkBridge = Mocked<HostOnlyBridge> & {
  teammate?: Mocked<MatrixCompanyWorkTeammateBridge>
  designationTarget?: Mock<NonNullable<MatrixCompanyWorkBridge['designationTarget']>>
}

export function fakeTeammateBridge(
  overrides: Partial<MatrixCompanyWorkTeammateBridge> = {}
): Mocked<MatrixCompanyWorkTeammateBridge> {
  const bridge: Mocked<MatrixCompanyWorkTeammateBridge> = {
    summary: vi.fn(async () => ({ ok: true as const, value: summary() })),
    roster: vi.fn(async () => ({ ok: true as const, value: { names: { [BOB]: 'Bình' } } })),
    threads: vi.fn(async () => ({ ok: true as const, value: [row()] })),
    thread: vi.fn(async () => ({ ok: true as const, value: detail() })),
    diff: vi.fn(async () => ({
      ok: true as const,
      value: {
        byteLength: 52,
        files: [{ path: 'src/settlement.ts', additions: 2, deletions: 1 }],
        diffText: '--- a/src/settlement.ts\n+++ b/src/settlement.ts\n+ok\n'
      }
    })),
    reply: vi.fn(async () => ({ ok: true as const, value: { state: 'queued' as const, position: 2 } })),
    deny: vi.fn(async () => ({ ok: true as const, value: { delivery: 'pending' as const } })),
    stop: vi.fn(async () => ({ ok: true as const, value: { stopped: true } }))
  }

  for (const [key, override] of Object.entries(overrides) as Array<[keyof MatrixCompanyWorkTeammateBridge, (...args: never[]) => unknown]>) {
    bridge[key] = vi.fn(override) as never
  }

  return bridge
}

export function fakeBridge(
  snapshot: CompanyWorkHostSnapshot = flagOffSnapshot(),
  extras: {
    teammate?: Mocked<MatrixCompanyWorkTeammateBridge>
    designationTarget?: Mock<NonNullable<MatrixCompanyWorkBridge['designationTarget']>>
  } = {}
): FakeCompanyWorkBridge {
  const floor = { routeEpoch: 7, minimumAcceptanceEpoch: 8, acceptance: 'none' as const, cutoffPending: false, companyHost: false, drainRequired: false, freshAcceptanceRequired: false }

  return {
    hostStatus: vi.fn(async () => snapshot),
    designateHost: vi.fn(async () => snapshot),
    resumeHost: vi.fn(async () => snapshot),
    sealHost: vi.fn(async () => snapshot),
    syncHost: vi.fn(async () => snapshot),
    cleanupStatus: vi.fn(async () => snapshot.cleanup),
    executeCleanup: vi.fn(async () => snapshot),
    readPersonalFloor: vi.fn(async () => floor),
    drainPersonalFloor: vi.fn(async () => floor),
    acceptPersonalFloor: vi.fn(async () => ({ ...floor, acceptance: 'current' as const })),
    onHostChanged: vi.fn(() => () => {}),
    ...(extras.teammate ? { teammate: extras.teammate } : {}),
    ...(extras.designationTarget ? { designationTarget: extras.designationTarget } : {})
  }
}

export function summary(patch: Partial<CompanyWorkTeammateSummary> = {}): CompanyWorkTeammateSummary {
  return {
    workEnabled: true,
    callerRole: 'member',
    callerAuthority: 'reply',
    projectAccess: 'on_project',
    viewerRef: ALICE,
    host: { state: 'ready', projectName: 'Atlas', hostName: 'Studio Mac', custodianName: 'Linh', lastSeen: null },
    ...patch
  }
}

export function row(patch: Partial<CompanyWorkThreadRow> = {}): CompanyWorkThreadRow {
  return {
    id: 'thr_company_01',
    title: 'Fix settlement race',
    project: 'atlas',
    branch: 'feat/settlement-fix',
    state: 'needs_you',
    steps: 4,
    elapsedMs: 252_000,
    updatedAt: '2026-12-14T01:00:00Z',
    diff: { files: 1, additions: 2, deletions: 1 },
    pendingCount: 1,
    ...patch
  }
}

export function detail(patch: Partial<CompanyWorkThreadDetail> = {}): CompanyWorkThreadDetail {
  return {
    row: row(),
    activeRunId: 'run_cw_01',
    partial: false,
    diffTurns: [1],
    items: [
      { id: 'msg_01', at: '2026-12-14T00:59:40Z', type: 'message', role: 'member', actor: { ref: BOB, role: 'member' }, text: 'Run the tests.' },
      { id: 'msg_02', at: '2026-12-14T00:59:41Z', type: 'message', role: 'member', actor: { ref: null, role: 'member' }, text: 'Earlier note.' },
      { id: 'q_01', at: '2026-12-14T00:59:45Z', type: 'queued_reply', state: 'queued', actor: { ref: ALICE, role: 'member' }, text: 'Also verify.', position: 2 },
      { id: 'wrk_01', at: '2026-12-14T00:59:50Z', type: 'work', kind: 'command', status: 'running' },
      {
        id: 'req_cw_01',
        at: '2026-12-14T00:59:55Z',
        type: 'request',
        kind: 'approval',
        status: 'pending',
        decision: null,
        resolver: null,
        delivery: null,
        remote: { allow: false, deny: true, answer: false, reason: 'review_on_host' },
        evidence: { command: 'pnpm test', cwd: '/work/atlas' }
      },
      {
        id: 'req_cw_q_01',
        at: '2026-12-14T00:59:56Z',
        type: 'request',
        kind: 'question',
        status: 'pending',
        decision: null,
        resolver: null,
        delivery: null,
        remote: { allow: false, deny: false, answer: false, reason: 'review_on_host' }
      }
    ],
    ...patch
  }
}

export function fakeSource(
  overrides: Partial<Pick<CompanyWorkTeammateSource, TeammateMethod>> = {}
): Mocked<Pick<CompanyWorkTeammateSource, TeammateMethod>> {
  const source: Mocked<Pick<CompanyWorkTeammateSource, TeammateMethod>> = {
    summary: vi.fn(async () => summary()),
    roster: vi.fn(async () => ({ names: new Map([[BOB, 'Bình']]) })),
    threads: vi.fn(async () => [row()]),
    thread: vi.fn(async () => detail()),
    diff: vi.fn(async () => ({ byteLength: 52, files: [{ path: 'src/settlement.ts', additions: 2, deletions: 1 }], diffText: '--- a/src/settlement.ts\n+++ b/src/settlement.ts\n+ok\n' })),
    reply: vi.fn(async () => ({ state: 'queued' as const, position: 2 })),
    stop: vi.fn(async () => ({ stopped: true })),
    deny: vi.fn(async () => ({ delivery: 'pending' as const }))
  }

  for (const [key, override] of Object.entries(overrides) as Array<[TeammateMethod, (...args: never[]) => unknown]>) {
    source[key] = vi.fn(override) as never
  }

  return source
}
