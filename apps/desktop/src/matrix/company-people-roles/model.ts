import {
  COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS,
  type CompanyChannelLeadEntry,
  companyPeopleRolesCodePointLength,
  type CompanyPeopleRolesErrorCode,
  type CompanyPeopleRolesViewer,
  type CompanyPersonRole,
  type CompanyPersonRoleEntry,
  type MatrixCompanyMemberDescriptionPatchResult,
  sanitizeCompanyTitle
} from '../../../shared/matrix-company-people-roles'
import type { CompanyPeopleRolesStoreState } from '../team-space/people-roles-store'

import { type CompanyPeopleRolesCopy, type CompanyPeopleRolesCopyKey, formatCompanyPeopleRolesCopy } from './copy'

/**
 * The People & roles directory as the screen draws it: the store's authorized roster joined to the Team Space
 * profiles (names, handles, avatars) and channel names the workspace already holds. Roles and channel leads are
 * the server's; title and reporting line are descriptive only and never decide what anyone may do.
 */

export type PeopleRolesFilter = 'all' | 'admins' | 'leads'

/** Display facts for one Team Space member, from the company roster the workspace already read. */
export interface PeopleRolesProfile {
  readonly displayName: string | null
  readonly handle: string | null
  readonly avatarUri?: string
}

export interface PeopleRolesRow {
  readonly memberRef: string
  readonly role: CompanyPersonRole
  readonly self: boolean
  /** A display name, `@handle`, or the generic fallback: never the opaque member reference. */
  readonly name: string
  readonly displayName: string | null
  readonly handle: string | null
  readonly title: string | null
  readonly reportsTo: string | null
  /** The manager's display name when `reportsTo` is set. */
  readonly managerName: string | null
  readonly channelLeadOf: readonly CompanyChannelLeadEntry[]
  /** The names of the led channels the workspace can resolve, in the server's order. */
  readonly leadChannelNames: readonly string[]
  readonly descriptionRevision: number
}

const ROLE_RANK: Record<CompanyPersonRole, number> = { owner: 0, admin: 1, member: 2 }

export function peopleRolesName(profile: PeopleRolesProfile | undefined, fallback: string): string {
  const displayName = profile?.displayName?.trim()

  if (displayName) {
    return displayName
  }

  return profile?.handle ? `@${profile.handle}` : fallback
}

export function buildPeopleRolesRows(input: {
  readonly people: readonly CompanyPersonRoleEntry[]
  readonly viewer: CompanyPeopleRolesViewer | null
  readonly profiles: ReadonlyMap<string, PeopleRolesProfile>
  readonly channelNames: ReadonlyMap<string, string>
  /** The generic "someone" for a member without profile facts. */
  readonly fallbackName: string
  readonly locale: string
}): PeopleRolesRow[] {
  const { channelNames, fallbackName, locale, people, profiles, viewer } = input
  const collator = new Intl.Collator(locale, { sensitivity: 'base' })

  const rows = people.map(person => {
    const profile = profiles.get(person.memberRef)

    const leadChannelNames = person.channelLeadOf.flatMap(lead => {
      const name = channelNames.get(lead.channelId)

      return name ? [name] : []
    })

    return {
      memberRef: person.memberRef,
      role: person.role,
      self: viewer?.memberRef === person.memberRef,
      name: peopleRolesName(profile, fallbackName),
      displayName: profile?.displayName ?? null,
      handle: profile?.handle ?? null,
      title: person.title,
      reportsTo: person.reportsTo,
      managerName: person.reportsTo ? peopleRolesName(profiles.get(person.reportsTo), fallbackName) : null,
      channelLeadOf: person.channelLeadOf,
      leadChannelNames,
      descriptionRevision: person.descriptionRevision
    }
  })

  return rows.sort((left, right) => ROLE_RANK[left.role] - ROLE_RANK[right.role] || collator.compare(left.name, right.name))
}

export function roleLabel(role: CompanyPersonRole, copy: CompanyPeopleRolesCopy): string {
  return role === 'owner' ? copy.roleOwner : role === 'admin' ? copy.roleAdmin : copy.roleMember
}

