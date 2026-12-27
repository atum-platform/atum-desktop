import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import type { MatrixCompanyBotProfileBridge } from '../../../shared/matrix-company-bot-profile'
import { useAssistantCardCopy } from '../assistant-card/copy'

import { closeCompanyBotProfile, type CompanyBotProfileTarget } from './company-bot-profile-sheet'
import { CompanyBotSettings } from './company-bot-settings'
import { useCompanyBotName } from './company-bot-store'

export default function CompanyBotProfileSheet({ bridge, compact, target }: {
  bridge?: MatrixCompanyBotProfileBridge
  compact: boolean
  target: CompanyBotProfileTarget
}) {
  const copy = useAssistantCardCopy()
  const name = useCompanyBotName(target.accountKey, target.companyId)
  const content = useRef<HTMLDivElement>(null)

  return (
    <Dialog onOpenChange={open => !open && closeCompanyBotProfile()} open>
      <DialogContent
        aria-describedby={undefined}
        className={cn('atum-sheet atum-assistant-card', compact && 'atum-assistant-card-compact')}
        data-company-bot-profile-sheet={target.companyId}
        onEscapeKeyDown={event => {
          // Esc steps back one level, as on the assistant card: a field being typed in first, then the sheet.
          const field = event.target as HTMLElement | null

          if (field?.closest('input, textarea')) {
            event.preventDefault()
            field.blur()
            content.current?.focus()
          }
        }}
        onOpenAutoFocus={event => {
          event.preventDefault()
          content.current?.focus()
        }}
        ref={content}
        showCloseButton={false}
        tabIndex={-1}
      >
        <DialogTitle className="sr-only">{copy.sheetLabel(name)}</DialogTitle>
        <div className="atum-card-top">
          <Button data-company-bot-profile-done onClick={closeCompanyBotProfile} variant="text">
            {copy.done}
          </Button>
        </div>
        <div className="atum-card-body pt-2" data-compact={compact || undefined}>
          <CompanyBotSettings accountKey={target.accountKey} companyId={target.companyId} {...(bridge ? { bridge } : {})} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
