import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'

import { defaultCompanyBotPresetAsset } from '../../assets/company-bot-presets'
import { MatrixMemberAvatar } from '../member-avatar'

import { companyBotLocalPortrait } from './company-bot-store'

export interface CompanyBotAvatarProps {
  className: string
  companyId: string
  name: string
  avatarMxc: string | null
  agentUserId: string | null
  /** A portrait chosen in this editor and not saved yet. */
  previewUrl?: string
}

/**
 * The company bot's portrait. A committed `mxc://` portrait is read through the bot's own Matrix profile (the
 * existing member-avatar media path); one this window uploaded paints from its local bytes; a bot with no portrait
 * wears the company's deterministic preset (`parseInt(companyId[0..8], 16) mod 8`), the same one on every client.
 */
export function CompanyBotAvatar({ agentUserId, avatarMxc, className, companyId, name, previewUrl }: CompanyBotAvatarProps) {
  const local = previewUrl ?? companyBotLocalPortrait(avatarMxc)

  if (!local && avatarMxc && agentUserId) {
    return (
      <span className={className} data-company-bot-avatar="mxc">
        <MatrixMemberAvatar avatarMxc={avatarMxc} className="size-full" id={agentUserId} name={name} presence={false} />
      </span>
    )
  }

  const fallback = !local && !avatarMxc ? defaultCompanyBotPresetAsset(companyId).url : undefined

  return (
    <AtumAssistantAvatar
      avatarUrl={local ?? fallback ?? null}
      className={className}
      id={agentUserId ?? companyId}
      name={name}
      rosterAvatar
      testId={local ? 'company-bot-avatar-local' : fallback ? 'company-bot-avatar-preset' : 'company-bot-avatar-initial'}
    />
  )
}