/** "Leads #design", "Leads 1 channel" or "Leads 3 channels"; nothing for someone who leads none. */
export function leadSummary(row: Pick<PeopleRolesRow, 'channelLeadOf' | 'leadChannelNames'>, copy: CompanyPeopleRolesCopy): string | null {
  const count = row.channelLeadOf.length

  if (count === 0) {
    return null
  }

  if (count === 1) {
    const name = row.leadChannelNames[0]

    return name ? formatCompanyPeopleRolesCopy(copy.leadsChannel, { channel: name }) : copy.leadsChannelsCountOne
  }

  return formatCompanyPeopleRolesCopy(copy.leadsChannelsCount, { count })
}

export function reportsLine(row: Pick<PeopleRolesRow, 'managerName' | 'reportsTo'>, copy: CompanyPeopleRolesCopy): string {
  return row.reportsTo && row.managerName ? formatCompanyPeopleRolesCopy(copy.reportsToLine, { name: row.managerName }) : copy.noManagerSet
}

export function peopleCountLine(shown: number, total: number, copy: CompanyPeopleRolesCopy): string {
  if (shown !== total) {
    return formatCompanyPeopleRolesCopy(copy.filteredCount, { shown, total })
  }

  return total === 1 ? copy.countOne : formatCompanyPeopleRolesCopy(copy.count, { count: total })
}

/** Only owners and admins edit descriptive fields; the server enforces this again on every save. */
export function canEditPeopleRoles(viewer: CompanyPeopleRolesViewer | null): boolean {
  return viewer?.role === 'owner' || viewer?.role === 'admin'
}

function fold(value: string, locale: string): string {
  return value.normalize('NFKC').toLocaleLowerCase(locale)
}

export function filterPeopleRolesRows(
  rows: readonly PeopleRolesRow[],
  filter: PeopleRolesFilter,
  query: string,
  copy: CompanyPeopleRolesCopy,
  locale: string
): PeopleRolesRow[] {
  const needle = fold(query.trim(), locale)

  return rows.filter(row => {
    if (filter === 'admins' && row.role === 'member') {
      return false
    }

    if (filter === 'leads' && row.channelLeadOf.length === 0) {
      return false
    }

    if (!needle) {
      return true
    }

    const haystack = [
      row.name,
      row.handle ? `@${row.handle}` : '',
      row.title ?? '',
      roleLabel(row.role, copy),
      row.channelLeadOf.length > 0 ? copy.channelLeadBadge : '',
      ...row.leadChannelNames
    ]

    return haystack.some(value => value && fold(value, locale).includes(needle))
  })
}

/**
 * Whether the directory may be offered at all: an authoritative roster for exactly the Team Space company on
 * screen. Idle, loading, disabled, denied and cold errors all hide it (fail closed).
 */
