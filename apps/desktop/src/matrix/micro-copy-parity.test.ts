import { describe, expect, it } from 'vitest'

import type { MatrixExecutionPolicyView } from '../../shared/execution-policy'
import { matrixAgentDeskText } from '../../shared/matrix-agent-desk-copy'
import { matrixAgentScreenText } from '../../shared/matrix-agent-screen-copy'
import { isAssistantNameLocked as fullIsAssistantNameLocked, PRIMARY_ASSISTANT_KEEPS_NAME as fullKeepsName } from '../../shared/matrix-assistant-name'
import { isAssistantNameLocked, PRIMARY_ASSISTANT_KEEPS_NAME } from '../../shared/matrix-assistant-name-lock'
import { matrixCompanyBoardCopy } from '../../shared/matrix-company-board-copy'
import { matrixCompanyBotCopy } from '../../shared/matrix-company-bot-copy'
import { matrixCompanyCopy } from '../../shared/matrix-company-copy'
import { matrixTeamSpaceCopy } from '../../shared/matrix-team-space-copy'

import { agentDeskComposerSteer } from './agent-desk-prompt-copy'
import { agentScreenPromptCopy } from './agent-screen-prompt-copy'
import { personalContactsButtonTitle } from './contacts/button-copy'
import { personalContactsCopy } from './contacts/copy'
import { executionPolicyRosterLine as slimExecutionPolicyRosterLine } from './execution-policy-availability'
import { executionPolicyRosterLine as fullExecutionPolicyRosterLine } from './execution-policy-trigger'
import { rosterCreateButtonCopy } from './roster-create-button-copy'
import { rosterCreateCopy } from './roster-create-copy'
import { teamSpacePersonalChatCopy } from './team-space/personal-chat-copy'

const LOCALES = ['vi', 'en', 'ja', 'zh', 'zh-hant'] as const

