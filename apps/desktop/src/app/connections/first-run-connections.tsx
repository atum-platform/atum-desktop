import { useStore } from '@nanostores/react'
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react'

import { $work } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { Check, CheckCircle2, ChevronRight, Laptop } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { type FirstRunRowNote, type FirstRunRowState, type FirstRunSourceRow, type FirstRunSourcesBridge, isFirstRunAccountRow, useFirstRunSources } from '@/matrix/first-run-sources'
import { matrixGoogleAccountMismatch, matrixGoogleConnectionLine, matrixGoogleConsentLines, MatrixGoogleDisclosure, matrixGoogleFailureLine, matrixGoogleFreeWarning } from '@/matrix/google-connection-settings'
import { MatrixKnowledgeSourceIcon } from '@/matrix/knowledge-sources-settings'
import { ProviderMark } from '@/matrix/model-picker-provider-mark'
import { useMatrixNativeMac } from '@/matrix/native-mac-reach'
import { useNoticePresented } from '@/matrix/notice-presented'
import { settingsIndexCopy } from '@/matrix/settings-index-copy'
import { requestMatrixSettings } from '@/matrix/settings-requests'
import { SubscriptionConnectDialog } from '@/matrix/subscriptions'
import { WorkConsentPrompt, type WorkConsentPromptPhase } from '@/matrix/work-consent-card'

import type { AccountConnectionsView } from '../../../shared/account-connections'
import type { FirstRunLabels } from '../../../shared/first-run-labels'
import { type FirstRunProvider, firstRunTier } from '../../../shared/first-run-pick'
import type { MatrixBrowserImportBridge } from '../../../shared/matrix-browser-import'
import { matrixGoogleBoundaryText } from '../../../shared/matrix-google-boundary-copy'
import type { MatrixGoogleAssistantAccess } from '../../../shared/matrix-google-tools'
import { matrixKnowledgeSourcesCopy } from '../../../shared/matrix-knowledge-sources-copy'
import type { MatrixNativeMacBridge, MatrixNativeSshAction, MatrixNativeSshView } from '../../../shared/matrix-native-mac'
import { matrixNativeMacCopy } from '../../../shared/matrix-native-mac-copy'
import type { WorkAccountConsentRecord } from '../../../shared/matrix-work'

import { connectionsCopy, type ConnectionsWords } from './copy'
import {
  $firstRunAccountVersion,
  $firstRunAsk,
  $firstRunListOpen,
  captureFirstRunAccount,
  firstRunAskOpen,
  type FirstRunAskState,
  grantFirstRunWorkAccountConsent,
  hasConnectedAccountPlan,
  refuseFirstRunAiPlans,
  runFirstRunAutoPass,
  settleFirstRunAsk
} from './first-run-controller'
import { FIRST_RUN_PROVIDER_NAMES, firstRunConnectionsCopy, type FirstRunConnectionsWords } from './first-run-copy'
import { FirstRunPlanStep } from './first-run-plan-step'
import { $firstRunJustReady, $firstRunLabels, $firstRunOpenCodeGo, requestFirstRunRepick } from './first-run-store'
import { $accountConnectProgress, accountConnectOrigin, type AccountConnectProgress, openAccountConnect } from './store'
import { useAccountConnections } from './use-account-connections'
import { useWorkAccountConsent } from './use-work-account-consent'
import {
  accountPlanAction,
  accountPlanLine,
  accountPlanMacNames,
  accountPlanRow,
  type AccountPlanSetup,
  accountPlanSetup,
  accountPlansRead,
  type AccountPlansRead,
  accountPlanUse
} from './view'
import { workConsentCopy } from './work-consent-copy'

/** The owner's order (2026-11-27): ChatGPT, Claude, Antigravity, OpenCode. Ready rows rise to the top, as in T3's Agents list. */
const ROW_ORDER: readonly FirstRunProvider[] = ['codex', 'claude', 'antigravity', 'opencode']

const MARK_ID: Record<FirstRunProvider, string> = {
  codex: 'openai-codex',
  claude: 'claude-plan',
  antigravity: 'antigravity',
  opencode: 'opencode-go'
}

export interface FirstRunRow {
  provider: FirstRunProvider
  state: 'ready' | 'connect' | 'signing_in'
  /** Ready: the plan's name (free plans say they serve small tasks). Signing in: "Finish in your browser". */
  line?: string
  /** Where the plan runs, or what is missing on this Mac, in the words Settings uses. */
  setupLine?: string
  setup?: AccountPlanSetup
}

/**
 * Pure: the four rows, Ready first. Plans read the one account projection Settings uses (`accountPlanUse`, view.ts): the
 * account registry, plus this Mac's own native status. A plan saved on another Mac is Ready here too.
 */
