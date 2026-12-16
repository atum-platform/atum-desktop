import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import type { MatrixCompanyBotProfileBridge } from '../../../shared/matrix-company-bot-profile'
import { useAssistantCardCopy } from '../assistant-card/copy'

import { CompanyBotSettings } from './company-bot-settings'
import { useCompanyBotName } from './company-bot-store'
import { teamSpaceKey } from './keys'

/**
 * The company bot's profile, opened like a person's in Slack: a click on its face or name (the private chat's
 * header, its messages, a channel's overview). One sheet for the window, keyed to the account and company that
 * opened it, and to the room it was opened from when there was one.
 */
export interface CompanyBotProfileTarget {
  accountKey: string
  companyId: string
  /** The room it was opened from: leaving that room takes the sheet with it. */
  roomId?: string
}

export const $companyBotProfile = atom<CompanyBotProfileTarget | null>(null)

export function openCompanyBotProfile(target: CompanyBotProfileTarget): void {
  $companyBotProfile.set(target)
}

export function closeCompanyBotProfile(): void {
  $companyBotProfile.set(null)
}

/**
 * Mounted once beside the assistant card. It shows the same profile Company Settings › AI shows
 * (`CompanyBotSettings`): every member reads it, the owner edits it in place. Another account, or leaving
 * the room it was opened from, closes it, so nothing from one account or company shows in another.
 */
export function CompanyBotProfileHost({ accountKey, bridge, compact, roomId }: {
  /** The signed-in Team Space account (`teamSpaceAccountKey`). */
  accountKey: string
  /** Tests inject the preload bridge; the window's own is used otherwise. */
  bridge?: MatrixCompanyBotProfileBridge
  compact: boolean
  /** The open room, if any. */
  roomId: string | undefined
}) {
  const target = useStore($companyBotProfile)
  const stale = Boolean(target && (target.accountKey !== accountKey || (target.roomId !== undefined && target.roomId !== roomId)))

  useEffect(() => {
    if (stale) {
      closeCompanyBotProfile()
    }
  }, [stale])

  if (!target || stale) {
    return null
  }

  return (
    <CompanyBotProfileSheet
      bridge={bridge}
      compact={compact}
      key={teamSpaceKey(target.accountKey, target.companyId)}
      target={target}
    />
  )
}

function CompanyBotProfileSheet({ bridge, compact, target }: {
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

/**
 * A click target that opens the company bot's profile (its face and name in a header, a message's sender). It
 * names itself the way the assistant card does ("Evelyn info"), in the reader's language.
 */
export function CompanyBotProfileButton({ children, className, target, ...rest }: {
  children: ReactNode
  className?: string
  target: CompanyBotProfileTarget
} & Omit<ComponentProps<'button'>, 'children' | 'className' | 'onClick' | 'type'>) {
  const copy = useAssistantCardCopy()
  const name = useCompanyBotName(target.accountKey, target.companyId)

  return (
    <button
      aria-label={copy.sheetLabel(name)}
      className={className}
      data-company-bot-profile-open={target.companyId}
      onClick={event => {
        event.stopPropagation()
        openCompanyBotProfile(target)
      }}
      type="button"
      {...rest}
    >
      {children}
    </button>
  )
}
