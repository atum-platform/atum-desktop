import { atom } from 'nanostores'

import {
  type MatrixWorkBridge,
  parseWorkAccountConsentRecord,
  parseWorkAccountConsentSetInput,
  type WorkAccountConsentRecord,
  type WorkAccountConsentSetInput
} from '../../../shared/matrix-work'

export type WorkAccountConsentStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface WorkAccountConsentState {
  status: WorkAccountConsentStatus
  record: WorkAccountConsentRecord | null
  error: string | null
}

const INITIAL_WORK_ACCOUNT_CONSENT: WorkAccountConsentState = {
  status: 'idle',
  record: null,
  error: null
}

/**
 * Account-level once-and-done Work subscription consent state.
 * Strict error-as-empty invariant: load or write errors NEVER fabricate `state: 'off'`;
 * they keep `status: 'error'` and preserve any last confirmed record for the current account.
 */
export const $workAccountConsent = atom<WorkAccountConsentState>(INITIAL_WORK_ACCOUNT_CONSENT)

export type WorkAccountConsentBridge = Partial<
  Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent' | 'revokeAccountConsent'>
>

function defaultWorkBridge(): WorkAccountConsentBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.atumMatrix?.work
}

let accountConsentGeneration = 0
let accountConsentReading: Promise<WorkAccountConsentRecord | null> | undefined

function consentErrorCode(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

/** Update the cached account consent record after an external confirmed write for the active account. */
export function syncWorkAccountConsentRecord(record: WorkAccountConsentRecord): void {
  const parsed = parseWorkAccountConsentRecord(record)

  if (parsed) {
    $workAccountConsent.set({ status: 'ready', record: parsed, error: null })
  }
}

/**
 * Read the account-level Work consent record (deduplicating concurrent reads per account generation).
 * Never collapses transport, bridge, or validation errors into `state: 'off'`.
 */
export function refreshWorkAccountConsent(
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord | null> {
  if (!bridge?.readAccountConsent) {
    const previous = $workAccountConsent.get()
    $workAccountConsent.set({ status: 'error', record: previous.record, error: 'work_consent_unavailable' })

    return Promise.resolve(null)
  }

  const owner = accountConsentGeneration
  const previous = $workAccountConsent.get()
  $workAccountConsent.set({ status: 'loading', record: previous.record, error: null })

  accountConsentReading ??= bridge
    .readAccountConsent()
    .then(
      value => {
        if (owner !== accountConsentGeneration) {
          return null
        }

        const parsed = parseWorkAccountConsentRecord(value)

        if (!parsed) {
          const latest = $workAccountConsent.get()
          $workAccountConsent.set({ status: 'error', record: latest.record, error: 'work_consent_bad_reply' })

          return null
        }

        $workAccountConsent.set({ status: 'ready', record: parsed, error: null })

        return parsed
      },
      error => {
        if (owner !== accountConsentGeneration) {
          return null
        }

        const latest = $workAccountConsent.get()
        $workAccountConsent.set({
          status: 'error',
          record: latest.record,
          error: consentErrorCode(error, 'work_consent_unavailable')
        })

        return null
      }
    )
    .finally(() => {
      if (owner === accountConsentGeneration) {
        accountConsentReading = undefined
      }
    })

  return accountConsentReading
}

/**
 * Grant or update account-level once-and-done Work consent.
 * Updates `$workAccountConsent` on confirmed server receipt; preserves last known record on error.
 */
export async function grantWorkAccountConsent(
  input: WorkAccountConsentSetInput = { alsoWhenScheduled: true },
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord> {
  const validated = parseWorkAccountConsentSetInput(input)

  if (!validated) {
    throw new Error('work_consent_input_invalid')
  }

  if (!bridge?.setAccountConsent) {
    const previous = $workAccountConsent.get()
    $workAccountConsent.set({ status: 'error', record: previous.record, error: 'work_consent_unavailable' })
    throw new Error('work_consent_unavailable')
  }

  const owner = accountConsentGeneration

  try {
    const raw = await bridge.setAccountConsent(validated)

    if (owner !== accountConsentGeneration) {
      throw new Error('work_account_changed')
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'on') {
      const latest = $workAccountConsent.get()
      $workAccountConsent.set({ status: 'error', record: latest.record, error: 'work_consent_not_confirmed' })
      throw new Error('work_consent_not_confirmed')
    }

    $workAccountConsent.set({ status: 'ready', record: parsed, error: null })

    return parsed
  } catch (error) {
    if (owner === accountConsentGeneration) {
      const latest = $workAccountConsent.get()
      $workAccountConsent.set({
        status: 'error',
        record: latest.record,
        error: consentErrorCode(error, 'work_consent_unavailable')
      })
    }

    throw error
  }
}

/**
 * Revoke account-level Work consent across all Macs and plans.
 * Updates `$workAccountConsent` on confirmed server receipt; preserves last known record on error.
 */
export async function revokeWorkAccountConsent(
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord> {
  if (!bridge?.revokeAccountConsent) {
    const previous = $workAccountConsent.get()
    $workAccountConsent.set({ status: 'error', record: previous.record, error: 'work_consent_unavailable' })
    throw new Error('work_consent_unavailable')
  }

  const owner = accountConsentGeneration

  try {
    const raw = await bridge.revokeAccountConsent()

    if (owner !== accountConsentGeneration) {
      throw new Error('work_account_changed')
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'off') {
      const latest = $workAccountConsent.get()
      $workAccountConsent.set({ status: 'error', record: latest.record, error: 'work_consent_not_confirmed' })
      throw new Error('work_consent_not_confirmed')
    }

    $workAccountConsent.set({ status: 'ready', record: parsed, error: null })

    return parsed
  } catch (error) {
    if (owner === accountConsentGeneration) {
      const latest = $workAccountConsent.get()
      $workAccountConsent.set({
        status: 'error',
        record: latest.record,
        error: consentErrorCode(error, 'work_consent_unavailable')
      })
    }

    throw error
  }
}

/** Drop the departing account's consent state and cancel in-flight read/write attribution. */
export function resetWorkAccountConsent(): void {
  accountConsentGeneration++
  accountConsentReading = undefined
  $workAccountConsent.set(INITIAL_WORK_ACCOUNT_CONSENT)
}