export function firstRunRows(
  labels: FirstRunLabels | undefined,
  opencodeGo: boolean,
  progress: AccountConnectProgress | null,
  copy: FirstRunConnectionsWords,
  account?: AccountConnectionsView | null,
  words?: ConnectionsWords,
  read?: AccountPlansRead
): FirstRunRow[] {
  const rows = ROW_ORDER.map((provider): FirstRunRow => {
    const fact = labels?.[provider]

    const row = provider === 'opencode' ? undefined : accountPlanRow(account, provider)
    const ready = row ? accountPlanUse(row, fact) === 'ready' : opencodeGo
    const setupLine = row && words ? accountPlanLine(row, words, fact, read) : undefined

    if (ready) {
      if (row?.state === 'stale' && fact?.state !== 'ready') {
        return { provider, state: 'ready', line: copy.lastSeen(accountPlanMacNames(row, copy.groups.mac)), setupLine }
      }

      const label = provider === 'opencode' && opencodeGo ? 'OpenCode Go' : fact?.label
      const free = provider !== 'opencode' && firstRunTier(provider, fact?.label) === 'free'

      return { provider, state: 'ready', setupLine, ...(label ? { line: free ? copy.freeLine(label) : label } : {}) }
    }

    if (progress?.plan === provider && progress.phase === 'signing_in') {
      return { provider, state: 'signing_in', line: copy.finishInBrowser }
    }

    if (provider === 'opencode' && fact?.state === 'ready') {
      return { provider, state: 'connect', line: [fact.label ?? 'OpenCode', copy.groups.mac].join(' · ') }
    }

    return { provider, state: 'connect', line: setupLine, setupLine, setup: row && accountPlanSetup(row, fact) }
  })

  return [...rows.filter(row => row.state === 'ready'), ...rows.filter(row => row.state !== 'ready')]
}

/**
 * Pure: the minute-one AI-plan opt-in shows — an AI plan is found here or on the account, the consent read is confirmed, and the
 * account reads untouched (off, no grant, no revoke, revision 0). An unread or failed consent shows nothing (never read as "off").
 * An account that only revoked a legacy per-plan grant may still read revision 0: the platform's `onlyIfUntouched` guard (0616)
 * refuses that write, so it is never re-granted from here.
 */
export function firstRunAiPlansPending(
  hasConnectedPlans: boolean,
  consent: { status: string; record: WorkAccountConsentRecord | null }
): boolean {
  const record = consent.record

  return Boolean(
    hasConnectedPlans &&
      consent.status === 'ready' &&
      record &&
      record.state === 'off' &&
      record.revokedAt === undefined &&
      record.grantedAt === undefined &&
      record.revision === 0
  )
}

/** This Mac's row (let the assistant use this Mac), as one Connections row. Hidden when there is nothing to report. */
export interface FirstRunMacReachRow {
  state: FirstRunRowState
  note?: FirstRunRowNote
  /** What the row's button runs. */
  action?: MatrixNativeSshAction
}

/** Pure: the native Mac setup result to the row (connected and set up read Ready; turning access on is the row's Connect). */
export function firstRunMacReachRow(
  facts: { view?: MatrixNativeSshView; manual: boolean; running?: MatrixNativeSshAction },
  skipped: boolean
): FirstRunMacReachRow | null {
  const status = facts.view?.status

  if (!status) {
    return null
  }

  if (facts.running && facts.running !== 'status' && facts.running !== 'refresh') {
    return { state: 'connecting', action: facts.running }
  }

  switch (status) {
    case 'connected':

    case 'set_up':
      return { state: 'ready' }

    case 'needs_remote_login':
      return facts.manual
        ? { state: 'settings', action: 'open_settings' }
        : { state: skipped ? 'skipped' : 'connect', action: 'enable_remote_login' }

    case 'needs_full_disk_access_hint':
      return { state: 'settings', note: 'fullDisk', action: 'open_settings' }

    case 'not_connected':
      return { state: skipped ? 'skipped' : 'connect', action: 'connect' }

    default:
      return { state: skipped ? 'skipped' : 'connect', note: 'unavailable', action: 'connect' }
  }
}

/** Names joined the way the locale joins a list ("ChatGPT and Claude": Atum's English has no serial comma). */
export function firstRunJoin(locale: string, names: readonly string[]): string {
  try {
    return new Intl.ListFormat(locale === 'en' ? 'en-GB' : locale, { style: 'long', type: 'conjunction' }).format(names)
  } catch {
    return names.join(', ')
  }
}

function planState(row: FirstRunRow, justReady: boolean, skipped: boolean): FirstRunRowState {
  if (row.state === 'ready') {
    return justReady ? 'connected' : 'ready'
  }

  if (row.state === 'signing_in') {
    return 'connecting'
  }

  return skipped ? 'skipped' : 'connect'
}

const ROW = 'flex min-h-10 items-center gap-(--ak-s2) rounded-[var(--ak-r-md)] px-2 py-1 transition-colors duration-500'

