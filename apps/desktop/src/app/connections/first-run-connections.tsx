import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { Check, CheckCircle2, ChevronRight, Laptop } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { type FirstRunRowNote, type FirstRunRowState, type FirstRunSourceRow, type FirstRunSourcesBridge, isFirstRunAccountRow, useFirstRunSources } from '@/matrix/first-run-sources'
import { matrixGoogleAccountMismatch, matrixGoogleFreeWarning, matrixGoogleReconnect } from '@/matrix/google-connection-settings'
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
import type { MatrixGoogleAssistantAccess } from '../../../shared/matrix-google-tools'
import { matrixKnowledgeSourcesCopy } from '../../../shared/matrix-knowledge-sources-copy'
import type { MatrixNativeMacBridge, MatrixNativeSshAction, MatrixNativeSshView } from '../../../shared/matrix-native-mac'
import { matrixNativeMacCopy } from '../../../shared/matrix-native-mac-copy'
import type { WorkAccountConsentRecord } from '../../../shared/matrix-work'

import {
  $firstRunAccountVersion,
  $firstRunAsk,
  $firstRunListOpen,
  captureFirstRunAccount,
  firstRunAskOpen,
  type FirstRunAskState,
  grantFirstRunWorkAccountConsent,
  hasConnectedAccountPlan,
  runFirstRunAutoPass,
  settleFirstRunAsk
} from './first-run-controller'
import { FIRST_RUN_PROVIDER_NAMES, firstRunConnectionsCopy, type FirstRunConnectionsWords } from './first-run-copy'
import { $firstRunJustReady, $firstRunLabels, $firstRunOpenCodeGo, requestFirstRunRepick } from './first-run-store'
import { $accountConnectProgress, accountConnectOrigin, type AccountConnectProgress, openAccountConnect } from './store'
import { useAccountConnections } from './use-account-connections'
import { useWorkAccountConsent } from './use-work-account-consent'
import { accountPlanMacNames, accountPlanRow, accountPlanUse } from './view'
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
  account?: AccountConnectionsView | null
): FirstRunRow[] {
  const rows = ROW_ORDER.map((provider): FirstRunRow => {
    const fact = labels?.[provider]

    const row = provider === 'opencode' ? undefined : accountPlanRow(account, provider)
    const ready = row ? accountPlanUse(row, fact) === 'ready' : opencodeGo

    if (ready) {
      if (row?.state === 'stale' && fact?.state !== 'ready') {
        return { provider, state: 'ready', line: copy.lastSeen(accountPlanMacNames(row, copy.groups.mac)) }
      }

      const label = provider === 'opencode' && opencodeGo ? 'OpenCode Go' : fact?.label
      const free = provider !== 'opencode' && firstRunTier(provider, fact?.label) === 'free'

      return { provider, state: 'ready', ...(label ? { line: free ? copy.freeLine(label) : label } : {}) }
    }

    if (progress?.plan === provider && progress.phase === 'signing_in') {
      return { provider, state: 'signing_in', line: copy.finishInBrowser }
    }

    if (provider === 'opencode' && fact?.state === 'ready') {
      return { provider, state: 'connect', line: [fact.label ?? 'OpenCode', copy.groups.mac].join(' · ') }
    }

    return { provider, state: 'connect' }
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
  copy,
  disabled,
  onAction,
  state
}: {
  /** The row's id on its button (`data-atum-first-run-connect`). */
  actionId?: string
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

  const label = state === 'settings' ? copy.openSettings : state === 'restart' ? copy.restart : copy.connect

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
          <span className="truncate text-[0.8125rem] leading-[1.125rem] text-(--atum-ink-muted)" role={state === 'connecting' ? 'status' : undefined}>
            {sub}
          </span>
        )}
      </span>
      {children ?? <RowEnd actionId={actionId} copy={copy} onAction={onAction} state={state} />}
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
 * AI-plan opt-in when it applies, and Connect Google · Not now. Folders, Messages and Mac control are never asked there. The full
 * list (`presentation="list"`) is data-driven in T3's Agents-row style, in three groups:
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
  connect = ({ plan }) => openAccountConnect(plan, 'connect', { skipConsentGrant: true, origin: accountConnectOrigin(null) }),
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
  connect?: (request: { plan: 'codex' | 'claude' | 'antigravity'; mode: 'connect' }) => void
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
  const openSettings = typeof window === 'undefined' ? undefined : window.atumMatrix?.work?.openSettings
  const account = useAccountConnections(work?.planStatusRevision)
  const [keySheet, setKeySheet] = useState(false)
  const settingsWords = settingsIndexCopy(locale)
  const googleNotice = usesAtumFree ? matrixGoogleFreeWarning(locale) : undefined
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const list = useRef<HTMLElement | null>(null)
  const plans = firstRunRows(labels, opencodeGo, progress, copy, account)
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
  const [optIn, setOptIn] = useState<WorkConsentPromptPhase | 'configured' | 'dismissed' | null>(null)
  // Fixed once shown, so the row does not vanish under the person while the write settles.
  const optInShown = optIn !== null || firstRunAiPlansPending(hasConnectedPlans, consent)

  const allowAiPlans = () => {
    setOptIn('submitting')
    void grantFirstRunWorkAccountConsent(undefined, currentAccount).then(outcome => {
      if (outcome !== 'aborted') {
        setOptIn(outcome === 'granted' ? 'confirmed' : outcome === 'already_configured' ? 'configured' : 'error')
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

  const onPlan = (provider: FirstRunProvider) => {
    if (provider === 'opencode') {
      setKeySheet(true)
    } else {
      connect({ plan: provider, mode: 'connect' })
    }
  }

  const noteLine = (note: FirstRunRowNote | undefined) =>
    note === 'notAllowed'
      ? copy.notAllowed
      : note === 'unavailable'
        ? copy.unavailable
        : note === 'fullDisk'
          ? copy.fullDiskLine
          : note === 'googleMismatch'
            ? matrixGoogleAccountMismatch(locale)
            : note === 'googleReconnect'
              ? matrixGoogleReconnect(locale)
              : undefined

  const sourceLine = (row: FirstRunSourceRow) =>
    noteLine(row.note) ??
    (row.kind === 'google' && row.state === 'connect' ? googleNotice : undefined) ??
    (row.folders
      ? row.folders.map(folder => folder.name ?? sourceCopy.folderAccess.names[folder.kind as keyof typeof sourceCopy.folderAccess.names] ?? folder.kind).join(', ')
      : row.description ?? sourceCopy.descriptions[row.kind])

  const sourceAction = (row: FirstRunSourceRow) =>
    row.state === 'settings'
      ? () => void sources.openFullDiskSettings()
      : row.state === 'restart'
        ? () => void sources.relaunch()
        : () => void sources.connect(row.gate)

  const sourceRow = (row: FirstRunSourceRow) => (
    <Row
      copy={copy}
      dataProps={{ 'data-atum-ask': row.gate }}
      key={row.key}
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
      ) : undefined}
    </Row>
  )

  const skipRest = () => {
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

  const googleConnected = accountRows.some(row => row.kind === 'google' && (row.state === 'connected' || row.state === 'ready'))
  // Nothing left to ask (Google connected, not offered on this account, or the sources could not be read): the row is answered,
  // so the first chat's other notices do not wait on it. Settings › Connections stays the way in.
  const googleOffered = accountRows.some(row => row.kind === 'google')
  const sourcesKnown = sources.settled || sources.failed || sources.unreadable
  // Read from the requested presentation: Google connecting can close the welcome card before this row settles there, and the
  // same row then picks the answer up under the welcome message in the transcript.
  const askRow = requested === 'ask'
  useEffect(() => {
    if (askRow && currentAccount() && (googleConnected || (sourcesKnown && !googleOffered))) {
      settleFirstRunAsk('done')
    }
  }, [askRow, currentAccount, googleConnected, googleOffered, sourcesKnown])

  if (firstRun) {
    const googleRow = accountRows.find(row => row.kind === 'google')
    const googleBusy = googleRow?.state === 'connecting'
    const readyPlans = plans.filter(row => row.state === 'ready').map(row => FIRST_RUN_PROVIDER_NAMES[row.provider])

    const googleRecoveryNotice =
      sources.googleMismatchNotice || googleRow?.note === 'googleMismatch'
        ? matrixGoogleAccountMismatch(locale)
        : googleRow?.note === 'googleReconnect'
          ? matrixGoogleReconnect(locale)
          : undefined

    const connectGoogle = () => {
      if (googleRow && googleRow.state === 'connect') {
        void sources.connect(googleRow.gate)
      }
    }

    return (
      <section aria-label={copy.header} className={cn('flex w-full flex-col gap-(--ak-s2) text-start', className)} data-atum-first-run-connections="ask" ref={list}>
        {optInShown && optIn !== 'dismissed' && (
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
              onDismiss={() => setOptIn('dismissed')}
              phase={optIn ?? 'asking'}
              title={consentWords.firstRun.title(readyPlans.length ? firstRunJoin(locale, readyPlans) : null, assistantName)}
              tryAgainLabel={consentWords.card.tryAgain}
            />
          )
        )}
        {googleRow && (
          <div className="flex w-full flex-col gap-1 px-2" data-atum-first-run-ask={ask.phase}>
            {ask.phase === 'ask' && !googleConnected ? (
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
                  {googleBusy ? copy.finishInBrowser : copy.ask.connectGoogle}
                </button>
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
                <span className={ASK_NOTE}>{copy.ask.googleLine}</span>
              </div>
            ) : googleConnected ? (
              <span className="flex min-w-0 items-center gap-(--ak-s2)" data-atum-first-run-summary>
                <CheckCircle2 aria-hidden className="size-3.5 shrink-0 text-(--ak-ok)" />
                <span className={ASK_NOTE}>{`${sourceCopy.names.google} · ${copy.connected}`}</span>
              </span>
            ) : null}
            {googleRecoveryNotice && (
              <span className={ASK_NOTE} data-matrix-google-recovery-notice role="status">
                {googleRecoveryNotice}
              </span>
            )}
            {ask.phase === 'ask' && !googleConnected && googleNotice && (
              <span className={ASK_NOTE} data-matrix-google-free-warning>
                {googleNotice}
              </span>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-(--ak-s2) px-2">
          {bridge?.agentSources && <span className={cn(ASK_NOTE, 'grow [overflow-wrap:anywhere]')}>{copy.cloudLine(assistantName)}</span>}
          {!hasConnectedPlans && work && !workSettingsBlocked(work) && openSettings && (
            <button
              className="inline-flex items-center gap-0.5 px-0.5 text-[0.75rem] leading-4 text-(--atum-ink-muted) hover:text-(--atum-ink)"
              data-atum-first-run-providers
              onClick={() => void openWorkPreferences(null, trip => openSettings('providers', { trip }), undefined, () => requestMatrixSettings('aiPlans'))}
              type="button"
            >
              {settingsWords.workPages.providers}
              <ChevronRight aria-hidden className="size-3" />
            </button>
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
            copy={copy}
            dataProps={{ 'data-atum-first-run-row': row.provider }}
            key={row.provider}
            line={row.line}
            mark={<ProviderMark provider={{ id: MARK_ID[row.provider], label: FIRST_RUN_PROVIDER_NAMES[row.provider] }} size="sm" />}
            name={FIRST_RUN_PROVIDER_NAMES[row.provider]}
            onAction={() => onPlan(row.provider)}
            state={planStates[index]!}
            tint={justReady.has(row.provider)}
          />
        ))}
      </Group>
      {accountRows.length > 0 && <Group label={copy.groups.accounts}>{accountRows.map(sourceRow)}</Group>}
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
        <span className="min-w-0 flex-1 truncate text-[0.75rem] leading-4 text-(--atum-ink-muted) @max-xs:basis-full" role={sources.failed ? 'status' : undefined}>
          {sources.failed ? copy.failed : sources.rows.length > 0 ? copy.cloudLine(assistantName) : null}
        </span>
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
