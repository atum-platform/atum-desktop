import { useStore } from '@nanostores/react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { Bell, BellOff, MoreHorizontal, Palette } from '@/lib/icons'

import type { MatrixRoom } from '../../../shared/matrix'
import { useChatCopy } from '../chat-copy'
import { CompanyAIAvatar } from '../company-ai-status'
import { useRoomFlag } from '../conversation-menu'
import { runMatrixCommand } from '../text-document-actions'

import { CompanyBotAvatar } from './company-bot-avatar'
import { useCompanyBot, useCompanyBotName } from './company-bot-store'
import { useTeamSpaceCopy } from './copy'
import { teamSpaceKey } from './keys'
import { $companyPrivateCos } from './private-cos-store'

type PrivateCosRoom = Pick<MatrixRoom, 'companyPrivateCos' | 'id' | 'muted'>

export function usePrivateCosName(accountKey: string, companyId: string | undefined): string {
  return useCompanyBotName(accountKey, companyId)
}

export function CompanyBotNameFor({ accountKey, companyId }: { accountKey: string; companyId: string | undefined }) {
  return <>{useCompanyBotName(accountKey, companyId)}</>
}

export function PrivateCosFaceFor({ accountKey, className, room }: {
  accountKey: string
  className: string
  room: PrivateCosRoom
}) {
  const companyId = room.companyPrivateCos?.companyId
  const bot = useCompanyBot(accountKey, companyId)
  const key = companyId ? teamSpaceKey(accountKey, companyId) : ''
  const state = useStore($companyPrivateCos, { keys: [key] })[key]
  if (companyId) {
    return (
      <CompanyBotAvatar
        agentUserId={bot.agentUserId}
        avatarMxc={bot.avatarMxc}
        className={className}
        companyId={companyId}
        localPortrait={bot.localPortrait}
        name={bot.name}
      />
    )
  }
  const principal = state && 'binding' in state.view
    ? state.view.binding.agentPrincipal
    : room.companyPrivateCos?.membershipIncarnation ?? room.id
  return <CompanyAIAvatar className={className} name={bot.name} principal={principal} />
}

export function PrivateCosMenu({ fail, onBackground, room }: {
  fail?(cause?: unknown): void
  onBackground?: () => void
  room: PrivateCosRoom
}) {
  const chat = useChatCopy()
  const { team } = useTeamSpaceCopy()
  const mute = useRoomFlag(Boolean(room.muted))
  return (
    <DropdownMenu>
      <Tip label={team.conversationMenu}>
        <DropdownMenuTrigger asChild>
          <Button aria-label={team.conversationMenu} data-matrix-private-cos-menu size="icon-sm" variant="ghost">
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem
          disabled={mute.busy}
          onSelect={() => mute.change(
            !mute.value,
            () => runMatrixCommand({ kind: 'mute', roomId: room.id, muted: !mute.value }),
            fail ?? (() => {})
          )}
        >
          {mute.value ? <Bell aria-hidden /> : <BellOff aria-hidden />}
          {mute.value ? chat.unmute : chat.mute}
        </DropdownMenuItem>
        {onBackground && (
          <DropdownMenuItem onSelect={onBackground}>
            <Palette aria-hidden />
            {chat.background}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
