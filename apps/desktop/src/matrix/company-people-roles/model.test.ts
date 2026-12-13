import { describe, expect, it } from 'vitest'

import type { CompanyPersonRoleEntry } from '../../../shared/matrix-company-people-roles'
import type { CompanyPeopleRolesStoreState } from '../team-space/people-roles-store'

import { copies } from './copy'
import {
  buildPeopleRolesRows,
  canEditPeopleRoles,
  checkPeopleRolesDraft,
  checkPeopleRolesTitle,
  filterPeopleRolesRows,
  leadSummary,
  loadFailedBody,
  peopleCountLine,
  peopleRolesAvailable,
  rebasePeopleRolesDraft,
  reportsLine,
  resolvePeopleRolesSave
} from './model'

const en = copies.en
const ref = (char: string) => char.repeat(43)
const OWNER = ref('A')
const ADMIN = ref('B')
const MEMBER = ref('C')
const GHOST = ref('D')
const COMPANY = '11111111-1111-4111-8111-11111111111a'
const DESIGN = '22222222-2222-4222-8222-22222222222b'
const OPS = '33333333-3333-4333-8333-33333333333c'

function person(memberRef: string, role: CompanyPersonRoleEntry['role'], extra: Partial<CompanyPersonRoleEntry> = {}): CompanyPersonRoleEntry {
  return { memberRef, role, channelLeadOf: [], title: null, reportsTo: null, descriptionRevision: 0, ...extra }
}

const people = [
  person(MEMBER, 'member', { title: 'Designer', reportsTo: ADMIN, channelLeadOf: [{ channelId: DESIGN, revision: 1 }] }),
  person(ADMIN, 'admin', { channelLeadOf: [{ channelId: DESIGN, revision: 1 }, { channelId: OPS, revision: 2 }] }),
  person(OWNER, 'owner', { title: 'Founder' }),
  person(GHOST, 'member', { reportsTo: OWNER })
]

const profiles = new Map([
  [OWNER, { displayName: 'Minh', handle: 'minh' }],
  [ADMIN, { displayName: null, handle: 'bao' }],
  [MEMBER, { displayName: 'Linh', handle: 'linh' }]
])

const channelNames = new Map([[DESIGN, 'design']])

function rows() {
  return buildPeopleRolesRows({
    people,
    viewer: { memberRef: ADMIN, role: 'admin' },
    profiles,
    channelNames,
    fallbackName: 'Someone',
    locale: 'en'
  })
}

function state(extra: Partial<CompanyPeopleRolesStoreState> = {}): CompanyPeopleRolesStoreState {
  return {
    owner: { userId: '@me:test', deviceId: 'DEV' },
    companyId: COMPANY,
    generation: 1,
    authorityGeneration: 1,
    status: 'ready',
    stale: false,
    loading: false,
    savingMemberRefs: [],
    viewer: { memberRef: ADMIN, role: 'admin' },
    snapshotDigest: 'a'.repeat(64),
    people,
    lastError: null,
    retryAfterSeconds: null,
    ...extra
  }
}

