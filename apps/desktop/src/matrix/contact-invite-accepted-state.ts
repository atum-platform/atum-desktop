import { atom } from 'nanostores'

import type { PersonalContact } from '../../shared/matrix-contacts'

export interface ContactInviteAccepted {
  serial: number
  userId: string
  deviceId: string
  inviter: string
  /** When the accept request left this window (ms since epoch). */
  startedAt: number
  /** A fresh list must have landed before the notice can report an outcome. */
  outcome?: ContactInviteAcceptedOutcome
}

export const $matrixContactInviteAccepted = atom<readonly ContactInviteAccepted[]>([])

let acceptSerial = 0

export function recordContactInviteAccepted(value: Omit<ContactInviteAccepted, 'serial'>): void {
  const others = $matrixContactInviteAccepted.get().filter(
    item => item.userId === value.userId && item.deviceId === value.deviceId && item.inviter !== value.inviter
  )

  $matrixContactInviteAccepted.set([...others, { ...value, serial: ++acceptSerial }])
}

/** Clock slack between this Mac and the server when a v1 book cannot say who created a contact. */
const CREATED_SLACK_MS = 120_000

export type ContactInviteAcceptedOutcome = 'added' | 'already' | 'full' | 'skipped'

/** Parity-tested against `PERSONAL_CONTACTS_MAX_COUNT` in `micro-copy-parity.test.ts` so eager boot skips `shared/matrix-contacts` Zod schemas. */
export const PERSONAL_CONTACTS_MAX_LIMIT = 500

export function contactInviteAcceptedOutcome(
  contact: PersonalContact | undefined,
  count: number,
  startedAt: number
): ContactInviteAcceptedOutcome {
  if (contact) {
    if (contact.origin === 'invite') {
      return 'added'
    }

    if (contact.origin === 'manual') {
      return 'already'
    }

    const created = Date.parse(contact.createdAt)

    return Number.isFinite(created) && created >= startedAt - CREATED_SLACK_MS ? 'added' : 'already'
  }

  return count >= PERSONAL_CONTACTS_MAX_LIMIT ? 'full' : 'skipped'
}
