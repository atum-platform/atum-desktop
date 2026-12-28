import { useStore } from '@nanostores/react'
import { lazy, Suspense, useState } from 'react'

import { AuthFrame } from '@/app/atum/auth-frame'
import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'

import { MATRIX_SNAPSHOT_UNAVAILABLE, matrixAccountUnavailable } from './account-unavailable-state'
import { useMatrixCopy } from './copy'
import { $matrixDesktopServices } from './desktop-services'
import { MatrixLanguageSettings } from './language'
import { useLaunchCopy } from './launch-copy'
import { useSignInCopy } from './sign-in-copy'
import { MatrixSignOutConfirm } from './sign-out'
import { MATRIX_ENGINE_ERRORS } from './startup-blocking'

export { MATRIX_SNAPSHOT_UNAVAILABLE, matrixAccountUnavailable }

const LazyMatrixFeedbackForm = lazy(() =>
  import('./desktop-settings').then(module => ({ default: module.MatrixFeedbackForm }))
)

/**
 * The compact window for an account it can't open: the saved sign-in can't be read, its
 * session can't be reached before anything is known about it, or a sign-out didn't finish
 * its cleanup. One heading, one sentence, one main action (Try again, or Sign out to finish
 * signing out) and, under it, the quiet way to start over: signing out, confirmed in place.
 */
export function MatrixAccountUnavailable({
  onRetry,
  onSignOut,
  snapshot
}: {
  onRetry(): Promise<unknown>
  onSignOut(): Promise<unknown>
  snapshot: MatrixSnapshot
}) {
  const { t } = useI18n()
  const copy = useMatrixCopy()
  const words = useSignInCopy()
  const launch = useLaunchCopy()
  const services = useStore($matrixDesktopServices)
  const [pending, setPending] = useState(false)
  const [panel, setPanel] = useState<'feedback' | 'sign-out' | null>(null)
  const signOutPending = snapshot.error === 'matrix_sign_out_pending'
  // Nothing known about an account here: a Mac that never signed in has nothing to sign out.
  const unknown = snapshot.error === MATRIX_SNAPSHOT_UNAVAILABLE
  const feedback = Boolean(services?.reporting.configured && window.atumDesktopServices)

  const { help, title } = signOutPending
    ? { title: words.signOutPendingTitle, help: words.signOutPendingHelp }
    : snapshot.error === 'matrix_vault_unavailable'
      ? { title: words.vaultTitle, help: words.vaultHelp }
      : MATRIX_ENGINE_ERRORS.has(snapshot.error ?? '')
        ? {
            title: launch.engineTitle,
            help: snapshot.error === 'matrix_disk_full' ? launch.diskFullHelp : launch.engineHelp
          }
        : { title: words.unavailableTitle, help: words.unavailableHelp }

  const act = () => {
    setPending(true)
    void (signOutPending ? onSignOut() : onRetry()).finally(() => setPending(false))
  }

  return (
    <AuthFrame
      align="top"
      aside={
        <div className="flex justify-end">
          <MatrixLanguageSettings quiet />
        </div>
      }
      brand={
        <BrandMark className="size-10 rounded-[var(--atum-r-sidebar)] shadow-[0_0_0_1px_var(--atum-line-strong)]" />
      }
      description={help}
      title={title}
    >
      <div className="mt-7 flex flex-col gap-3" data-matrix-account-unavailable>
        <Button
          aria-busy={pending || undefined}
          className="h-11 w-full rounded-[var(--atum-r-input)] text-[0.875rem]"
          disabled={pending}
          onClick={act}
          type="button"
        >
          {signOutPending ? copy.signOut : t.matrixShell.turnRetry}
        </Button>
        {panel === 'sign-out' ? (
          <div className="rounded-[var(--atum-r-card)] bg-(--atum-sunk) px-4 py-3.5">
            <MatrixSignOutConfirm onCancel={() => setPanel(null)} snapshot={snapshot} />
          </div>
        ) : panel === 'feedback' ? (
          <div className="rounded-[var(--atum-r-card)] bg-(--atum-sunk) px-4 py-3.5" data-matrix-account-feedback>
            <p className="text-(length:--atum-t-control) font-semibold text-(--atum-ink)">{launch.feedback}</p>
            <Suspense fallback={null}>
              <LazyMatrixFeedbackForm onClose={() => setPanel(null)} />
            </Suspense>
          </div>
        ) : (
          // The quiet ways out: tell Atum, or start over (confirmed in place).
          <div className="flex items-center justify-center gap-4">
            {feedback && (
              <Button onClick={() => setPanel('feedback')} size="sm" type="button" variant="text">
                {launch.feedback}
              </Button>
            )}
            {!signOutPending && !unknown && (
              <Button onClick={() => setPanel('sign-out')} size="sm" type="button" variant="text">
                {copy.signOut}
              </Button>
            )}
          </div>
        )}
      </div>
    </AuthFrame>
  )
}