describe('People & roles rows', () => {
  it('orders by role then name, names people without leaking member references, and marks the viewer', () => {
    const built = rows()

    expect(built.map(row => row.name)).toEqual(['Minh', '@bao', 'Linh', 'Someone'])
    expect(built.every(row => !row.name.includes(row.memberRef))).toBe(true)
    expect(built.find(row => row.self)?.memberRef).toBe(ADMIN)
    expect(built.find(row => row.memberRef === MEMBER)?.managerName).toBe('@bao')
    expect(built.find(row => row.memberRef === GHOST)?.managerName).toBe('Minh')
  })

  it('summarises channel leads with resolved names when it can', () => {
    const [, admin, member, ghost] = rows()

    expect(leadSummary(member!, en)).toBe('Leads design')
    expect(leadSummary(admin!, en)).toBe('Leads 2 channels')
    expect(leadSummary({ channelLeadOf: [{ channelId: OPS, revision: 2 }], leadChannelNames: [] }, en)).toBe('Leads 1 channel')
    expect(leadSummary(ghost!, en)).toBeNull()
  })

  it('reads reporting lines and counts with the locked words', () => {
    const [owner, , member] = rows()

    expect(reportsLine(member!, en)).toBe('Reports to @bao')
    expect(reportsLine(owner!, en)).toBe('No manager set')
    expect(peopleCountLine(4, 4, en)).toBe('4 people')
    expect(peopleCountLine(1, 1, en)).toBe('1 person')
    expect(peopleCountLine(2, 4, en)).toBe('Showing 2 of 4')
  })

  it('filters by owners and admins, channel leads, and searches names, titles, roles and channels', () => {
    const built = rows()

    expect(filterPeopleRolesRows(built, 'admins', '', en, 'en').map(row => row.name)).toEqual(['Minh', '@bao'])
    expect(filterPeopleRolesRows(built, 'leads', '', en, 'en').map(row => row.name)).toEqual(['@bao', 'Linh'])
    expect(filterPeopleRolesRows(built, 'all', 'designer', en, 'en').map(row => row.name)).toEqual(['Linh'])
    expect(filterPeopleRolesRows(built, 'all', 'OWNER', en, 'en').map(row => row.name)).toEqual(['Minh'])
    expect(filterPeopleRolesRows(built, 'all', 'design', en, 'en').map(row => row.name)).toEqual(['@bao', 'Linh'])
    expect(filterPeopleRolesRows(built, 'leads', 'founder', en, 'en')).toEqual([])
  })

  it('lets only owners and admins edit', () => {
    expect(canEditPeopleRoles({ memberRef: OWNER, role: 'owner' })).toBe(true)
    expect(canEditPeopleRoles({ memberRef: ADMIN, role: 'admin' })).toBe(true)
    expect(canEditPeopleRoles({ memberRef: MEMBER, role: 'member' })).toBe(false)
    expect(canEditPeopleRoles(null)).toBe(false)
  })
})

describe('People & roles availability (fail closed)', () => {
  it('is offered only for an authoritative roster of the Team Space company on screen', () => {
    expect(peopleRolesAvailable(state(), COMPANY)).toBe(true)
    expect(peopleRolesAvailable(state(), null)).toBe(false)
    expect(peopleRolesAvailable(state(), '44444444-4444-4444-8444-44444444444d')).toBe(false)

    for (const status of ['idle', 'loading', 'disabled', 'denied', 'error'] as const) {
      expect(peopleRolesAvailable(state({ status }), COMPANY)).toBe(false)
    }

    expect(peopleRolesAvailable(state({ snapshotDigest: null }), COMPANY)).toBe(false)
    expect(peopleRolesAvailable(state({ viewer: null }), COMPANY)).toBe(false)
    expect(peopleRolesAvailable(state({ owner: null }), COMPANY)).toBe(false)
    // A stale roster stays on screen once the read finishes, but hides while a refresh is in flight.
    expect(peopleRolesAvailable(state({ loading: true }), COMPANY)).toBe(false)
    expect(peopleRolesAvailable(state({ loading: true, stale: true }), COMPANY)).toBe(false)
    expect(peopleRolesAvailable(state({ stale: true, lastError: 'unavailable' }), COMPANY)).toBe(true)
  })
})

