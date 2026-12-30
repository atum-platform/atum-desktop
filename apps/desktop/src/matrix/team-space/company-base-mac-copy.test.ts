import { describe, expect, it } from 'vitest'

import {
  COMPANY_BASE_MAC_REFUSAL_STATUS,
  type CompanyBaseMacErrorCode
} from '../../../shared/matrix-company-base-mac'

import { COMPANY_BASE_MAC_COPY_LOCALES, companyBaseMacCopy } from './company-base-mac-copy'

const JARGON_PATTERNS = [
  /\b0676\b/u,
  /\bS[1-7]\b/u,
  /\bepoch\b/iu,
  /\bpossession proof\b/iu,
  /\bMCP\b/u,
  /\benrollment\b/iu,
  /\bheartbeat\b/iu,
  /\btombstone\b/iu,
  /\bEd25519\b/iu,
  /\bP-256\b/iu,
  /\bSPKI\b/iu,
  /\bSHA-256\b/iu
]

const VIETNAMESE_DENIED = [
  /nhân viên/iu,
  /đào tạo/iu,
  /tín dụng/iu,
  /\bProtons\b/u,
  /\bApps\b/u,
  /~\/Atum/u,
  /name_bot/u,
  /trả lại/iu
]

function collectStrings(locale: string): Array<[string, string]> {
  const c = companyBaseMacCopy(locale)

  const refusalCodes = [
    ...(Object.keys(COMPANY_BASE_MAC_REFUSAL_STATUS) as CompanyBaseMacErrorCode[]),
    'local_device_not_ready' as const,
    'unknown_fallback' as const
  ]

  return [
    ['sectionTitle', c.sectionTitle('Skinexa')],
    ['sectionTitleGeneric', c.sectionTitleGeneric],
    ['sectionDescription', c.sectionDescription('Skinexa')],
    ['planConsent', c.planConsent],
    ['fallbackNotice', c.fallbackNotice],
    ['readOnlyNotice', c.readOnlyNotice],
    ['thisMacBadge', c.thisMacBadge],
    ['otherMacFallbackLabel', c.otherMacFallbackLabel],
    ['statusLoading', c.statusLoading],
    ['statusUnset', c.statusUnset],
    ['statusCleared', c.statusCleared],
    ['statusActiveThisMacReady', c.statusActiveThisMacReady],
    ['statusActiveThisMacOffline', c.statusActiveThisMacOffline],
    ['statusActiveThisMacExpired', c.statusActiveThisMacExpired],
    ['statusActiveOtherMacReady', c.statusActiveOtherMacReady('Minh’s Mac')],
    ['statusActiveOtherMacOffline', c.statusActiveOtherMacOffline('Minh’s Mac')],
    ['statusActiveOtherMacExpired', c.statusActiveOtherMacExpired('Minh’s Mac')],
    ['statusSwitching', c.statusSwitching],
    ['statusClearing', c.statusClearing],
    ['statusCapabilityOff', c.statusCapabilityOff],
    ['lastSeen', c.lastSeen('2m ago')],
    ['expiresOn', c.expiresOn('Jan 1, 2027')],
    ['actionEnable', c.actionEnable],
    ['actionSwitchToThisMac', c.actionSwitchToThisMac],
    ['actionTurnOff', c.actionTurnOff],
    ['actionRefresh', c.actionRefresh],
    ['actionRetry', c.actionRetry],
    ['actionCancel', c.actionCancel],
    ['confirmReplaceTitle', c.confirmReplaceTitle],
    ['confirmReplaceBody', c.confirmReplaceBody('Minh’s Mac', 'Skinexa')],
    ['confirmReplaceConfirm', c.confirmReplaceConfirm],
    ['confirmClearTitle', c.confirmClearTitle],
    ['confirmClearBody', c.confirmClearBody],
    ['confirmClearConfirm', c.confirmClearConfirm],
    ...refusalCodes.map(code => [`error.${code}`, c.errorMessage(code)] as [string, string])
  ]
}

describe('team-space/company-base-mac-copy locked copy table', () => {
  it('ships all five Team Space locales with NFC normalization and zero engineering jargon', () => {
    expect(COMPANY_BASE_MAC_COPY_LOCALES).toEqual(['en', 'vi', 'ja', 'zh', 'zh-hant'])
    expect(companyBaseMacCopy('fr').sectionTitleGeneric).toBe(companyBaseMacCopy('en').sectionTitleGeneric)

    for (const locale of COMPANY_BASE_MAC_COPY_LOCALES) {
      const entries = collectStrings(locale)

      for (const [key, text] of entries) {
        expect(text.trim().length, `${locale}.${key} must be non-empty`).toBeGreaterThan(0)
        expect(text, `${locale}.${key} must be Unicode NFC`).toBe(text.normalize('NFC'))

        for (const jargon of JARGON_PATTERNS) {
          expect(text, `${locale}.${key} matched jargon ${jargon}`).not.toMatch(jargon)
        }
      }
    }
  })

  it('passes Vietnamese copy guard glossary rules', () => {
    const viEntries = collectStrings('vi')

    for (const [key, text] of viEntries) {
      for (const denied of VIETNAMESE_DENIED) {
        expect(text, `vi.${key} matched denied term ${denied}`).not.toMatch(denied)
      }
    }
  })
})