function RowEnd({
  actionId,
  actionLabel,
  copy,
  disabled,
  onAction,
  state
}: {
  /** The row's id on its button (`data-atum-first-run-connect`). */
  actionId?: string
  /** What the row's Connect says when the plan needs a sign-in instead. */
  actionLabel?: string
  copy: FirstRunConnectionsWords
  disabled?: boolean
  onAction?: () => void
  state: FirstRunRowState
}) {
  if (state === 'ready' || state === 'connected') {
    return (
      <span className="flex shrink-0 items-center gap-1 text-[0.8125rem] font-medium text-(--ak-ok)" data-atum-first-run-ready>
        <Check aria-hidden className="size-3.5" />
        {state === 'connected' ? copy.connected : copy.ready}
      </span>
    )
  }

  if (state === 'connecting') {
    return <span aria-label={copy.connecting} className="ak-spinner shrink-0" role="status" />
  }

  const label = state === 'settings' ? copy.openSettings : state === 'restart' ? copy.restart : actionLabel ?? copy.connect

  return (
    <button
      className={cn(
        'ak-btn ak-btn--sm h-6 shrink-0 rounded-[0.5rem] px-2.5 text-[0.75rem] font-medium',
        state === 'skipped' && 'ak-btn--plain'
      )}
      data-atum-first-run-action={state}
      data-atum-first-run-connect={actionId}
      disabled={disabled || !onAction}
      onClick={onAction}
      type="button"
    >
      {label}
    </button>
  )
}

function Row({
  actionId,
  actionLabel,
  children,
  copy,
  dataProps,
  line,
  mark,
  name,
  onAction,
  state,
  tint
}: {
  actionId?: string
  actionLabel?: string
  children?: ReactNode
  copy: FirstRunConnectionsWords
  dataProps: Record<string, string>
  line?: string
  mark: ReactNode
  name: string
  onAction?: () => void
  state: FirstRunRowState
  tint?: boolean
}) {
  const sub = state === 'skipped' ? copy.skipped : line

  return (
    <li
      className={cn(ROW, tint && 'bg-[color-mix(in_srgb,var(--ak-ok)_12%,transparent)]')}
      data-atum-first-run-state={state}
      {...dataProps}
    >
      <span className={cn('flex shrink-0', state === 'skipped' && 'opacity-55')}>{mark}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate text-[0.875rem] leading-5 font-medium text-(--atum-ink)', state === 'skipped' && 'opacity-55')}>
          {name}
        </span>
        {sub && (
          <span className="line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-(--atum-ink-muted)" role={state === 'connecting' ? 'status' : undefined}>
            {sub}
          </span>
        )}
      </span>
      {children ?? <RowEnd actionId={actionId} actionLabel={actionLabel} copy={copy} onAction={onAction} state={state} />}
    </li>
  )
}

function Group({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] @max-xs:grid-cols-1 [&+&]:mt-1 [&+&]:border-t [&+&]:border-(--ak-line) [&+&]:pt-1" data-atum-first-run-group>
      <h3 className="pt-2.5 text-[0.875rem] leading-5 font-normal text-(--atum-ink-muted)">{label}</h3>
      <ul className="flex min-w-0 flex-col">{children}</ul>
    </div>
  )
}

const ASK_BUTTON = 'ak-btn ak-btn--sm h-7 shrink-0 rounded-[0.5rem] px-3.5 text-[0.8125rem] font-medium'
const ASK_NOTE = 'min-w-0 px-0.5 text-[0.75rem] leading-[1.125rem] text-(--atum-ink-muted)'

/** Where the list is drawn: the full list, or the minute-one row beside the first run's welcome. */
export type FirstRunPresentation = 'list' | 'ask'

/**
 * Pure: the ask row belongs to an open first run. Under an old welcome (the welcome closed in an earlier session) the plain list
 * shows instead; an ask answered in this window keeps its row while it runs, even though its first source closed the welcome.
 */
export function firstRunEffectivePresentation(
  presentation: FirstRunPresentation,
  learningOffered: boolean,
  phase: FirstRunAskState['phase']
): FirstRunPresentation {
  return presentation === 'ask' && !learningOffered && phase === 'ask' ? 'list' : presentation
}

