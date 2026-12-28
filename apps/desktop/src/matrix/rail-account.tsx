import { useStore } from '@nanostores/react'
import { lazy, type ReactNode, Suspense, useEffect, useId, useRef, useState } from 'react'

import type { StatusTone } from '@/components/status-dot'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'

import { useConversationCopy } from './conversation-copy'
import { useMatrixCopy } from './copy'
import { useOwnMatrixHandle } from './person-handles'
import { matrixPersonLabel, matrixPersonName } from './person-name'
import { MatrixProfileAvatar } from './profile-avatar'
import { $matrixSignOutOpen } from './sign-out-atoms'
import type { ProtonsWalletData } from './store/protons-pane'
import { $matrixFeedbackOpen } from './update-footer'

const loadMatrixRailAccountMenu = () =>
  import('./rail-account-menu').then(module => ({ default: module.MatrixRailAccountMenu }))
const LazyMatrixRailAccountMenu = lazy(loadMatrixRailAccountMenu)

const LazyMatrixFeedbackDialog = lazy(() =>
  import('./desktop-settings').then(module => ({ default: module.MatrixFeedbackDialog }))
)
const LazyMatrixStatusEditor = lazy(() =>
  import('./status-editor').then(module => ({ default: module.MatrixStatusEditor }))
)
const LazyMatrixSignOutDialog = lazy(() =>
  import('./sign-out').then(module => ({ default: module.MatrixSignOutDialog }))
)

/**
 * The signed-in person as the window shows them: the name they set (kept once seen), else
 * their @handle, else the word for someone unnamed; never their Matrix ID, which is opaque
 * for new people (ledger AC8). `handle` is the directory's answer for them, once it came.
 */
export function useOwnName(snapshot: MatrixSnapshot): { handle?: string; name: string } {
  const userId = snapshot.identity?.userId ?? ''
  const member = matrixPersonName(snapshot.members?.find(value => value.userId === userId)?.name, userId)
  const [known, setKnown] = useState<{ userId: string; name: string } | null>(null)
  const handle = useOwnMatrixHandle(userId || undefined, Boolean(snapshot.domainEnabled))
  const { unnamed } = useConversationCopy()

  useEffect(() => {
    if (member && (known?.userId !== userId || known.name !== member)) {
      setKnown({ userId, name: member })
    }
  }, [known, member, userId])

  const profileName =
    snapshot.ownProfile?.userId === userId ? matrixPersonName(snapshot.ownProfile.displayName, userId) : undefined

  const name =
    profileName ??
    (known?.userId === userId ? known.name : undefined) ??
    matrixPersonLabel({ handle, ownerUserId: userId, unnamed, userId }).name

  return { handle, name }
}

/** The @handle line under a name, only when it says something the name does not. */
export function ownHandleLine({ handle, name }: { handle?: string; name: string }): string | undefined {
  return handle && `@${handle}` !== name ? `@${handle}` : undefined
}

/** Healthy is quiet: a dot only while the account is not connected. */
export function accountTone(state: MatrixSnapshot['state']): StatusTone | null {
  if (state === 'error') {
    return 'bad'
  }

  return state === 'offline' || state === 'connecting' ? 'warn' : null
}

export function OwnAvatar({ className, snapshot }: { className: string; snapshot: MatrixSnapshot }) {
  const { name } = useOwnName(snapshot)

  return (
    <MatrixProfileAvatar
      className={className}
      id={snapshot.identity?.userId ?? ''}
      name={name}
      profile={snapshot.ownProfile}
      ready={snapshot.state === 'ready'}
      scopeKey={`${snapshot.petScope ?? ''}/${snapshot.identity?.userId}/${snapshot.identity?.deviceId}`}
      target={{ kind: 'human' }}
    />
  )
}

/** An entry a feature adds to the account's menu or Settings: its own words and icon. */
export interface MatrixAccountEntry {
  icon: ReactNode
  label: string
  onOpen(): void
}

/**
 * The account at the foot of the rail, where the old roster footer was: who is signed
 * in, Settings (⌘,), the phone, Protons once there is a wallet, feedback, and signing
 * out (confirmed first; with no recovery key saved, setting one up is offered first).
 * Status shows only when something is wrong, with the one thing to do about it.
 */
