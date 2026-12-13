import {
  contactCodePointLength,
  PERSONAL_CONTACTS_LIMITS,
  type PersonalContact,
  type PersonalContactTextFieldKind,
  sanitizeContactText
} from '../../../shared/matrix-contacts'
import { normalizeMatrixRosterQuery } from '../roster-model'

import type { PersonalContactsCopy } from './copy'

/** What one editor field holds once checked: canonical text, a cleared field, or why it can't be saved. */
export type ContactFieldCheck = { value: string | null } | { error: 'tooLong' | 'invalid' }

const LIMIT: Record<PersonalContactTextFieldKind, number> = {
  alias: PERSONAL_CONTACTS_LIMITS.aliasMaxCodePoints,
  relationship: PERSONAL_CONTACTS_LIMITS.relationshipMaxCodePoints,
  note: PERSONAL_CONTACTS_LIMITS.noteMaxCodePoints
}

const HORIZONTAL_SPACE_RUN = /[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/gu

/** How long the text will be once trimmed and its spaces collapsed, in code points (the wire's unit). */
function canonicalLength(raw: string, kind: PersonalContactTextFieldKind): number {
  const collapsed = raw.normalize('NFC').replace(HORIZONTAL_SPACE_RUN, ' ')
  const shaped = kind === 'note' ? collapsed.replace(/ *\n */gu, '\n').replace(/^[ \n]+|[ \n]+$/gu, '') : collapsed.trim()

  return contactCodePointLength(shaped)
}

/**
 * Checks one field the way the platform will (`sanitizeContactText`, Slice 1): blank clears it,
 * otherwise it becomes canonical text, or fails as too long or as carrying characters the
 * contract refuses (controls, bidi overrides, line separators, a line break in a one-line field).
 */
export function checkContactField(raw: string, kind: PersonalContactTextFieldKind): ContactFieldCheck {
  if (!raw.replace(/[\s\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/gu, '')) {
    return { value: null }
  }

  const clean = sanitizeContactText(raw, kind)

  if (clean !== null) {
    return { value: clean }
  }

  return canonicalLength(raw, kind) > LIMIT[kind] ? { error: 'tooLong' } : { error: 'invalid' }
}

/** The locked words for a field that can't be saved. */
export function contactFieldError(
  copy: PersonalContactsCopy,
  kind: PersonalContactTextFieldKind,
  error: 'tooLong' | 'invalid'
): string {
  if (error === 'invalid') {
    return copy.errorInvalidCharacters
  }

  return kind === 'alias'
    ? copy.errorAliasTooLong
    : kind === 'relationship'
      ? copy.errorRelationshipTooLong
      : copy.errorNoteTooLong
}

/** Every outcome a save, edit or removal can end in other than success. */
export type ContactFailureOutcome =
  | { outcome: 'conflict'; scope?: 'book' | 'contact'; current: PersonalContact | null }
  | { outcome: 'limit_reached' }
  | { outcome: 'subject_unavailable' }
  | { outcome: 'not_found' }
  | { outcome: 'invalid' }
  | { outcome: 'too_large' }
  | { outcome: 'unauthenticated' }
  | { outcome: 'denied' }
  | { outcome: 'rate_limited' }
  | { outcome: 'unavailable' }

/** The locked sentence for a failed save, edit or removal; never a code, never silence. */
export function contactOutcomeMessage(copy: PersonalContactsCopy, result: ContactFailureOutcome): string {
  switch (result.outcome) {
    case 'conflict':
      if (result.current) {
        return copy.errorConflictUpdated
      }

      return result.scope === 'book' ? copy.staleBanner : copy.errorConflictRemoved

    case 'limit_reached':
      return copy.errorLimitReached

    case 'subject_unavailable':
      return copy.errorSubjectUnavailable

    case 'rate_limited':
      return copy.errorRateLimited

    case 'unauthenticated':
      return copy.errorReauth

    case 'invalid':

    case 'too_large':
      return copy.errorInvalidCharacters

    case 'not_found':

    case 'denied':

    case 'unavailable':
      return copy.errorUnavailable
  }
}

/** What the list shows and finds a contact by: your name for them, their @handle, relationship and note. */
export interface ContactPresentation {
  contact: PersonalContact
  /** Your name for them, else the name you chat under, else their @handle. */
  name: string
  /** `@handle`, when verified. */
  handle?: string
}

/** A contact matches when every word of the query is in its name, @handle, relationship or note. */
export function contactMatchesQuery(row: ContactPresentation, query: string): boolean {
  const needle = normalizeMatrixRosterQuery(query.trim().replace(/^@/u, ''))

  if (!needle) {
    return true
  }

  const haystack = normalizeMatrixRosterQuery(
    [row.name, row.contact.alias, row.handle?.replace(/^@/u, ''), row.contact.relationship, row.contact.note]
      .filter(Boolean)
      .join('\n')
  )

  return needle.split(/\s+/u).every(word => haystack.includes(word))
}
