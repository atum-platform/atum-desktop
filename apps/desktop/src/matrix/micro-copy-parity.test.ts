import { describe, expect, it } from 'vitest'

import type { Locale } from '@/i18n'

import { assistantCardCopies } from './assistant-card/copy'
import { ASSISTANT_CARD_LABEL_COPY } from './assistant-card/label-copy'
import { BOT_COMMS_BADGE_COPY } from './bot-comms-badge-copy'
import { botCommsCopy } from './bot-comms-copy'
import { contactsDiscoveryReachCopy } from './contacts-discovery-reach-copy'
import { useContactsInviteNoticeCopy } from './contacts-invite-notice-copy'
import { MODEL_PICKER_COPY } from './model-picker-copy'
import { MODEL_PICKER_STATUS_COPY } from './model-picker-status-copy'

const LOCALES: readonly Locale[] = ['en', 'vi', 'ja', 'zh', 'zh-hant']

describe('Wave 14 micro-copy subsets stay byte-identical to canonical copy tables', () => {
  it('matches MODEL_PICKER_COPY across all 5 locales', () => {
    for (const locale of LOCALES) {
      const full = MODEL_PICKER_COPY[locale]
      const micro = MODEL_PICKER_STATUS_COPY[locale]

      expect(micro.backToAtum).toBe(full.backToAtum)
      expect(micro.useYourPlan).toBe(full.useYourPlan)
      expect(micro.fallbackAnswer).toBe(full.fallbackAnswer)
      expect(micro.googleSwitched()).toBe(full.googleSwitched())
      expect(micro.googleSwitched('GPT-6 Luna')).toBe(full.googleSwitched('GPT-6 Luna'))

      for (const reason of ['consent_off', 'offline', 'limit', 'slow', 'other'] as const) {
        expect(micro.fallbackWhy[reason]('ChatGPT')).toBe(full.fallbackWhy[reason]('ChatGPT'))
      }
    }
  })

  it('matches assistantCardCopies across all 5 locales', () => {
    for (const locale of LOCALES) {
      const full = assistantCardCopies[locale]
      const micro = ASSISTANT_CARD_LABEL_COPY[locale]

      expect(micro.menuEdit).toBe(full.menuEdit)
      expect(micro.menuRename).toBe(full.menuRename)
      expect(micro.menuInfo).toBe(full.menuInfo)
      expect(micro.sheetLabel('Atum')).toBe(full.sheetLabel('Atum'))
      expect(micro.nameField).toBe(full.nameField)
      expect(micro.nameHelper).toBe(full.nameHelper)

      for (const [problem, arg] of [
        ['empty', undefined],
        ['tooLong', undefined],
        ['mixedScripts', undefined],
        ['noLetters', undefined],
        ['checkMark', undefined],
        ['reserved', undefined],
        ['duplicate', undefined],
        ['invalidChars', undefined],
        ['invalidChars', '\u25CC\u0301'],
        ['invalidChars', '🅰'],
        ['invalidChars', 'Ж'],
        ['invalidChars', '@']
      ] as const) {
        expect(micro.problems[problem]('Atum', arg)).toBe(full.problems[problem]('Atum', arg))
      }
    }
  })

  it('matches botCommsCopy across all 5 locales', () => {
    for (const locale of LOCALES) {
      const full = botCommsCopy(locale)
      const micro = BOT_COMMS_BADGE_COPY[locale]

      expect(micro.ownersAssistant('Linh')).toBe(full.ownersAssistant('Linh'))
      expect(micro.organizationAssistant('Atum')).toBe(full.organizationAssistant('Atum'))
      expect(micro.yourAssistant).toBe(full.yourAssistant)
      expect(micro.verifiedAssistant).toBe(full.verifiedAssistant)
      expect(micro.verified).toBe(full.verified)
      expect(micro.unverifiedAssistant).toBe(full.unverifiedAssistant)
      expect(micro.inviteFrom).toBe(full.inviteFrom)
      expect(micro.attributionChecking).toBe(full.attributionChecking)
      expect(micro.attributionUnverified).toBe(full.attributionUnverified)
      expect(micro.attributionError).toBe(full.attributionError)
      expect(micro.attributionRateLimited).toBe(full.attributionRateLimited)
      expect(micro.retry).toBe(full.retry)
    }
  })

  it('keeps contactsDiscoveryReachCopy invite notice keys valid', () => {
    expect(typeof useContactsInviteNoticeCopy).toBe('function')

    for (const locale of LOCALES) {
      expect(contactsDiscoveryReachCopy(locale).inviteAcceptPostBanner).toBeTruthy()
    }
  })
})