/**
 * The one Connections list. The first run shows only its minute-one row (`presentation="ask"`, owner decision B2): the account's
 * AI-plan opt-in when it applies, the plan step (first-run-plan-step.tsx), and Connect Google · Not now. Folders, Messages and
 * Mac control are never asked there. The full list (`presentation="list"`) is data-driven in T3's Agents-row style, in three groups:
 * - AI plans: ChatGPT, Claude, Antigravity, OpenCode (Ready ones first). Connect opens the provider's own sign-in in the browser
 *   (the shared sign-in-only path), or the OpenCode Go key sheet; the default re-picks (first-run-store.ts).
 * - Accounts: Google, one browser trip for mail, calendar and Drive.
 * - This Mac: the source descriptors (folders, Messages, browser, location, team spaces) and the reach-down row. macOS asks only
 *   from the row that needs it, one prompt at a time, never stacked over the list.
 *
 * One action per row: Connect → spinner → Connected (Ready when it was already on), or Skipped. "Skip the rest" closes it. UI
 * chrome, never an agent message: it keeps role alternation and the agent writes no canned text. It stays in the chat's history.
 * The first source that connects admits first learning (first-run-sources.ts).
 */
export function FirstRunConnections(props: Parameters<typeof AccountFirstRunConnections>[0]) {
  const accountVersion = useStore($firstRunAccountVersion)

  return <AccountFirstRunConnections key={accountVersion} {...props} />
}

