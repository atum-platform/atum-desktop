import { describe, expect, it } from 'vitest'

import { COMPANY_ONBOARDING_COPY_LOCALES, companyOnboardingCopy } from './company-onboarding-copy'

const JARGON_PATTERNS = [
  /\b0677\b/u,
  /\bS1\b/u,
  /\bS2\b/u,
  /\bS4\b/u,
  /\bMatrix\b/iu,
  /\bSynapse\b/iu,
  /\bRPC\b/u,
  /\bepoch\b/iu,
  /\bincarnation\b/iu,
  /\boutbox\b/iu,
  /\blease\b/iu,
  /\bpower level\b/iu,
  /\bDM\b/u
]

const VI_FORBIDDEN = [
  /nhân viên/iu,
  /đào tạo/iu,
  /tín dụng/iu,
  /\bProtons\b/iu,
  /\bApps\b/u,
  /~\/Atum/u,
  /name_bot/iu,
  /trả lại/iu
]

const ERROR_CODES = [
  'unauthenticated',
  'denied',
  'rate_limited',
  'conflict',
  'invalid',
  'unavailable',
  'room_not_ready',
  'unknown_code'
] as const

describe('company-onboarding-copy (S4 locked copy)', () => {
  it('covers all 5 Team Space locales with Unicode NFC normalized, jargon-free strings', () => {
    expect(COMPANY_ONBOARDING_COPY_LOCALES).toEqual(['en', 'vi', 'ja', 'zh', 'zh-hant'])

    for (const locale of COMPANY_ONBOARDING_COPY_LOCALES) {
      const c = companyOnboardingCopy(locale)
      const values = [
        c.preparingTitle('Evelyn'),
        c.preparingBody('Acme Labs'),
        c.greetingPendingTitle('Evelyn'),
        c.greetingPendingBody,
        c.verifyingRoomTitle('Evelyn'),
        c.verifyingRoomBody,
        c.sendGatedHint,
        c.failedTitle('Evelyn'),
        c.failedBody('Acme Labs'),
        c.retryAction,
        c.retryingLabel,
        c.openDefaultChannelAction('general'),
        ...ERROR_CODES.map(code => c.errorMessage(code))
      ]

      for (const text of values) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(text).toBe(text.normalize('NFC'))

        for (const pattern of JARGON_PATTERNS) {
          expect(text, `jargon ${pattern} in ${locale}: ${text}`).not.toMatch(pattern)
        }

        if (locale === 'vi') {
          for (const forbidden of VI_FORBIDDEN) {
            expect(text, `vi forbidden ${forbidden}: ${text}`).not.toMatch(forbidden)
          }
        }
      }
    }

    // Unknown locale falls back cleanly to English.
    expect(companyOnboardingCopy('fr').retryAction).toBe(companyOnboardingCopy('en').retryAction)
  })
})