export function peopleRolesAvailable(state: CompanyPeopleRolesStoreState, surfaceCompanyId: string | null): boolean {
  return Boolean(
    surfaceCompanyId &&
    state.owner &&
    state.companyId === surfaceCompanyId &&
    state.status === 'ready' &&
    !state.loading &&
    state.snapshotDigest !== null &&
    state.viewer
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The role-details editor

export interface PeopleRolesEditorBase {
  readonly title: string | null
  readonly reportsTo: string | null
  readonly descriptionRevision: number
}

export interface PeopleRolesEditorDraft {
  /** As typed; blank clears. */
  readonly title: string
  readonly reportsTo: string | null
}

export type PeopleRolesEditorError = Extract<
  CompanyPeopleRolesCopyKey,
  | 'errorConflictUpdated'
  | 'errorDenied'
  | 'errorInvalidCharacters'
  | 'errorInvalidManager'
  | 'errorMemberNotFound'
  | 'errorNoChanges'
  | 'errorRateLimited'
  | 'errorReauth'
  | 'errorSaveFailed'
  | 'errorSelfReporting'
  | 'errorTitleTooLong'
  | 'errorUnavailable'
>

export interface PeopleRolesPatch {
  readonly title?: string | null
  readonly reportsTo?: string | null
}

export type PeopleRolesTitleCheck =
  | { readonly ok: true; readonly value: string | null }
  | { readonly ok: false; readonly error: 'errorInvalidCharacters' | 'errorTitleTooLong' }

/** Blank clears to `null`; otherwise the canonical wire form, or the locked reason it cannot be saved. */
export function checkPeopleRolesTitle(raw: string): PeopleRolesTitleCheck {
  if (raw.trim() === '') {
    return { ok: true, value: null }
  }

  const sanitized = sanitizeCompanyTitle(raw)

  if (sanitized !== null) {
    return { ok: true, value: sanitized }
  }

  const collapsed = raw.normalize('NFC').trim().replace(/\s+/gu, ' ')

  return companyPeopleRolesCodePointLength(collapsed) > COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS
    ? { ok: false, error: 'errorTitleTooLong' }
    : { ok: false, error: 'errorInvalidCharacters' }
}

export type PeopleRolesEditorCheck =
  | { readonly ok: true; readonly patch: PeopleRolesPatch }
  | { readonly ok: false; readonly error: PeopleRolesEditorError }

/** Only the fields that changed; a save with nothing changed never reaches the server. */
export function checkPeopleRolesDraft(memberRef: string, base: PeopleRolesEditorBase, draft: PeopleRolesEditorDraft): PeopleRolesEditorCheck {
  const title = checkPeopleRolesTitle(draft.title)

  if (!title.ok) {
    return { ok: false, error: title.error }
  }

  if (draft.reportsTo !== null && draft.reportsTo === memberRef) {
    return { ok: false, error: 'errorSelfReporting' }
  }

  const patch: { title?: string | null; reportsTo?: string | null } = {}

  if (title.value !== base.title) {
    patch.title = title.value
  }

  if (draft.reportsTo !== base.reportsTo) {
    patch.reportsTo = draft.reportsTo
  }

  if (patch.title === undefined && patch.reportsTo === undefined) {
    return { ok: false, error: 'errorNoChanges' }
  }

  return { ok: true, patch }
}

/**
 * Rebases only the fields changed by this user onto the latest server version from a 409 conflict,
 * preserving concurrent edits made by colleagues to fields the user did not touch.
 */
export function rebasePeopleRolesDraft(
  draft: PeopleRolesEditorDraft,
  patch: PeopleRolesPatch,
  latest: PeopleRolesEditorBase
): PeopleRolesEditorDraft {
  return {
    title: Object.hasOwn(patch, 'title') ? draft.title : latest.title ?? '',
    reportsTo: Object.hasOwn(patch, 'reportsTo') ? draft.reportsTo : latest.reportsTo
  }
}

export type PeopleRolesSaveResolution =
  | { readonly kind: 'saved' }
  /** Someone else saved first: the form shows their version and the person reviews it before saving again. */
  | { readonly kind: 'conflict'; readonly base: PeopleRolesEditorBase; readonly error: 'errorConflictUpdated' }
  /** Access was withdrawn or the directory is gone: the store has evicted it and every People & roles view closes. */
  | { readonly kind: 'evicted' }
  | { readonly kind: 'error'; readonly error: PeopleRolesEditorError }

function errorFor(code: CompanyPeopleRolesErrorCode, patch: PeopleRolesPatch): PeopleRolesEditorError {
  switch (code) {
    case 'invalid':
      return typeof patch.reportsTo === 'string' ? 'errorInvalidManager' : 'errorInvalidCharacters'
    case 'too_large':
      return 'errorTitleTooLong'
    case 'rate_limited':
      return 'errorRateLimited'
    case 'unauthenticated':
      return 'errorReauth'
    case 'denied':
      return 'errorDenied'
    case 'not_found':
      return 'errorMemberNotFound'
    case 'unavailable':
      return 'errorSaveFailed'
  }
}

export function resolvePeopleRolesSave(result: MatrixCompanyMemberDescriptionPatchResult, patch: PeopleRolesPatch): PeopleRolesSaveResolution {
  if (result.outcome === 'ok') {
    return { kind: 'saved' }
  }

  if (result.outcome === 'conflict') {
    return {
      kind: 'conflict',
      base: {
        title: result.current.title,
        reportsTo: result.current.reportsTo,
        descriptionRevision: result.current.descriptionRevision
      },
      error: 'errorConflictUpdated'
    }
  }

  if (result.outcome === 'denied' || result.outcome === 'not_found') {
    return { kind: 'evicted' }
  }

  return { kind: 'error', error: errorFor(result.outcome, patch) }
}

/** The cold-failure body for a read that never produced a roster. */
export function loadFailedBody(lastError: CompanyPeopleRolesErrorCode | null, copy: CompanyPeopleRolesCopy): string {
  if (lastError === 'unauthenticated') {
    return copy.errorReauth
  }

  if (lastError === 'rate_limited') {
    return copy.errorRateLimited
  }

  return copy.loadFailedBody
}
