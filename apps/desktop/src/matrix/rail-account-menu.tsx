import { useStore } from '@nanostores/react'
import { type ReactNode, type RefObject, useRef } from 'react'

import { ProtonMark } from '@/components/brand/proton-mark'
import { StatusDot } from '@/components/status-dot'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { LogOut, MessageCircle, MoodSmile, RefreshCw, Settings } from '@/lib/icons'

import type { MatrixSnapshot } from '../../shared/matrix'
import { matrixPresenceCopy } from '../../shared/matrix-presence-copy'

import { useMatrixCopy } from './copy'
import { $matrixDesktopServices, useMatrixDesktopServicesCopy } from './desktop-services'
import { accountTone, type MatrixAccountEntry, OwnAvatar } from './rail-account'
import { $matrixSignOutOpen } from './sign-out-atoms'
import type { ProtonsWalletData } from './store/protons-pane'
import { $matrixFeedbackOpen } from './update-footer'
import { matrixWalletCopy } from './wallet-copy'

export function MatrixRailAccountMenu({
  attention,
  balance,
  fail,
  handleLine,
  name,
  onOpenChange,
  onOpenProtons,
  onOpenSettings,
  onOpenStatus,
  onTopUp,
  open,
  phone,
  snapshot,
  status,
  triggerRef
}: {
  attention?: ReactNode
  balance?: ProtonsWalletData
  fail: () => void
  handleLine?: string
  name: string
  onOpenChange(open: boolean): void
  onOpenProtons?(): void
  onOpenSettings(): void
  onOpenStatus(): void
  onTopUp?(): void
  open: boolean
  phone?: MatrixAccountEntry
  snapshot: MatrixSnapshot
  status: string | null
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const copy = useMatrixCopy()
  const { locale, t } = useI18n()
  const shell = t.matrixShell
  const tone = accountTone(snapshot.state)
  const services = useStore($matrixDesktopServices)
  const feedbackCopy = useMatrixDesktopServicesCopy()
  // Feedback is offered only where it can be delivered.
  const feedback = Boolean(services?.reporting.configured && window.atumDesktopServices)
  const interactedOutsideRef = useRef(false)

  return (
    <DropdownMenu onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      {/* The app's one menu recipe (styles.css › T3 overlays), as every other menu wears it:
          only the width is the account menu's own. */}
      <DropdownMenuContent
        align="end"
        className={attention ? 'w-80' : 'w-64'}
        data-matrix-account-menu
        onCloseAutoFocus={event => {
          event.preventDefault()

          if (!interactedOutsideRef.current) {
            triggerRef.current?.focus()
          }

          interactedOutsideRef.current = false
        }}
        onInteractOutside={event => {
          if (!triggerRef.current?.contains(event.target as Node)) {
            interactedOutsideRef.current = true
          }
        }}
        onPointerDownOutside={event => {
          if (triggerRef.current?.contains(event.target as Node)) {
            event.preventDefault()
          }
        }}
        side="right"
        sideOffset={10}
      >
        {attention && <div className="pt-0.5">{attention}</div>}
        {/* Who is signed in: the Kit's 28px circle (the rail's face, larger), the name at the
            rows' size and the handle as a menu label, on the rows' 8px inset. */}
        <div className="flex items-center gap-2 px-2 py-1.5" data-matrix-account-identity>
          <OwnAvatar className="shrink-0" snapshot={snapshot} />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-medium">{name}</span>
            {/* The handle only when it says something the name does not. */}
            {handleLine && (
              <span className="block truncate text-xs text-(--app-theme-muted-foreground)">{handleLine}</span>
            )}
          </span>
        </div>
        {status && (
          <div className="mx-1 mb-1 flex items-center gap-2 rounded-lg bg-(--atum-sunk) px-2 py-1.5" role="status">
            {tone && <StatusDot tone={tone} />}
            <span className="min-w-0 flex-1 truncate text-xs text-(--app-theme-muted-foreground)">{status}</span>
          </div>
        )}
        {(snapshot.state === 'offline' || snapshot.state === 'error') && (
          <DropdownMenuItem onSelect={() => void window.atumMatrix.retry().catch(fail)}>
            <RefreshCw aria-hidden />
            {copy.retry}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {snapshot.identity && snapshot.state === 'ready' && (
          <DropdownMenuItem data-matrix-set-status onSelect={onOpenStatus}>
            <MoodSmile aria-hidden />
            {matrixPresenceCopy(locale).status}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem data-matrix-open-settings onSelect={onOpenSettings}>
          <Settings aria-hidden />
          {shell.settings}
          <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
        </DropdownMenuItem>
        {phone && (
          <DropdownMenuItem data-matrix-open-phone onSelect={phone.onOpen}>
            {phone.icon}
            {phone.label}
          </DropdownMenuItem>
        )}
        {balance && (
          // Protons opens Settings → Protons; the trailing "Top up" opens the top-up.
          <div className="flex items-center gap-1" role="none">
            <DropdownMenuItem
              className="min-w-0 flex-1"
              data-matrix-open-protons
              onSelect={onOpenProtons ?? onOpenSettings}
            >
              <ProtonMark />
              {t.atum.protons.title}
            </DropdownMenuItem>
            {onTopUp && (
              <DropdownMenuItem className="atum-account-topup" data-matrix-account-topup onSelect={onTopUp}>
                {matrixWalletCopy(locale).topUpShort}
              </DropdownMenuItem>
            )}
          </div>
        )}
        {feedback && (
          <DropdownMenuItem data-matrix-open-feedback onSelect={() => $matrixFeedbackOpen.set(true)}>
            <MessageCircle aria-hidden />
            {feedbackCopy.feedbackOpen}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem data-matrix-sign-out onSelect={() => $matrixSignOutOpen.set(true)}>
          <LogOut aria-hidden />
          {copy.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