function AccountFirstRunConnections({
  assistantName = 'Atum',
  bridge = typeof window === 'undefined' ? undefined : window.atumMatrix,
  browserImport = typeof window === 'undefined' ? undefined : window.atumBrowserImport,
  className,
  // Signing in from this list is sign-in only: it never allows the account's AI plans (that is the opt-in's, or the connect sheet's).
  connect = ({ plan, reconnect }) => openAccountConnect(plan, 'connect', { skipConsentGrant: true, reconnect, origin: accountConnectOrigin(null) }),
  googleAssistant,
  learningOffered = false,
  nativeMac = typeof window === 'undefined' ? undefined : window.atumMatrix?.nativeMac,
  onOpenSettings,
  presentation: requested = 'list',
  roomId,
  trackOpen = false,
  usesAtumFree = false
}: {
  assistantName?: string
  bridge?: FirstRunSourcesBridge
  browserImport?: MatrixBrowserImportBridge
  className?: string
  connect?: (request: { plan: 'codex' | 'claude' | 'antigravity'; mode: 'connect'; reconnect?: true }) => void
  googleAssistant?: MatrixGoogleAssistantAccess
  /** The first run still waits on the person's yes: the first Connect admits first learning, Skip the rest declines it. */
  learningOffered?: boolean
  nativeMac?: MatrixNativeMacBridge
  /** "Manage in Settings": Settings › Connections, at AI plans (the default asks the window for it). */
  onOpenSettings?: () => void
  /** `ask` is the first run's minute-one row (Atum connects what needs no prompt as soon as it mounts); `list` the plain list. */
  presentation?: FirstRunPresentation
  roomId?: string
  /** The first chat's own list: while rows are open, other first-chat notices wait (first-run-controller.ts). */
  trackOpen?: boolean
  /** An assistant on Atum Free pauses when Google connects: the Google step says so first (accountUsesAtumFree). */
  usesAtumFree?: boolean
}) {
  const { locale } = useI18n()
  const copy = firstRunConnectionsCopy(locale)
  const sourceCopy = matrixKnowledgeSourcesCopy[locale] ?? matrixKnowledgeSourcesCopy.en
  const nativeMacCopy = matrixNativeMacCopy[locale] ?? matrixNativeMacCopy.en
  const labels = useStore($firstRunLabels)
  const opencodeGo = useStore($firstRunOpenCodeGo)
  const progress = useStore($accountConnectProgress)
  const justReady = useStore($firstRunJustReady)
  const work = useStore($work)
  const account = useAccountConnections(work?.planStatusRevision)
  const [keySheet, setKeySheet] = useState(false)
  /** Google was asked for here: the list opens its step under the row, and the step starts where there is something to read. */
  const [pickingGoogle, setPickingGoogle] = useState(false)
  const settingsWords = settingsIndexCopy(locale)
  const googleNotice = usesAtumFree ? matrixGoogleFreeWarning(locale) : undefined
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const list = useRef<HTMLElement | null>(null)
  const planWords = connectionsCopy(locale)
  const plansRead = accountPlansRead(account, labels, work)
  const plans = firstRunRows(labels, opencodeGo, progress, copy, account, planWords, plansRead)
  const [currentAccount] = useState(captureFirstRunAccount)
  const sources = useFirstRunSources({ bridge, browserImport, currentAccount, googleAssistant, learningOffered, locale, roomId })
  const mac = useMatrixNativeMac(Boolean(nativeMac), nativeMac)
  const macRow = firstRunMacReachRow(mac, skipped.has('mac-reach'))

  const planStates = plans.map(row => planState(row, justReady.has(row.provider), skipped.has(row.provider)))
  const accountRows = sources.rows.filter(isFirstRunAccountRow)
  const macRows = sources.rows.filter(row => !isFirstRunAccountRow(row))
  const listOpen = planStates.includes('connect') || sources.rows.some(row => row.state === 'connect') || macRow?.state === 'connect'
  const ask = useStore($firstRunAsk)
  const presentation = firstRunEffectivePresentation(requested, learningOffered, ask.phase)
  const firstRun = presentation === 'ask'
  const open = firstRun ? firstRunAskOpen(ask) : listOpen
  const hasConnectedPlans = plans.some(row => row.state === 'ready') || hasConnectedAccountPlan(account)
  const consent = useWorkAccountConsent({
    autoLoad: firstRun && hasConnectedPlans && typeof window !== 'undefined' && Boolean(window.atumMatrix?.work?.readAccountConsent)
  })
  const consentWords = workConsentCopy(locale)
  const [optIn, setOptIn] = useState<WorkConsentPromptPhase | 'configured' | null>(null)
  // Fixed once shown, so the row does not vanish under the person while the write settles.
  const optInShown = !ask.aiPlansRefused && (optIn !== null || firstRunAiPlansPending(hasConnectedPlans, consent))

  const allowAiPlans = () => {
    setOptIn('submitting')
    void grantFirstRunWorkAccountConsent(undefined, currentAccount).then(outcome => {
      if (outcome !== 'aborted') {
        setOptIn(outcome === 'granted' ? 'confirmed' : outcome === 'already_configured' ? 'configured' : 'error')
      }

      // As in Settings: the pick already looked and found no consent. It reads consent, plans and hand picks again itself.
      if (outcome === 'granted') {
        requestFirstRunRepick()
      }
    })
  }

  useEffect(() => {
    if (!trackOpen) {
      return
    }

    $firstRunListOpen.set(open)

    return () => $firstRunListOpen.set(false)
  }, [open, trackOpen])

  // For a new account this list is the disclosure (its foot says the assistant reads from the cloud): a second on screen in a
  // focused window counts as presented, never as accepted.
  useNoticePresented(
    sources.rows.length > 0 && Boolean(bridge?.agentSources?.presented),
    () => void bridge?.agentSources?.presented?.().catch(() => undefined),
    list
  )

  const onPlan = ({ provider, setup }: FirstRunRow) => {
    if (provider === 'opencode') {
      setKeySheet(true)
    } else {
      connect({ plan: provider, mode: 'connect', ...(setup === 'sign_in_again' ? { reconnect: true } : {}) })
    }
  }

  const noteLine = (note: FirstRunRowNote | undefined) =>
    note === 'notAllowed'
      ? copy.notAllowed
      : note === 'unavailable'
        ? copy.unavailable
        : note === 'fullDisk'
          ? copy.fullDiskLine
          : undefined

  const googleView = sources.google?.view
  const connectedRow = (row: FirstRunSourceRow) => row.state === 'connected' || row.state === 'ready'

  const googleShared = Boolean(googleView && (googleView.grantedServices.length > 0 || googleView.state === 'connected_unknown_scopes'))

  // What Google last answered, where it agrees with the row: an old refusal never sits beside Connected, nor "Shared" beside Connect.
  const googleLine = (row: FirstRunSourceRow) => {
    if (!googleView || sources.googleBusy) {
      return undefined
    }

    if (sources.google?.mismatch) {
      return matrixGoogleAccountMismatch(locale)
    }

    if (googleShared !== connectedRow(row)) {
      return undefined
    }

    return sources.google?.failed
      ? matrixGoogleFailureLine(locale, sources.google.failed, googleShared)
      : matrixGoogleConnectionLine(locale, googleView)
  }

  // The account's own sign-in: its services are ticked, or what it grants is read, in Atum first, in the step Settings draws too.
  const googleAsks = Boolean(googleView?.canConnectReadOnly || googleView?.canConnectLegacyFull) && !googleShared

  // Connected but sharing nothing, a disconnect to finish, or full access that must go first: another sign-in would not settle
  // any of them. Settings has all three.
  const googleInSettings = googleView?.state === 'no_services_granted' || googleView?.state === 'revocation_unknown' ||
    (googleView?.protocol === 'read_only_v3' && !googleAsks && !googleShared)

  const googleBusyLabel = sources.googleInBrowser ? copy.finishInBrowser : matrixGoogleBoundaryText(locale, 'syncPill.label.checking')

  const connectSource = (row: FirstRunSourceRow) => {
    if (row.kind === 'google') {
      setPickingGoogle(true)

      if (googleAsks) {return}

      if (googleInSettings) {
        requestMatrixSettings('google')

        return
      }
    }

    void sources.connect(row.gate)
  }

  const googleStep = (row: FirstRunSourceRow, beside: ReactNode) =>
    googleView && (googleView.protocol === 'read_only_v3' || googleView.canConnectLegacyFull) && googleShared === connectedRow(row) && (
      <MatrixGoogleDisclosure
        autoFocus={pickingGoogle}
        busy={sources.googleBusy}
        busyLabel={googleBusyLabel}
        error={sources.google?.failed}
        key={googleView.accountRevision}
        onContinue={services => void sources.connect(row.gate, services && { googleReadOnly: { services } })}
        onRefresh={sources.retry}
        usesAtumFree={usesAtumFree}
        view={googleView}
      >
        {!connectedRow(row) && beside}
      </MatrixGoogleDisclosure>
    )

  const sourceLine = (row: FirstRunSourceRow) => {
    const said = noteLine(row.note) ?? (row.kind === 'google' ? googleLine(row) ?? (row.state === 'connect' ? googleNotice : undefined) : undefined)

    // A connected Google whose services were not read here says no more than Connected.
    if (said || (row.kind === 'google' && connectedRow(row))) {
      return said
    }

    return row.folders
      ? row.folders.map(folder => folder.name ?? sourceCopy.folderAccess.names[folder.kind as keyof typeof sourceCopy.folderAccess.names] ?? folder.kind).join(', ')
      : row.description ?? sourceCopy.descriptions[row.kind]
  }

  const sourceAction = (row: FirstRunSourceRow) =>
    row.state === 'settings'
      ? () => void sources.openFullDiskSettings()
      : row.state === 'restart'
        ? () => void sources.relaunch()
        : () => connectSource(row)

  const sourceRow = (row: FirstRunSourceRow) => {
    const picking = row.kind === 'google' && googleAsks && pickingGoogle && !connectedRow(row)

    const cancel = (
      <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={() => setPickingGoogle(false)} type="button">
        {matrixGoogleBoundaryText(locale, 'googleBoundary.disconnectCancel')}
      </button>
    )

    return (
      <Fragment key={row.key}>
        <Row
          actionLabel={row.kind === 'google' && googleInSettings ? copy.openSettings : undefined}
          copy={copy}
          dataProps={{ 'data-atum-ask': row.gate }}
          line={sourceLine(row)}
          mark={<MatrixKnowledgeSourceIcon iconDataUrl={row.iconDataUrl} kind={row.kind} />}
          name={row.label ?? sourceCopy.names[row.kind]}
          onAction={sourceAction(row)}
          state={row.state}
        >
          {row.kind === 'messages' && row.state === 'restart' ? (
            <>
              <RowEnd copy={copy} onAction={() => void sources.openFullDiskSettings()} state="settings" />
              <RowEnd copy={copy} onAction={sourceAction(row)} state="restart" />
            </>
          ) : row.kind === 'google' && row.state === 'connecting' && !sources.googleInBrowser ? (
            <span aria-label={googleBusyLabel} className="ak-spinner shrink-0" role="status" />
          ) : picking && !sources.googleBusy ? false : undefined}
        </Row>
        {row.kind === 'google' && (picking || connectedRow(row) || !googleAsks) && (
          <li className="px-2 pb-2 empty:hidden">{googleStep(row, cancel)}</li>
        )}
      </Fragment>
    )
  }

  const skipRest = () => {
    setPickingGoogle(false)
    setSkipped(new Set([
      ...plans.filter((_, index) => planStates[index] === 'connect').map(row => row.provider),
      ...(macRow?.state === 'connect' ? ['mac-reach'] : [])
    ]))

    return sources.skipRest()
  }

  // The automatic pass reads the newest rows (a late Google confirmation runs after the initial pass).
  const latest = useRef(sources)
  latest.current = sources

  useEffect(() => {
    if (currentAccount() && firstRun && learningOffered && sources.settled) {
      void runFirstRunAutoPass(
        () => latest.current.isGoogleReady(),
        onlyGoogle => latest.current.autoConnect(onlyGoogle)
      )?.catch(() => undefined)
    }
  }, [ask.autoPass, currentAccount, firstRun, learningOffered, sources])

  const googleConnected = accountRows.some(row => row.kind === 'google' && connectedRow(row))
  // Nothing left to ask (Google connected, not offered on this account, or the sources could not be read): the row is answered,
  // so the first chat's other notices do not wait on it. Settings › Connections stays the way in.
  const googleOffered = accountRows.some(row => row.kind === 'google')
  const sourcesKnown = sources.settled || sources.failed || sources.unreadable
  // Read from the requested presentation: Google connecting can close the welcome card before this row settles there, and the
  // same row then picks the answer up under the welcome message in the transcript.
  const askRow = requested === 'ask'

  // Google was asked for before the account said connecting is off: the row goes away, so say why.
  const googleOffNote = pickingGoogle && !googleOffered && googleView?.protocol === 'read_only_v3' && (
    <p className={cn(ASK_NOTE, 'px-2')} role="status">{matrixGoogleBoundaryText(locale, 'googleBoundary.readOnly.connectDisabled')}</p>
  )

  useEffect(() => {
    if (askRow && currentAccount() && (googleConnected || (sourcesKnown && !googleOffered))) {
      settleFirstRunAsk('done')
    }
  }, [askRow, currentAccount, googleConnected, googleOffered, sourcesKnown])

  if (firstRun) {
    const googleRow = accountRows.find(row => row.kind === 'google')
    const googleBusy = googleRow?.state === 'connecting'
    const readyPlans = plans.filter(row => row.state === 'ready').map(row => FIRST_RUN_PROVIDER_NAMES[row.provider])

    const googleStatusLine = googleRow && (noteLine(googleRow.note) ?? googleLine(googleRow))
    // "Connected — couldn’t confirm …" is a whole sentence: it is the summary, not a second line under it.
    const servicesUnknown = googleConnected && !sources.google?.mismatch && googleView?.state === 'connected_unknown_scopes'

    // A source read that recovers after the row settled still offers Google; only an answer (Not now) puts it away.
    const googleAsking = Boolean(googleRow) && ask.phase !== 'later' && googleRow?.state !== 'skipped' && !googleConnected

    const notNow = (
      <button
        className={cn(ASK_BUTTON, 'ak-btn--plain')}
        data-atum-first-run-not-now
        onClick={() => {
          settleFirstRunAsk('later')
          void sources.skipRest()
        }}
        type="button"
      >
        {copy.ask.notNow}
      </button>
    )

    const connectGoogle = () => {
      if (googleRow && googleRow.state === 'connect') {
        connectSource(googleRow)
      }
    }

    return (
      <section aria-label={copy.header} className={cn('flex w-full flex-col gap-(--ak-s2) text-start', className)} data-atum-first-run-connections="ask" ref={list}>
        {optInShown && (
          optIn === 'configured' ? (
            <p className={ASK_NOTE} data-atum-first-run-ai-plans="configured" role="status">
              {consentWords.firstRun.configured}
            </p>
          ) : (
            <WorkConsentPrompt
              allowingLabel={consentWords.card.allowing}
              allowLabel={consentWords.firstRun.allow}
              body={consentWords.firstRun.body}
              compact
              confirmed={consentWords.firstRun.allowed}
              failed={consentWords.firstRun.failed}
              marker="data-atum-first-run-ai-plans"
              notNowLabel={copy.ask.notNow}
              onAllow={allowAiPlans}
              onDismiss={refuseFirstRunAiPlans}
              phase={optIn ?? 'asking'}
              title={consentWords.firstRun.title(readyPlans.length ? firstRunJoin(locale, readyPlans) : null, assistantName)}
              tryAgainLabel={consentWords.card.tryAgain}
            />
          )
        )}
        <FirstRunPlanStep onSignIn={onPlan} read={plansRead} rows={plans} />
        {googleRow && (
          <div className="flex w-full flex-col gap-1 px-2" data-atum-first-run-ask={ask.phase}>
            {googleAsking && !googleAsks ? (
              <div className="flex min-h-7 w-full flex-wrap items-center gap-(--ak-s2)">
                <button
                  aria-busy={googleBusy || undefined}
                  className={cn(ASK_BUTTON, 'ak-btn--primary')}
                  data-atum-first-run-google
                  disabled={googleBusy || googleRow.state !== 'connect'}
                  onClick={connectGoogle}
                  type="button"
                >
                  {googleBusy && <span aria-hidden className="ak-spinner size-3 shrink-0" />}
                  {googleBusy ? googleBusyLabel : googleInSettings ? copy.openSettings : copy.ask.connectGoogle}
                </button>
                {notNow}
                {!googleInSettings && <span className={ASK_NOTE}>{copy.ask.googleLine}</span>}
              </div>
            ) : googleConnected ? (
              <span className="flex min-w-0 items-center gap-(--ak-s2)" data-atum-first-run-summary>
                <CheckCircle2 aria-hidden className="size-3.5 shrink-0 text-(--ak-ok)" />
                <span className={ASK_NOTE}>{`${sourceCopy.names.google} · ${servicesUnknown ? googleStatusLine : copy.connected}`}</span>
              </span>
            ) : null}
            {googleStatusLine && !servicesUnknown && (
              <span className={ASK_NOTE} data-matrix-google-status role="status">
                {googleStatusLine}
              </span>
            )}
            {(googleAsking || googleConnected) && googleStep(googleRow, notNow)}
            {googleAsking && !googleAsks && googleNotice && (
              <span className={ASK_NOTE} data-matrix-google-free-warning>
                {googleNotice}
              </span>
            )}
            {googleAsking && !googleAsks && !googleInSettings && matrixGoogleConsentLines(locale, Boolean(sources.google?.choosable)).map(line => (
              <span className={ASK_NOTE} data-matrix-google-disclosure key={line}>
                {line}
              </span>
            ))}
          </div>
        )}
        {googleOffNote}
        {(sources.failed || sources.unreadable) && (
          <div className="flex min-h-7 flex-wrap items-center gap-(--ak-s2) px-2" data-atum-first-run-sources-failed>
            <span className={ASK_NOTE} role="status">{copy.failed}</span>
            {sources.unreadable && (
              <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={sources.retry} type="button">
                {copy.tryAgain}
              </button>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-(--ak-s2) px-2">
          {bridge?.agentSources && (!sourcesKnown || sources.rows.length > 0) && (
            <span className={cn(ASK_NOTE, 'grow [overflow-wrap:anywhere]')}>{copy.cloudLine(assistantName)}</span>
          )}
          <button
            className="ms-auto inline-flex shrink-0 items-center gap-0.5 text-[0.75rem] leading-4 text-(--atum-ink-muted) hover:text-(--atum-ink)"
            data-atum-first-run-settings
            onClick={() => (onOpenSettings ?? (() => requestMatrixSettings('aiPlans')))()}
            type="button"
          >
            {settingsWords.manageInSettings}
            <ChevronRight aria-hidden className="size-3" />
          </button>
        </div>
      </section>
    )
  }

  return (
    <section
      aria-label={copy.header}
      className={cn('@container w-full border-y border-(--ak-line) py-(--ak-s2) text-start', className)}
      data-atum-first-run-connections
      ref={list}
    >
      <Group label={copy.groups.plans}>
        {plans.map((row, index) => (
          <Row
            actionId={row.provider}
            actionLabel={row.setup && accountPlanAction(row.setup, planWords)}
            copy={copy}
            dataProps={{ 'data-atum-first-run-row': row.provider }}
            key={row.provider}
            line={row.line}
            mark={<ProviderMark provider={{ id: MARK_ID[row.provider], label: FIRST_RUN_PROVIDER_NAMES[row.provider] }} size="sm" />}
            name={FIRST_RUN_PROVIDER_NAMES[row.provider]}
            onAction={() => onPlan(row)}
            state={planStates[index]!}
            tint={justReady.has(row.provider)}
          />
        ))}
      </Group>
      {accountRows.length > 0 && <Group label={copy.groups.accounts}>{accountRows.map(sourceRow)}</Group>}
      {googleOffNote}
      {(macRows.length > 0 || macRow) && (
        <Group label={copy.groups.mac}>
          {macRows.map(sourceRow)}
          {macRow && (
            <Row
              copy={copy}
              dataProps={{ 'data-atum-first-run-row': 'mac-reach' }}
              line={
                noteLine(macRow.note) ??
                (macRow.state === 'settings'
                  ? nativeMacCopy.mac.remoteLoginManual
                  : macRow.state === 'connecting' && macRow.action === 'enable_remote_login'
                    ? copy.macReachPassword
                    : copy.macReachLine)
              }
              mark={<span className="ak-appicon ak-appicon--sm flex items-center justify-center"><Laptop aria-hidden className="size-3.5" /></span>}
              name={copy.macReach(assistantName)}
              onAction={macRow.action ? () => void mac.run(macRow.action!) : undefined}
              state={macRow.state}
            />
          )}
        </Group>
      )}
      {/* The foot: the cloud line, Skip the rest while rows are open, and the one short link to where the same rows live for good. */}
      <div className="flex items-center gap-(--ak-s2) px-2 pt-(--ak-s2) @max-xs:flex-wrap">
        <span className="min-w-0 flex-1 truncate text-[0.75rem] leading-4 text-(--atum-ink-muted) @max-xs:basis-full" role={sources.failed || sources.unreadable ? 'status' : undefined}>
          {sources.failed || sources.unreadable ? copy.failed : sources.rows.length > 0 ? copy.cloudLine(assistantName) : null}
        </span>
        {sources.unreadable && (
          <button className="ak-btn ak-btn--sm ak-btn--plain h-6 shrink-0 px-2.5 text-[0.75rem]" onClick={sources.retry} type="button">
            {copy.tryAgain}
          </button>
        )}
        {open && (
          <button className="ak-btn ak-btn--sm ak-btn--plain h-6 shrink-0 px-2.5 text-[0.75rem]" data-atum-first-run-skip onClick={() => void skipRest()} type="button">
            {copy.skipRest}
          </button>
        )}
        <button
          className="inline-flex shrink-0 items-center gap-0.5 text-[0.75rem] leading-4 text-(--atum-ink-muted) hover:text-(--atum-ink)"
          data-atum-first-run-settings
          onClick={() => (onOpenSettings ?? (() => requestMatrixSettings('aiPlans')))()}
          type="button"
        >
          {settingsWords.manageInSettings}
          <ChevronRight aria-hidden className="size-3" />
        </button>
      </div>
      {keySheet && (
        <SubscriptionConnectDialog
          onClose={() => setKeySheet(false)}
          onConnected={() => requestFirstRunRepick()}
          open
          provider="opencode-go"
        />
      )}
    </section>
  )
}