describe('Wave 15 micro-copy parity against untouched mobile-export source tables', () => {
  it('matches contacts/copy.ts title across all 5 locales', () => {
    for (const locale of LOCALES) {
      expect(personalContactsButtonTitle(locale)).toBe(personalContactsCopy(locale).title)
    }
  })

  it('matches roster-create-copy.ts button/filter keys across all 5 locales', () => {
    for (const locale of LOCALES) {
      const full = rosterCreateCopy(locale)
      const slim = rosterCreateButtonCopy(locale)
      expect(slim).toEqual({
        addFriendTitle: full.addFriendTitle,
        assistants: full.assistants,
        filterAll: full.filterAll,
        filterFavourites: full.filterFavourites,
        filterLowPriority: full.filterLowPriority,
        filterMenu: full.filterMenu,
        filterUnread: full.filterUnread,
        groups: full.groups,
        newAssistant: full.newAssistant,
        people: full.people
      })
    }
  })

  it('matches matrix-agent-desk-copy.ts composerSteer across all 5 locales', () => {
    for (const locale of LOCALES) {
      expect(agentDeskComposerSteer(locale, 'Luna')).toBe(matrixAgentDeskText(locale).composerSteer('Luna'))
    }
  })

  it('matches matrix-agent-screen-copy.ts prompt keys across all 5 locales', () => {
    for (const locale of LOCALES) {
      const full = matrixAgentScreenText(locale)
      const slim = agentScreenPromptCopy(locale)
      expect(slim.agentWaiting('Luna')).toBe(full.agentWaiting('Luna'))
      expect(slim.takeOver).toBe(full.takeOver)
    }
  })

  it('matches Team Space / Company / Board / Bot copy subsets across all 5 locales', () => {
    for (const locale of LOCALES) {
      const ts = matrixTeamSpaceCopy(locale)
      const co = matrixCompanyCopy(locale)
      const board = matrixCompanyBoardCopy(locale)
      const bot = matrixCompanyBotCopy(locale)
      const slim = teamSpacePersonalChatCopy(locale)

      expect(slim.archivedBanner).toBe(ts.archivedBanner)
      expect(slim.channelAttachments).toBe(ts.channelAttachments)
      expect(slim.conversationAttachments).toBe(ts.conversationAttachments)
      expect(slim.conversationsLoading).toBe(ts.conversationsLoading)
      expect(slim.privateAttachments).toBe(ts.privateAttachments)
      expect(slim.mentionChannelConfirm).toBe(ts.mentionChannelConfirm)
      expect(slim.mentionChannelConfirmTitle(1)).toBe(ts.mentionChannelConfirmTitle(1))
      expect(slim.mentionChannelConfirmTitle(12)).toBe(ts.mentionChannelConfirmTitle(12))
      expect(slim.mentionChannelConfirmBody).toBe(ts.mentionChannelConfirmBody)
      expect(slim.mentionHereConfirmBody(1)).toBe(ts.mentionHereConfirmBody(1))
      expect(slim.mentionHereConfirmBody(12)).toBe(ts.mentionHereConfirmBody(12))
      expect(slim.personalNotes).toBe(ts.personalNotes)
      expect(slim.you).toBe(ts.you)
      expect(slim.railInvitations).toBe(ts.inviteSheet.railInvitations)
      expect(slim.loadingChannels).toBe(co.loadingChannels)
      expect(slim.turnIntoTask).toBe(board.turnIntoTask)
      expect(slim.taskCaptureFailed).toBe(board.taskCaptureFailed)
      expect(slim.taskAdded).toBe(board.taskAdded)
      expect(slim.openTask).toBe(board.openTask)
      expect(slim.composerPlaceholder('Atum Bot')).toBe(bot.composerPlaceholder('Atum Bot'))
    }
  })

  it('matches matrix-assistant-name.ts primary rename lock flag', () => {
    expect(PRIMARY_ASSISTANT_KEEPS_NAME).toBe(fullKeepsName)
    expect(isAssistantNameLocked({ isDefault: true })).toBe(fullIsAssistantNameLocked({ isDefault: true }))
    expect(isAssistantNameLocked({ isDefault: false })).toBe(fullIsAssistantNameLocked({ isDefault: false }))
  })

  it('matches execution-policy-trigger.ts executionPolicyRosterLine across all 5 locales', () => {
    const macId = '00000000-0000-4000-8000-b454f82c5857'
    const baseView: MatrixExecutionPolicyView = {
      policy: {
        profile: 'atum.execution-policy/1',
        agentPrincipal: 'moon',
        revision: 1,
        order: [`mac:${macId}`, 'cloud'],
        disabled: [],
        source: 'saved'
      },
      status: {
        profile: 'atum.execution-status/1',
        agentPrincipal: 'moon',
        policyRevision: 1,
        asOf: 1_700_000_000_000,
        order: [`mac:${macId}`, 'cloud'],
        disabled: [],
        state: 'idle',
        current: `mac:${macId}`,
        desired: `mac:${macId}`,
        destinations: {
          [`mac:${macId}`]: { state: 'ready', observedAt: 1_700_000_000_000 },
          cloud: { state: 'ready', observedAt: 1_700_000_000_000 }
        }
      },
      stale: false,
      deviceNames: { [macId]: { displayName: 'Mac mini', thisMac: false } }
    }

    for (const locale of LOCALES) {
      expect(slimExecutionPolicyRosterLine(locale, baseView, false)).toBe(fullExecutionPolicyRosterLine(locale, baseView, false))
      expect(slimExecutionPolicyRosterLine(locale, { ...baseView, deviceNames: {} }, false)).toBe(
        fullExecutionPolicyRosterLine(locale, { ...baseView, deviceNames: {} }, false)
      )
      expect(slimExecutionPolicyRosterLine(locale, { ...baseView, status: { ...baseView.status!, current: 'cloud', desired: 'cloud' } }, false)).toBe(
        fullExecutionPolicyRosterLine(locale, { ...baseView, status: { ...baseView.status!, current: 'cloud', desired: 'cloud' } }, false)
      )
    }
  })
})
