import { companySpaceScope, patchCompanySpacePreferences } from '../company-space-store'
import { requestTeamSpaceSettings } from '../settings-requests'

import { CompanyBotAvatar } from './company-bot-avatar'
import { useCompanyBot } from './company-bot-store'

export interface CompanyBotDmIntroProps {
  accountKey: string
  companyId: string
}

/**
 * The very start of a member's chat with the company bot, drawn by the client (C-05 – C-07): portrait, name,
 * handle, role line, one sentence, the visibility line and the board. The owner also gets the way into the bot's
 * profile. Nothing here is a message, so nothing is posted and nothing needs hiding later.
 */
export function CompanyBotDmIntro({ accountKey, companyId }: CompanyBotDmIntroProps) {
  const bot = useCompanyBot(accountKey, companyId)
  const { copy } = bot
  const profile = bot.row?.profile
  const company = bot.companyName?.trim()

  return (
    <section aria-label={bot.name} className="grid min-w-0 justify-items-start gap-2" data-company-bot-dm-intro>
      <CompanyBotAvatar agentUserId={bot.agentUserId} avatarMxc={bot.avatarMxc} className="size-16" companyId={companyId} localPortrait={bot.localPortrait} name={bot.name} />
      <div className="grid min-w-0 gap-0.5">
        <h2 className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-2 text-(--ak-ink) [font:var(--ak-t-title)]">
          <span className="min-w-0 break-words" data-company-bot-dm-intro-name>{bot.name}</span>
          {bot.handle && (
            <span className="rounded-full bg-(--atum-ink)/6 px-2 py-0.5 text-(--ak-ink-2) [font:var(--ak-t-callout)]" data-company-bot-dm-intro-handle>
              @{bot.handle}
            </span>
          )}
        </h2>
        {company && <p className="text-(--ak-ink-2) [font:var(--ak-t-callout)]" data-company-bot-dm-intro-role>{copy.dmIntroRole(company)}</p>}
      </div>
      <p className="max-w-[60ch] break-words text-(--ak-ink) [font:var(--ak-t-body)]" data-company-bot-dm-intro-prompt>{copy.dmIntroPrompt(bot.name)}</p>
      <p className="max-w-[60ch] break-words text-(--ak-ink-3) [font:var(--ak-t-callout)]" data-company-bot-dm-intro-visibility>
        {copy.dmIntroVisibility(bot.name)}
      </p>
      <div className="mt-1 flex flex-wrap gap-2">
        <button className="ak-btn ak-btn--sm" data-company-bot-dm-intro-board
          onClick={() => patchCompanySpacePreferences(companySpaceScope(accountKey, companyId), { tab: 'board' })} type="button">
          {copy.dmIntroOpenBoard}
        </button>
        {profile?.canEdit && (
          <button className="ak-btn ak-btn--sm" data-company-bot-dm-intro-customize onClick={() => requestTeamSpaceSettings('ai', companySpaceScope(accountKey, companyId))} type="button">
            {copy.nudgeAction}
          </button>
        )}
      </div>
    </section>
  )
}
