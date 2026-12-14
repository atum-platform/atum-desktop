import { describe, expect, it } from 'vitest'

import {
  MATRIX_COMPANY_BOT_COPY_LOCALES,
  matrixCompanyBotCopy
} from './matrix-company-bot-copy'

const english = matrixCompanyBotCopy('en') as unknown as Record<string, unknown>

// Build retired-moniker & internal-codename detectors programmatically so the
// test file itself carries zero forbidden strings while strictly guarding all
// rendered copy values in all 5 locales.
const RETIRED_TERM_PATTERNS: readonly RegExp[] = [
  new RegExp(['chief', 'of', 'staff'].join('\\s+'), 'iu'),
  new RegExp(`\\b${['c', 'o', 's'].join('')}\\b`, 'iu'),
  new RegExp(`\\b${['pri', 'vate'].join('')}\\b`, 'iu'),
  new RegExp(['trợ\\s+lý', 'điều\\s+hành'].join('\\s+'), 'iu'),
  new RegExp(`\\b(?:${['her', 'mes'].join('')}|${['mat', 'rix'].join('')})\\b`, 'iu')
]

function collectRenderedValues(locale: string): Array<[string, string]> {
  const copy = matrixCompanyBotCopy(locale)

  return [
    ['defaultBotName', copy.defaultBotName('SKINEXA')],
    ['defaultBotNameFallback', copy.defaultBotNameFallback],
    ['createStepTitle', copy.createStepTitle],
    ['createStepHelper', copy.createStepHelper('SKINEXA')],
    ['createNameLabel', copy.createNameLabel],
    ['createNamePlaceholder', copy.createNamePlaceholder],
    ['createHandleLabel', copy.createHandleLabel],
    ['createHandlePlaceholder', copy.createHandlePlaceholder],
    ['createHandleHelper', copy.createHandleHelper],
    ['createHandleUnavailableNotice', copy.createHandleUnavailableNotice('evelyn_bot')],
    ['composerPlaceholder', copy.composerPlaceholder('Evelyn')],
    ['askBot', copy.askBot('Evelyn')],
    ['dmIntroRole', copy.dmIntroRole('SKINEXA')],
    ['dmIntroPrompt', copy.dmIntroPrompt('Evelyn')],
    ['dmIntroVisibility', copy.dmIntroVisibility('Evelyn')],
    ['dmIntroOpenBoard', copy.dmIntroOpenBoard],
    ['nudgeTitle', copy.nudgeTitle],
    ['nudgeBody', copy.nudgeBody],
    ['nudgeAction', copy.nudgeAction],
    ['nudgeDismiss', copy.nudgeDismiss],
    ['stateSettingUp', copy.stateSettingUp('Evelyn')],
    ['statePaused', copy.statePaused('Evelyn')],
    ['stateUnfunded', copy.stateUnfunded('Evelyn')],
    ['stateAttention', copy.stateAttention('Evelyn')],
    ['stateNotProvisioned', copy.stateNotProvisioned('Evelyn')],
    ['leaveCompanyNotice', copy.leaveCompanyNotice('SKINEXA', 'Evelyn')],
    ['themeSection', copy.themeSection],
    ['themeFromLogo', copy.themeFromLogo],
    ['themeReset', copy.themeReset],
    ['themeNeutralFallback', copy.themeNeutralFallback],
    ['generalWelcome', copy.generalWelcome('Evelyn', 'SKINEXA')],
    ['portraitPickerLabel', copy.portraitPickerLabel],
    ['portraitChoosePhoto', copy.portraitChoosePhoto],
    ['portraitRemovePhoto', copy.portraitRemovePhoto],
    ['portraitUploadFailed', copy.portraitUploadFailed],
    ['portraitHttpsRejected', copy.portraitHttpsRejected],
    ['modelLabel', copy.modelLabel],
    ['modelManagedByAtum', copy.modelManagedByAtum],
    ['ownerOnlyEditNotice', copy.ownerOnlyEditNotice],
    ['ownerOnlyReadOnlyBadge', copy.ownerOnlyReadOnlyBadge],
    ['instructionsLabel', copy.instructionsLabel],
    ['instructionsPlaceholder', copy.instructionsPlaceholder],
    ['instructionsOwnerOnlyHint', copy.instructionsOwnerOnlyHint],
    ['saveAction', copy.saveAction],
    ['savingAction', copy.savingAction],
    ['savedNotice', copy.savedNotice],
    ['handleChecking', copy.handleChecking],
    ['handleAvailable', copy.handleAvailable('evelyn_bot')],
    ['handleUnavailable', copy.handleUnavailable('@evelyn_bot')],
    ['handleReserved', copy.handleReserved('evelyn_bot')],
    ['handleInvalid', copy.handleInvalid],
    ['handleSuffixRequired', copy.handleSuffixRequired],
    ['handlePendingNotice', copy.handlePendingNotice('evelyn_bot')],
    ['handleAssignedNotice', copy.handleAssignedNotice('evelyn_bot')],
    ['handleRenameCooldown(1)', copy.handleRenameCooldown('Evelyn', 1)],
    ['handleRenameCooldown(14)', copy.handleRenameCooldown('Evelyn', 14)],
    ['revisionConflictTitle', copy.revisionConflictTitle],
    ['revisionConflictBody', copy.revisionConflictBody],
    ['revisionConflictRetry', copy.revisionConflictRetry],
    ['nameReservedError', copy.nameReservedError],
    ['deniedError', copy.deniedError],
    ['unavailableError', copy.unavailableError],
    ['rateLimitedError', copy.rateLimitedError],
    ['legacyWelcomePush', copy.legacyWelcomePush('Evelyn')]
  ]
}

