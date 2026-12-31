import type { ComponentProps } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { FirstRunConnections, type FirstRunPresentation } from '@/app/connections/first-run-connections'
import { useFirstRunGreetingPhase } from '@/app/connections/first-run-controller'
import { firstRunConnectionsCopy } from '@/app/connections/first-run-copy'
import { MarkdownContent } from '@/components/assistant-ui/markdown-surface'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { matrixFirstRunCopy } from '../../shared/matrix-first-run-copy'

import { accountUsesAtumFree } from './google-account-free'
import { MatrixLaunchNotice, matrixLaunchNoticeKind } from './launch-notice'
import { MATRIX_MARKDOWN_HOST } from './markdown-host'
import { primaryAgent } from './room-agent'
import { TypingDots } from './typing-indicator'

// Where the conversational first run belongs is one rule for the window and for main (which uses
// it to know that the person's first words answer the welcome): shared/matrix-first-run-place.ts.
export { matrixFirstRunPlace } from '../../shared/matrix-first-run-place'

// Keep one lazy component identity when the welcome settles into an ordinary chat message.
export function MatrixFirstRun(props:
  | { card: ComponentProps<typeof MatrixFirstRunCard> }
  | { panel: ComponentProps<typeof MatrixFirstRunPanel> }
  | { connections: ComponentProps<typeof FirstRunConnections> }
  | { recovery: ComponentProps<typeof MatrixFolderAccessRecovery> }
) {
  if ('card' in props) { return <MatrixFirstRunCard {...props.card} /> }
  if ('panel' in props) { return <MatrixFirstRunPanel {...props.panel} /> }
  if ('recovery' in props) { return <MatrixFolderAccessRecovery {...props.recovery} /> }

  return <FirstRunConnections {...props.connections} />
}

const BUBBLE =
  'matrix-chat-bubble max-w-[32.5rem] rounded-[18px] bg-(--atum-user-bubble,var(--ak-fill-quiet)) px-4 py-2.5 text-pretty text-start text-(length:--atum-t-chat) leading-(--atum-lh-chat) text-(--atum-user-bubble-ink,var(--atum-ink))'

function actualAssistantName(snapshot: MatrixSnapshot, fallback?: string): string {
  return primaryAgent(snapshot)?.name?.trim() || fallback?.trim() || 'Atum'
}

function FirstRunTypingBubble({ label }: { label: string }) {
  return (
    <p aria-label={label} className="atum-typing-bubble" data-matrix-first-run-greeting="pending" role="status">
      <TypingDots size="md" />
    </p>
  )
}

/**
 * Pure: how the welcome card draws the Connections list. Minute one stays on the `'ask'` row from the first frame, never
 * waiting on the welcome and never restoring Folders, Messages or Mac control when Google is dismissed (`firstRunEffectivePresentation`
 * still falls back to the plain list only for a welcome settled in an earlier session).
 */
export function firstRunPresentation(_skipped: boolean): FirstRunPresentation {
  return 'ask'
}

/**
 * The assistant's first real chat presentation: its own welcome, and beside it from the first frame the minute-one row (the
 * account's AI-plan opt-in when it applies, Connect Google · Not now). The welcome never holds the row back:
 * - while the welcome is written: a typing bubble;
 * - no welcome after the wait: the request goes once more, with "Taking a little longer…" under the bubble;
 * - still nothing: one quiet line and Try again. No ready-made greeting ever stands in (owner rule: no canned agent text).
 *
 * The welcome invites the person to rename the assistant; they answer in the chat and it renames itself
 * (electron/matrix/first-run-naming.ts). After a skip the welcome stays with the same list under it.
 */