export function MatrixRailAccount({
  attention,
  attentionLabel,
  attentionMarker,
  balance,
  fail,
  onOpenChange,
  onOpenProtons,
  onOpenRecovery,
  onOpenSettings,
  onTopUp,
  open,
  phone,
  snapshot
}: {
  /** What waits for the person (the bell's old list, owner 2026-11-24): drawn at the top of the face. */
  attention?: ReactNode
  /** Set while an item waits: the face wears a red dot and says this to assistive tech. */
  attentionLabel?: string
  /** The waiting item's kind, or `count` for several (`data-matrix-attention`). */
  attentionMarker?: string
  /** The wallet, once its provider exists: the Protons row opens Settings. No balance is shown here. */
  balance?: ProtonsWalletData
  fail: () => void
  onOpenChange(open: boolean): void
  onOpenProtons?(): void
  /** Settings › Privacy & Security, where the recovery key is set up. */
  onOpenRecovery?(): void
  onOpenSettings(): void
  /** The top-up beside the Protons row, the same one Settings → Protons and the Store open. */
  onTopUp?(): void
  open: boolean
  /** "Use on phone", owned by the phone feature. */
  phone?: MatrixAccountEntry
  snapshot: MatrixSnapshot
}) {
  const copy = useMatrixCopy()
  const { t } = useI18n()
  const shell = t.matrixShell
  const own = useOwnName(snapshot)
  const { name } = own
  const handleLine = ownHandleLine(own)
  const feedbackOpen = useStore($matrixFeedbackOpen)
  const signOutOpen = useStore($matrixSignOutOpen)
  const [statusOpen, setStatusOpen] = useState(false)
  const [menuMounted, setMenuMounted] = useState(open)
  // Latch each dialog mounted on first open so chunks stay evicted at boot while Radix
  // Dialog exit animations still play cleanly on close.
  const [feedbackMounted, setFeedbackMounted] = useState(false)
  const [statusMounted, setStatusMounted] = useState(false)
  const [signOutMounted, setSignOutMounted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) {
      setMenuMounted(true)
    }
  }, [open])

  useEffect(() => {
    if (feedbackOpen) {
      setFeedbackMounted(true)
    }
  }, [feedbackOpen])

  useEffect(() => {
    if (statusOpen) {
      setStatusMounted(true)
    }
  }, [statusOpen])

  useEffect(() => {
    if (signOutOpen) {
      setSignOutMounted(true)
    }
  }, [signOutOpen])

  const statusId = useId()

  const status =
    snapshot.state === 'offline'
      ? copy.offline
      : snapshot.state === 'connecting'
        ? copy.connecting
        : snapshot.state === 'error'
          ? shell.accountDisconnected
          : null

  const toggleMenu = (next: boolean) => {
    if (next) {
      void loadMatrixRailAccountMenu()
      setMenuMounted(true)
    }

    onOpenChange(next)
  }

  return (
    <>
      <span className="relative inline-flex shrink-0">
        {/* A constant label: dropping the tip while open would remount the trigger. */}
        <Tip label={name} side="right">
          <button
            aria-describedby={status ? statusId : undefined}
            aria-expanded={open}
            aria-haspopup="menu"
            aria-label={`${shell.account}: ${name}${attentionLabel ? ` · ${attentionLabel}` : ''}`}
            className="atum-nav-item atum-rail-account relative"
            data-matrix-attention={attentionMarker}
            data-matrix-rail-account
            onFocus={() => void loadMatrixRailAccountMenu()}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                toggleMenu(!open)
              } else if (event.key === 'ArrowDown') {
                event.preventDefault()
                toggleMenu(true)
              }
            }}
            onPointerDown={event => {
              if (event.button !== 0 || event.ctrlKey) {
                return
              }

              if (!open) {
                event.preventDefault()
              }

              toggleMenu(!open)
            }}
            onPointerEnter={() => void loadMatrixRailAccountMenu()}
            ref={triggerRef}
            type="button"
          >
            {/* A 24px face in the rail's 36px frame, the nav glyphs' weight (owner 2026-11-30). */}
            <span className="atum-rail-account-face grid size-6 place-items-center" data-matrix-rail-account-face>
              <OwnAvatar className="size-6 rounded-full text-[0.625rem]" snapshot={snapshot} />
            </span>
            {attentionLabel && (
              <span
                aria-hidden
                className="absolute top-1 right-1 size-2 rounded-full bg-(--atum-danger) animate-in fade-in-0 duration-150 motion-reduce:animate-none"
                data-matrix-attention-badge="danger"
              />
            )}
            {/* Trouble is named accessibly and in the opened account menu, not marked on the face. */}
            {status && (
              <span className="sr-only" id={statusId}>
                {status}
              </span>
            )}
          </button>
        </Tip>
        {(open || menuMounted) && (
          <Suspense fallback={null}>
            <LazyMatrixRailAccountMenu
              attention={attention}
              balance={balance}
              fail={fail}
              handleLine={handleLine}
              name={name}
              onOpenChange={onOpenChange}
              onOpenProtons={onOpenProtons}
              onOpenSettings={onOpenSettings}
              onOpenStatus={() => setStatusOpen(true)}
              onTopUp={onTopUp}
              open={open}
              phone={phone}
              snapshot={snapshot}
              status={status}
              triggerRef={triggerRef}
            />
          </Suspense>
        )}
      </span>
      {feedbackMounted && (
        <Suspense fallback={null}>
          <LazyMatrixFeedbackDialog />
        </Suspense>
      )}
      {statusMounted && (
        <Suspense fallback={null}>
          <LazyMatrixStatusEditor onOpenChange={setStatusOpen} open={statusOpen} snapshot={snapshot} />
        </Suspense>
      )}
      {signOutMounted && (
        <Suspense fallback={null}>
          <LazyMatrixSignOutDialog onSetUpRecovery={onOpenRecovery} snapshot={snapshot} />
        </Suspense>
      )}
    </>
  )
}
