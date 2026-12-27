import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import type { UtilitySource } from '../../shared/atum-utilities'

import { type GoogleCredential, type GoogleService, UtilityFailure } from './google'

export interface SavedGoogleAccount {
  accountKey: string
  credentials: Partial<Record<GoogleService, GoogleCredential>>
}

export interface SavedSource extends UtilitySource {
  /** Provider IDs stay inside the encrypted, main-owned store. */
  providerRef?: string
}

export interface SavedUtilities {
  version: 3
  accounts: SavedGoogleAccount[]
  sources: SavedSource[]
  appleConnected: boolean
  workspaceProtected?: boolean
  calendarSelectionRequired?: boolean
}

export const sourceId = (): string => `s:${randomUUID()}`
export const accountId = (): string => `g:${randomUUID()}`

const googleCredentialSchema = z
  .object({
    refreshToken: z.string(),
    label: z.string(),
    clientId: z.string()
  })
  .passthrough()

const v2AccountSchema = z.object({
  accountKey: z.string(),
  credential: googleCredentialSchema
})

const v3AccountSchema = z.looseObject({
  accountKey: z.string(),
  credentials: z
    .partialRecord(z.enum(['email-calendar', 'drive']), googleCredentialSchema)
    .refine(creds => Object.keys(creds).length > 0)
})

const savedSourceSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    enabled: z.boolean(),
    state: z.enum(['connected', 'reconnect']),
    kind: z.enum(['email', 'calendar', 'drive']),
    provider: z.enum(['google', 'apple-calendar']),
    accountKey: z.string().nullable().optional()
  })
  .passthrough()

const versionedEnvelopeSchema = z
  .object({
    version: z.union([z.literal(2), z.literal(3)]),
    accounts: z.array(z.unknown()),
    sources: z.array(savedSourceSchema),
    appleConnected: z.boolean(),
    workspaceProtected: z.boolean().optional()
  })
  .passthrough()

// Retired iCloud slots are discarded regardless of their old state or credential format.
const legacySlotSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('icloud') }),
  z.object({
    provider: z.literal('apple-calendar'),
    label: z.string().optional(),
    state: z.enum(['connected', 'reconnect']).optional()
  }),
  z.object({
    provider: z.literal('google'),
    state: z.enum(['connected', 'reconnect']).optional(),
    google: googleCredentialSchema
  })
]).nullish()

const legacyEnvelopeSchema = z.object({
  email: legacySlotSchema,
  calendar: legacySlotSchema
})

/** Converts the old single-slot store without retaining an iCloud password. */
export function decodeUtilities(raw: string | null): { value: SavedUtilities; migrated: boolean } {
  if (!raw) {
    return { value: { version: 3, accounts: [], sources: [], appleConnected: false, workspaceProtected: false }, migrated: false }
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('shape')
    }

    if (parsed.version !== undefined) {
      const envelope = versionedEnvelopeSchema.parse(parsed)
      let migrated = envelope.version === 2

      const accounts: SavedGoogleAccount[] =
        envelope.version === 2
          ? z.array(v2AccountSchema).parse(envelope.accounts).map(item => ({
              accountKey: item.accountKey,
              credentials: { 'email-calendar': item.credential as GoogleCredential }
            }))
          : (z.array(v3AccountSchema).parse(envelope.accounts) as SavedGoogleAccount[])

      const sources = envelope.sources as SavedSource[]

      if (
        !sources.every(item =>
          item.provider === 'google'
            ? accounts.some(
                account =>
                  account.accountKey === item.accountKey &&
                  Boolean(account.credentials[item.kind === 'drive' ? 'drive' : 'email-calendar'])
              )
            : item.kind === 'calendar'
        )
      ) {
        throw new Error('source')
      }

      // Previous versions could retain Google-derived history after disconnect.
      // An old empty connection list is not evidence that the account is clean.
      const workspaceProtected = envelope.workspaceProtected ?? true

      if (envelope.workspaceProtected === undefined) {
        migrated = true
      }

      return {
        value: {
          ...envelope,
          version: 3,
          accounts,
          sources,
          workspaceProtected
        } as SavedUtilities,
        migrated
      }
    }

    if (!('email' in parsed) || !('calendar' in parsed)) {
      throw new Error('shape')
    }

    const legacy = legacyEnvelopeSchema.parse(parsed)
    const value: SavedUtilities = { version: 3, accounts: [], sources: [], appleConnected: false, workspaceProtected: true }

    for (const kind of ['email', 'calendar'] as const) {
      const entry = legacy[kind]

      if (!entry || entry.provider === 'icloud') {
        continue
      }

      if (entry.provider === 'apple-calendar' && kind === 'calendar') {
        value.appleConnected = true
        // Expanded by the first successful native calendar inventory.
        value.sources.push({
          id: sourceId(),
          kind,
          provider: 'apple-calendar',
          accountKey: null,
          label: entry.label as string,
          state: entry.state as UtilitySource['state'],
          enabled: true,
          providerRef: '*'
        })
      } else if (entry.provider === 'google' && entry.google) {
        const credential = entry.google as GoogleCredential
        let account = value.accounts.find(item => item.credentials['email-calendar']?.refreshToken === credential.refreshToken)

        if (!account) {
          account = { accountKey: accountId(), credentials: { 'email-calendar': credential } }
          value.accounts.push(account)
        }

        value.sources.push({
          id: sourceId(),
          kind,
          provider: 'google',
          accountKey: account.accountKey,
          label: kind === 'email' ? credential.label : 'Primary calendar',
          detail: credential.label,
          state: entry.state as UtilitySource['state'],
          enabled: true,
          ...(kind === 'calendar' ? { providerRef: 'primary', primary: true } : {})
        })
      } else {
        throw new Error('connection')
      }
    }

    return { value, migrated: true }
  } catch {
    throw new UtilityFailure('storage')
  }
}