export function MatrixFirstRunCard({
  assistantName: fallbackName,
  greeting,
  greetingPending = false,
  resendGreeting,
  roomId,
  skipped = false,
  snapshot,
  waiting
}: {
  assistantName?: string
  /** The assistant's generated welcome (markdown). */
  greeting?: string
  /** The welcome request went out and no answer has arrived yet. */
  greetingPending?: boolean
  /** Sends the welcome request once more (the route the composer uses for this room). */
  resendGreeting?: () => Promise<unknown>
  roomId?: string
  skipped?: boolean
  snapshot: MatrixSnapshot
  /** Count the wait even without a request out (before the chat exists). Defaults to `greetingPending`. */
  waiting?: boolean
}) {
  const { locale } = useI18n()
  const copy = firstRunConnectionsCopy(locale)
  const primary = primaryAgent(snapshot)
  const name = actualAssistantName(snapshot, fallbackName)
  const awaitingGreeting = !greeting && (waiting ?? greetingPending)
  const { phase, tryAgain } = useFirstRunGreetingPhase({ resend: resendGreeting, waiting: awaitingGreeting })
  const stage = greeting ? 'generated' : skipped && !awaitingGreeting ? 'quiet' : phase

  return (
    <div
      className="@container w-full max-w-[40rem] [align-self:safe_center]"
      data-matrix-first-run={skipped ? 'skipped' : snapshot.firstRun ?? 'open'}
      data-matrix-first-run-stage={stage}
    >
      {/* In a narrow chat the choices take the full width under the avatar, not the column beside it. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start justify-items-start gap-(--ak-s3) px-4 py-6 @max-sm:px-0">
        <AtumAssistantAvatar
          brand={Boolean(primary?.isDefault)}
          className="row-span-2 size-10 rounded-full text-lg @max-sm:row-span-1"
          id={primary?.principal ?? 'atum-first-run'}
          name={name}
        />
        {stage === 'generated' ? (
          <div className={`${BUBBLE} min-w-0`} data-matrix-first-run-greeting="generated">
            <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={greeting!} />
          </div>
        ) : stage === 'quiet' ? (
          <p className="flex items-center gap-(--ak-s2) text-[0.875rem] text-(--atum-ink-muted)" data-matrix-first-run-greeting="quiet" role="status">
            {copy.greetingQuiet(name)}
            {resendGreeting && (
              <button className="ak-btn ak-btn--sm h-6 px-2.5 text-[0.75rem]" data-matrix-first-run-retry onClick={tryAgain} type="button">
                {copy.tryAgain}
              </button>
            )}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <FirstRunTypingBubble label={copy.greetingWriting(name)} />
            {stage === 'retrying' && (
              <span className="px-1 text-[0.75rem] text-(--atum-ink-muted)" data-matrix-first-run-greeting="retrying">
                {copy.greetingRetrying}
              </span>
            )}
          </div>
        )}
        <FirstRunConnections
          assistantName={name}
          className="col-start-2 max-w-[32.5rem] @max-sm:col-span-full"
          googleAssistant={snapshot.googleAssistant}
          // The welcome's own list admits first learning (a skipped welcome already said Not now).
          learningOffered={!skipped}
          presentation={firstRunPresentation(skipped)}
          roomId={roomId}
          trackOpen
          usesAtumFree={accountUsesAtumFree(snapshot.agents)}
        />
      </div>
    </div>
  )
}

/** Just-in-time recovery after macOS refuses a protected folder (also reads 0.20.19's blocked state). */
export function MatrixFolderAccessRecovery({
  bridge = window.atumMatrix,
  snapshot
}: {
  bridge?: Pick<MatrixUiBridge, 'permissions'>
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = matrixFirstRunCopy(locale).folderAccess

  if (snapshot.firstRun !== 'blocked' || !bridge.permissions) {
    return null
  }

  return (
    <div
      className="mx-auto mb-2 flex w-full max-w-[47rem] items-center gap-2 px-4 text-[0.8125rem] text-(--atum-ink-muted)"
      data-matrix-folder-access-recovery
    >
      <span role="status">{copy.denied}</span>
      <Button
        onClick={() => void bridge.permissions?.openSettings('files').catch(() => {})}
        size="inline"
        variant="textStrong"
      >
        {copy.openSettings}
      </Button>
    </div>
  )
}

/** The same first message before a chat exists, with the real readiness line beneath it. */
export function MatrixFirstRunPanel({
  fail,
  name,
  snapshot
}: {
  fail?: () => void
  name: string
  snapshot: MatrixSnapshot
}) {
  const kind = matrixLaunchNoticeKind(snapshot.readiness)

  return (
    <div className="m-auto flex w-full max-w-[36rem] flex-col items-center px-2 py-8" data-matrix-first-run-panel>
      <MatrixFirstRunCard assistantName={name} snapshot={snapshot} waiting />
      {(kind === 'starting' || kind === 'blocked') && (
        <MatrixLaunchNotice fail={fail} name={name} snapshot={snapshot} variant="line" />
      )}
    </div>
  )
}