describe('People & roles editor checks', () => {
  const base = { title: 'Designer', reportsTo: ADMIN, descriptionRevision: 4 }

  it('clears a blank title, canonicalises spacing, and rejects long or unsafe titles before any save', () => {
    expect(checkPeopleRolesTitle('   ')).toEqual({ ok: true, value: null })
    expect(checkPeopleRolesTitle('  Head   of  Design ')).toEqual({ ok: true, value: 'Head of Design' })
    expect(checkPeopleRolesTitle('x'.repeat(160))).toEqual({ ok: true, value: 'x'.repeat(160) })
    expect(checkPeopleRolesTitle('x'.repeat(161))).toEqual({ ok: false, error: 'errorTitleTooLong' })
    expect(checkPeopleRolesTitle('Line\nbreak')).toEqual({ ok: false, error: 'errorInvalidCharacters' })
    expect(checkPeopleRolesTitle('Bidi‮title')).toEqual({ ok: false, error: 'errorInvalidCharacters' })
    expect(checkPeopleRolesTitle('Bell\u0007')).toEqual({ ok: false, error: 'errorInvalidCharacters' })
  })

  it('sends only what changed, refuses no-op saves and self-reporting', () => {
    expect(checkPeopleRolesDraft(MEMBER, base, { title: 'Designer', reportsTo: ADMIN })).toEqual({ ok: false, error: 'errorNoChanges' })
    expect(checkPeopleRolesDraft(MEMBER, base, { title: ' Designer ', reportsTo: ADMIN })).toEqual({ ok: false, error: 'errorNoChanges' })
    expect(checkPeopleRolesDraft(MEMBER, base, { title: 'Lead Designer', reportsTo: ADMIN })).toEqual({ ok: true, patch: { title: 'Lead Designer' } })
    expect(checkPeopleRolesDraft(MEMBER, base, { title: 'Designer', reportsTo: null })).toEqual({ ok: true, patch: { reportsTo: null } })
    expect(checkPeopleRolesDraft(MEMBER, base, { title: '', reportsTo: OWNER })).toEqual({ ok: true, patch: { title: null, reportsTo: OWNER } })
    expect(checkPeopleRolesDraft(MEMBER, base, { title: 'Designer', reportsTo: MEMBER })).toEqual({ ok: false, error: 'errorSelfReporting' })
  })

  it('rebases only the user-changed fields onto a 409 latest revision without overwriting untouched colleague fields', () => {
    const latest = { title: 'Principal Designer', reportsTo: OWNER, descriptionRevision: 9 }

    // Title-only edit keeps the user title and preserves the colleague's new manager.
    const titleRebased = rebasePeopleRolesDraft({ title: 'Lead', reportsTo: ADMIN }, { title: 'Lead' }, latest)
    expect(titleRebased).toEqual({ title: 'Lead', reportsTo: OWNER })
    expect(checkPeopleRolesDraft(MEMBER, latest, titleRebased)).toEqual({ ok: true, patch: { title: 'Lead' } })

    // Manager-only edit keeps the user manager and preserves the colleague's new title.
    const managerRebased = rebasePeopleRolesDraft({ title: 'Designer', reportsTo: null }, { reportsTo: null }, latest)
    expect(managerRebased).toEqual({ title: 'Principal Designer', reportsTo: null })
    expect(checkPeopleRolesDraft(MEMBER, latest, managerRebased)).toEqual({ ok: true, patch: { reportsTo: null } })

    // If the colleague already applied the exact same title edit, rebasing produces a no-op.
    const sameTitleRebased = rebasePeopleRolesDraft(
      { title: 'Principal Designer', reportsTo: ADMIN },
      { title: 'Principal Designer' },
      latest
    )
    expect(checkPeopleRolesDraft(MEMBER, latest, sameTitleRebased)).toEqual({ ok: false, error: 'errorNoChanges' })
  })

  it('maps every server outcome to the locked words', () => {
    const current = { memberRef: MEMBER, title: 'Lead', reportsTo: null, descriptionRevision: 5 }

    expect(resolvePeopleRolesSave({ outcome: 'ok', companyId: COMPANY, description: current }, {})).toEqual({ kind: 'saved' })
    expect(resolvePeopleRolesSave({ outcome: 'conflict', scope: 'description', current }, {})).toEqual({
      kind: 'conflict',
      base: { title: 'Lead', reportsTo: null, descriptionRevision: 5 },
      error: 'errorConflictUpdated'
    })
    expect(resolvePeopleRolesSave({ outcome: 'denied' }, {})).toEqual({ kind: 'evicted' })
    expect(resolvePeopleRolesSave({ outcome: 'not_found' }, {})).toEqual({ kind: 'evicted' })
    expect(resolvePeopleRolesSave({ outcome: 'invalid' }, { reportsTo: OWNER })).toEqual({ kind: 'error', error: 'errorInvalidManager' })
    expect(resolvePeopleRolesSave({ outcome: 'invalid' }, { title: 'x' })).toEqual({ kind: 'error', error: 'errorInvalidCharacters' })
    expect(resolvePeopleRolesSave({ outcome: 'too_large' }, {})).toEqual({ kind: 'error', error: 'errorTitleTooLong' })
    expect(resolvePeopleRolesSave({ outcome: 'rate_limited', retryAfterSeconds: 3 }, {})).toEqual({ kind: 'error', error: 'errorRateLimited' })
    expect(resolvePeopleRolesSave({ outcome: 'unauthenticated' }, {})).toEqual({ kind: 'error', error: 'errorReauth' })
    expect(resolvePeopleRolesSave({ outcome: 'unavailable' }, {})).toEqual({ kind: 'error', error: 'errorSaveFailed' })
  })

  it('explains a cold read failure', () => {
    expect(loadFailedBody('unauthenticated', en)).toBe(en.errorReauth)
    expect(loadFailedBody('rate_limited', en)).toBe(en.errorRateLimited)
    expect(loadFailedBody('unavailable', en)).toBe(en.loadFailedBody)
  })
})