describe('Locked 5-locale company bot copy', () => {
  it('covers exactly the 5 desktop locales and falls back to en for unknown locales', () => {
    expect([...MATRIX_COMPANY_BOT_COPY_LOCALES]).toEqual(['en', 'vi', 'ja', 'zh', 'zh-hant'])
    expect(matrixCompanyBotCopy('fr')).toBe(matrixCompanyBotCopy('en'))
  })

  it.each(MATRIX_COMPANY_BOT_COPY_LOCALES.filter(locale => locale !== 'en'))(
    '%s has exact key and value-type parity with en',
    locale => {
      const copy = matrixCompanyBotCopy(locale) as unknown as Record<string, unknown>

      expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort())

      for (const [key, value] of Object.entries(copy)) {
        expect(typeof value, key).toBe(typeof english[key])

        if (typeof value === 'string') {
          expect(value.trim().length, key).toBeGreaterThan(0)
        }
      }
    }
  )

  it.each(MATRIX_COMPANY_BOT_COPY_LOCALES)(
    '%s renders every key non-empty, free of broken interpolations, and free of banned terms',
    locale => {
      const rendered = collectRenderedValues(locale)

      for (const [key, text] of rendered) {
        expect(text.trim().length, `${locale}.${key}`).toBeGreaterThan(0)
        expect(text, `${locale}.${key}`).not.toMatch(/undefined|\[object|NaN/u)

        for (const pattern of RETIRED_TERM_PATTERNS) {
          expect(text, `${locale}.${key} matched ${pattern}`).not.toMatch(pattern)
        }
      }
    }
  )

  it('enforces the <= 240-char #general welcome bound for max-length bot (40) + company (120) across all 5 locales', () => {
    const maxBot = 'B'.repeat(40)
    const maxCompany = 'C'.repeat(120)

    for (const locale of MATRIX_COMPANY_BOT_COPY_LOCALES) {
      const body = matrixCompanyBotCopy(locale).generalWelcome(maxBot, maxCompany)

      expect(body).toContain(maxBot)
      expect(body).toContain(maxCompany)
      expect([...body].length, locale).toBeLessThanOrEqual(240)
    }
  })

  it('formats English singular/plural handle cooldown and normalizes @ prefix on handles', () => {
    const en = matrixCompanyBotCopy('en')

    expect(en.handleRenameCooldown('Evelyn', 1)).toBe("You can change Evelyn's handle again in 1 day.")
    expect(en.handleRenameCooldown('Evelyn', 30)).toBe("You can change Evelyn's handle again in 30 days.")
    expect(en.createHandleUnavailableNotice('evelyn_bot')).toContain('@evelyn_bot')
    expect(en.createHandleUnavailableNotice('@evelyn_bot')).not.toContain('@@evelyn_bot')
  })
})
